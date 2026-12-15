'use strict';
/**
 * NMG10M - servidor
 * Requer: Node 18+, yt-dlp e ffmpeg instalados no servidor.
 */
console.error('>>> TOP OF SERVER.JS - VERSION 2026-12-15-1400 <<<');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
console.error('>>> AFTER REQUIRES <<<');

const PORT = process.env.PORT || 3000;
const YTDLP = process.env.YTDLP_PATH || 'yt-dlp';

// Configurações de limites
const MAX_CONCURRENT = Math.min(parseInt(process.env.MAX_CONCURRENT || '2', 10), 2); // Máx 2 para Railway 954MiB
const MAX_FILE_SIZE = parseInt(process.env.MAX_FILE_SIZE || '1073741824', 10); // 1GB default
const MAX_MEMORY_MB = parseInt(process.env.MAX_MEMORY_MB || '800', 10); // Limite seguro < 954MiB
const CLEANUP_INTERVAL_MS = 60 * 1000; // 1 minuto

// Suporte a cookies via base64 (COOKIES_B64) ou arquivo (COOKIES_FILE)
let COOKIES = process.env.COOKIES_FILE || '';
console.error('===== COOKIES DEBUG START =====');
console.error('[cookies] COOKIES_FILE env:', process.env.COOKIES_FILE);
console.error('[cookies] COOKIES inicial:', COOKIES);
console.error('[cookies] Current working directory:', process.cwd());
console.error('[cookies] Path check - /app/cookies/cookies.txt exists?', fs.existsSync('/app/cookies/cookies.txt'));
console.error('[cookies] Path check - /app/cookies exists?', fs.existsSync('/app/cookies'));
if (process.env.COOKIES_B64) {
  try {
    const cookiePath = '/tmp/cookies.txt';
    fs.writeFileSync(cookiePath, Buffer.from(process.env.COOKIES_B64, 'base64'));
    COOKIES = cookiePath;
    console.error('[cookies] Carregado de COOKIES_B64 ->', cookiePath);
  } catch (e) {
    console.error('[cookies] Erro ao decodificar COOKIES_B64:', e.message);
  }
} else if (!COOKIES) {
  // Fallback: tenta arquivo local se existir
  const localCookie = '/app/cookies/cookies.txt';
  if (fs.existsSync(localCookie)) {
    COOKIES = localCookie;
    console.error('[cookies] Usando arquivo local:', localCookie);
  } else {
    console.error('[cookies] localCookie file NOT found at:', localCookie);
  }
}
console.error('[cookies] COOKIES final:', COOKIES);
console.error('===== COOKIES DEBUG END =====');

let running = 0;
let totalMemoryUsed = 0;

console.error('========== SERVER STARTED - VERSION 2026-12-15-1400 ==========');
console.error('PORT:', PORT);
console.error('YTDLP:', YTDLP);
console.error('COOKIES_FILE env:', process.env.COOKIES_FILE);
console.error('COOKIES var:', COOKIES);
console.error('cwd:', process.cwd());
console.error('fs.existsSync(/app/cookies/cookies.txt):', fs.existsSync('/app/cookies/cookies.txt'));
console.error('fs.existsSync(/app/cookies):', fs.existsSync('/app/cookies'));
console.error('MAX_CONCURRENT:', MAX_CONCURRENT);
console.error('MAX_FILE_SIZE:', MAX_FILE_SIZE);
console.error('MAX_MEMORY_MB:', MAX_MEMORY_MB);
console.error('========== SERVER STARTED END ==========');

/* ---------- Utilitários de segurança ---------- */
function isAllowedHost(hostname) {
  const allowed = [
    'youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be',
    'tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com', 'm.tiktok.com',
    'instagram.com'
  ];
  const h = hostname.toLowerCase().replace(/^www\./, '');
  return allowed.some(d => h === d || h.endsWith('.' + d));
}
function validateUrl(raw) {
  try {
    const u = new URL(String(raw).trim());
    if (!/^https?:$/.test(u.protocol)) return null;
    if (!isAllowedHost(u.hostname)) return null;
    return u.toString();
  } catch { return null; }
}
function getClientIp(req) {
  return req.ip || req.headers['x-forwarded-for']?.split(',')[0]?.trim() || 'unknown';
}

/* ---------- Express app ---------- */
const app = express();
app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', process.env.ALLOWED_ORIGIN || '*');
  res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.set('Access-Control-Max-Age', '86400');
  res.set('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.set('Access-Control-Expose-Headers', 'Content-Disposition');
  // Security headers
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));

// Rate limiting por IP + endpoint
const ipRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 120, // 120 req/min por IP
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => getClientIp(req),
  message: { error: 'Muitas tentativas. Aguarde um minuto e tente de novo.' }
});
app.use('/api/', ipRateLimit);

/* ---------- Validação de plataforma ---------- */
const HOSTS = {
  youtube: ['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'],
  tiktok: ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com', 'm.tiktok.com'],
  instagram: ['instagram.com']
};
function detect(raw) {
  let u;
  try { u = new URL(String(raw).trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const h = u.hostname.toLowerCase().replace(/^www\./, '');
  for (const [name, list] of Object.entries(HOSTS)) {
    if (list.some(d => h === d || h.endsWith('.' + d))) return { platform: name, url: u.toString() };
  }
  return null;
}
const THUMB_OK = ['ytimg.com', 'ggpht.com', 'googleusercontent.com', 'tiktokcdn.com', 'tiktokcdn-us.com',
  'tiktokv.com', 'cdninstagram.com', 'fbcdn.net', 'byteoversea.com', 'muscdn.com'];

/* ---------- Memória e limpeza ---------- */
function getMemoryMB() {
  const mem = process.memoryUsage();
  return Math.round((mem.heapUsed + mem.external) / 1024 / 1024);
}
function checkMemoryLimit() {
  const memMB = getMemoryMB();
  if (memMB > MAX_MEMORY_MB) {
    console.warn('[memory] Limite excedido:', memMB, 'MB >', MAX_MEMORY_MB, 'MB');
    return false;
  }
  return true;
}

/* ---------- yt-dlp ---------- */
let JS_RUNTIME_OK = false;
let YTDLP_VERSION = 'unknown';
try {
  const h = require('child_process').spawnSync(YTDLP, ['--version'], { encoding: 'utf8', timeout: 10000 });
  if (h.stdout) YTDLP_VERSION = h.stdout.trim();
  const h2 = require('child_process').spawnSync(YTDLP, ['--help'], { encoding: 'utf8', timeout: 20000 });
  JS_RUNTIME_OK = /--js-runtimes/.test(h2.stdout || '');
  if (h2.error) console.warn('AVISO: não consegui executar o yt-dlp (' + YTDLP + '):', h2.error.message);
} catch (_) {}
console.error('[yt-dlp] version:', YTDLP_VERSION, '| JS_RUNTIME_OK:', JS_RUNTIME_OK);

function baseArgs() {
  const a = ['--no-playlist', '--socket-timeout', '20']; // Removido --no-warnings para diagnóstico
  if (JS_RUNTIME_OK) a.push('--js-runtimes', 'node'); // YouTube exige runtime JS nas versões novas
  if (COOKIES && fs.existsSync(COOKIES)) a.push('--cookies', COOKIES);
  return a;
}
function dirSize(dir) {
  let n = 0;
  try {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const fp = path.join(dir, f.name);
      try { n += f.isDirectory() ? dirSize(fp) : fs.statSync(fp).size; } catch (_) {}
    }
  } catch (_) {}
  return n;
}
/* idle: ms sem NENHUM sinal de vida (saída do yt-dlp OU arquivos crescendo em watchDir).
 * Juntar áudio+vídeo de uma live longa fica minutos sem imprimir nada, mas o arquivo cresce. */
function run(args, { timeout = 90000, idle = 0, watchDir = '', onLine } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(YTDLP, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '', buf = '', lastSize = -1, lastAlive = Date.now();
    let done = false;
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(t); clearInterval(wd); fn(v); };
    const kill = (msg) => { try { p.kill('SIGKILL'); } catch (_) {} finish(reject, new Error(msg)); };
    const t = setTimeout(() => kill('timeout'), timeout);
    const alive = () => { lastAlive = Date.now(); };
    const wd = idle ? setInterval(() => {
      if (watchDir) { const sz = dirSize(watchDir); if (sz !== lastSize) { lastSize = sz; alive(); } }
      if (Date.now() - lastAlive > idle) kill('stalled');
    }, 10000) : null;
    p.stdout.on('data', d => {
      alive(); out += d; if (out.length > 30e6) p.kill('SIGKILL');
      if (onLine) { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { onLine(buf.slice(0, i).trim()); buf = buf.slice(i + 1); } }
    });
    p.stderr.on('data', d => { alive(); err += d; });
    p.on('error', e => finish(reject, e));
    p.on('close', code => code === 0 ? finish(resolve, out) : finish(reject, new Error(err.trim() || 'falha')));
  });
}
/* ---------- Classificação de erros (amigável, sem expor internos) ---------- */
function classifyError(msg) {
  const m = String(msg || '').toLowerCase();
  // 1. Erro de instalação/ambiente
  if (m.includes('enoent') || m.includes('command not found')) return { code: 'ENV_MISSING', userMsg: 'O servidor não está preparado para baixar. Tente novamente em instantes.' };
  if (m.includes('stalled')) return { code: 'STALLED', userMsg: 'O download travou. Tente novamente ou use qualidade menor.' };
  if (m.includes('ffmpeg') || m.includes('ffprobe')) return { code: 'FFMPEG_MISSING', userMsg: 'Erro de processamento de vídeo no servidor.' };
  if (m.includes('timeout')) return { code: 'TIMEOUT', userMsg: 'A plataforma demorou demais. Tente novamente.' };
  // 2. Erros de autenticação/bot (NÃO são "privado" - são bloqueio do YouTube)
  if (m.includes('sign in to confirm') || m.includes('confirm you') || m.includes('not a bot') || m.includes('bot detection')) {
    return { code: 'ANTIBOT', userMsg: 'O YouTube está bloqueando o download (detecção de bot). Isso acontece sem cookies válidos de login.' };
  }
  // 3. Conteúdo realmente privado/restrito
  if (m.includes('video is private') || m.includes('this video is private') || m.includes('private video') ||
      m.includes('age-restricted') || m.includes('age gate') || m.includes('login required')) {
    return { code: 'PRIVATE', userMsg: 'Este conteúdo é privado, restrito por idade, ou exige login. Só é possível baixar conteúdo público sem restrições.' };
  }
  // 4. Indisponível/removido
  if (m.includes('unavailable') || m.includes('not available') || m.includes('removed') || m.includes('video unavailable')) {
    return { code: 'UNAVAILABLE', userMsg: 'Vídeo indisponível ou removido.' };
  }
  // 5. Live
  if (m.includes('live event will begin') || m.includes('is live') || m.includes('premiere'))
    return { code: 'LIVE_PENDING', userMsg: 'Essa live ainda não terminou. Aguarde ela encerrar e processar no YouTube.' };
  // 6. URL não suportada
  if (m.includes('unsupported url')) return { code: 'UNSUPPORTED_URL', userMsg: 'Link não suportado. Cole o link direto do vídeo.' };
  // 7. Erro genérico - loga o original para debug
  console.error('[classifyError] Erro não mapeado:', String(msg).slice(0, 500));
  return { code: 'UNKNOWN', userMsg: 'Erro ao processar: ' + String(msg).slice(0, 150) };
}

/* ---------- Instagram: fotos (sem login) ---------- */
const IG_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
function igDecode(u) {
  return String(u).replace(/\\u0026/g, '&').replace(/\\\//g, '/').replace(/&amp;/g, '&').replace(/\\/g, '');
}
function igOk(u) {
  try { const x = new URL(u); const h = x.hostname; return x.protocol === 'https:' && THUMB_OK.some(d => h === d || h.endsWith('.' + d)); } catch { return false; }
}
function igExtract(html) {
  const found = [];
  const add = u => { u = igDecode(u); if (igOk(u) && !found.some(f => f.split('?')[0] === u.split('?')[0])) found.push(u); };
  // 1) imagens do embed e og:image
  for (const m of html.matchAll(/class="EmbeddedMediaImage"[^>]*?\ssrc="([^"]+)"/gi)) add(m[1]);
  for (const m of html.matchAll(/<img[^>]+src="([^"]+)"[^>]*class="EmbeddedMediaImage"/gi)) add(m[1]);
  // 2) JSON embutido (display_url de cada foto do carrossel)
  for (const m of html.matchAll(/display_url\\?"\s*:\s*\\?"(https:(?:(?!\\?").)*)/g)) add(m[1]);
  if (!found.length) for (const m of html.matchAll(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/gi)) add(m[1]);
  return found;
}
async function instagramImages(rawUrl) {
  const m = String(rawUrl).match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/);
  const tries = [];
  if (m) {
    tries.push(`https://www.instagram.com/p/${m[1]}/embed/captioned/`);
    tries.push(`https://www.instagram.com/p/${m[1]}/embed/`);
  }
  tries.push(rawUrl);
  for (const u of tries) {
    try {
      const r = await fetch(u, { headers: { 'user-agent': IG_UA, 'accept-language': 'en-US,en;q=0.9', accept: 'text/html,*/*' }, redirect: 'follow' });
      const html = await r.text();
      const imgs = igExtract(html);
      console.log('[instagram-foto]', u, '->', r.status, imgs.length, 'imagem(ns)');
      if (imgs.length) return imgs;
    } catch (e) { console.error('[instagram-foto]', u, e.message); }
  }
  return [];
}

/* ---------- /api/info ---------- */
app.post('/api/info', async (req, res) => {
  const d = detect(req.body && req.body.url);
  if (!d) return res.status(400).json({ error: 'Cole um link válido do YouTube, TikTok ou Instagram.' });
  try {
    const out = await run([...baseArgs(), '-J', d.url]);
    let j = JSON.parse(out);
    if (j.entries && j.entries.length) j = j.entries[0];

    if (j.live_status === 'is_live' || j.is_live) return res.status(422).json({ error: 'Essa live ainda está ao vivo. Aguarde ela terminar e o YouTube processar o vídeo.' });
    if (j.live_status === 'is_upcoming') return res.status(422).json({ error: 'Essa live ainda não começou.' });
    if (j.live_status === 'post_live') return res.status(422).json({ error: 'A live terminou, mas o YouTube ainda está processando. Tente de novo em alguns minutos.' });

    // Verifica memória antes de processar
    if (!checkMemoryLimit()) {
      return res.status(422).json({ error: 'Servidor com memória alta. Tente novamente em instantes.' });
    }

    const fmts = j.formats || [];
    const hasVideo = fmts.some(f => f.vcodec && f.vcodec !== 'none');
    const isImageOnly = !hasVideo && (fmts.length === 0 || fmts.every(f => ['jpg', 'jpeg', 'png', 'webp'].includes(f.ext)));

    const info = {
      platform: d.platform,
      title: j.title || j.description || 'Sem título',
      author: j.uploader || j.channel || '',
      duration: j.duration || 0,
      thumb: j.thumbnail ? '/api/thumb?u=' + encodeURIComponent(j.thumbnail) : '',
      wasLive: !!j.was_live,
      kind: isImageOnly ? 'image' : 'video'
    };
    if (info.kind === 'video') {
      const heights = [...new Set(fmts.filter(f => f.vcodec !== 'none' && f.height).map(f => f.height))].sort((a, b) => b - a);
      const wanted = [2160, 1440, 1080, 720, 480, 360, 240];
      let q = wanted.filter(w => heights.some(h => h >= w * 0.9 && h <= w * 1.1 || h === w));
      if (!q.length && heights.length) q = [heights[0]];
      info.qualities = q.length ? q : [0]; // 0 = melhor disponível
    }
    res.json(info);
  } catch (e) {
    console.error('[info]', d.url, '->', String(e.message).slice(0, 500));
    // Fallback para foto do Instagram (yt-dlp não baixa posts só de imagem)
    if (d.platform === 'instagram') {
      try {
        const imgs = await instagramImages(d.url);
        if (imgs.length) {
          return res.json({ platform: 'instagram', title: imgs.length > 1 ? `Fotos do Instagram (${imgs.length})` : 'Foto do Instagram',
            author: '', duration: 0, kind: 'image',
            thumb: '/api/thumb?u=' + encodeURIComponent(imgs[0]), direct: imgs });
        }
        console.error('[instagram-foto] nenhuma imagem encontrada para', d.url);
      } catch (err) { console.error('[instagram-foto]', err.message); }
    }
    const errorInfo = classifyError(e);
    res.status(422).json({ error: errorInfo.userMsg, code: errorInfo.code });
  }
});

/* ---------- /api/thumb (proxy restrito) ---------- */
app.get('/api/thumb', async (req, res) => {
  try {
    const u = new URL(String(req.query.u || ''));
    const h = u.hostname.toLowerCase();
    if (u.protocol !== 'https:' || !THUMB_OK.some(d => h === d || h.endsWith('.' + d))) return res.sendStatus(403);
    const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0', referer: 'https://www.instagram.com/' } });
    if (!r.ok) return res.sendStatus(404);
    res.set('Content-Type', r.headers.get('content-type') || 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=3600');
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch { res.sendStatus(400); }
});

/* ---------- downloads em 3 passos: prepare -> status -> file ----------
 * O download antigo segurava a conexão até o yt-dlp terminar. Túneis/proxies
 * (Cloudflare, Render...) cortam em ~100s sem resposta e o navegador mostra
 * "Failed to fetch". Agora o servidor responde na hora e o site consulta o andamento. */
const jobs = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [id, j] of jobs) if (now - j.created > (j.state === 'working' ? 5 * 60 * 60 * 1000 : 30 * 60 * 1000)) { rmJob(id); }
}, 60 * 1000).unref();
function rmJob(id) {
  const j = jobs.get(id); if (!j) return;
  if (j.counted) { running--; j.counted = false; }
  if (j.dir) fs.rm(j.dir, { recursive: true, force: true }, () => {});
  jobs.delete(id);
}
function safeName(s) {
  return (String(s || 'nmg10m').normalize('NFKD').replace(/[^\w\s.-]/g, '').trim().replace(/\s+/g, '_').slice(0, 80)) || 'nmg10m';
}
app.post('/api/prepare', (req, res) => {
  const b = req.body || {};
  const d = detect(b.url);
  if (!d) return res.status(400).json({ error: 'Link inválido.' });
  const type = ['video', 'audio', 'image'].includes(b.type) ? b.type : 'video';
  const q = Math.max(0, Math.min(4320, parseInt(b.q || '0', 10) || 0));
  if (running >= MAX_CONCURRENT) return res.status(503).json({ error: 'Servidor ocupado. Tente novamente em instantes.' });
  if (!checkMemoryLimit()) return res.status(503).json({ error: 'Servidor com memória alta. Tente novamente em instantes.' });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nmg-'));
  const id = crypto.randomBytes(12).toString('hex');
  const tpl = path.join(dir, '%(title).80B.%(ext)s');
  const args = [...baseArgs(), '-o', tpl, '--no-part', '--restrict-filenames'];
  if (type === 'audio') args.push('-x', '--audio-format', 'mp3', '--audio-quality', '0');
  else if (type === 'video') {
    const sel = q ? `bv*[height<=${q}]+ba/b[height<=${q}]/b` : 'bv*+ba/b';
    args.push('-f', sel, '--merge-output-format', 'mp4');
  }
  args.push('--newline', '--progress', '--progress-template', 'download:NMGP %(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s|%(progress.downloaded_bytes)s',
    '--concurrent-fragments', '4', '--no-simulate', '--print', 'after_move:filepath', d.url);

  const job = { state: 'working', dir, created: Date.now(), counted: true, progress: '', memStart: getMemoryMB() };
  jobs.set(id, job);
  running++;
  run(args, { timeout: 4 * 60 * 60 * 1000, idle: 6 * 60 * 1000, watchDir: dir, onLine: l => { if (l.startsWith('NMGP ')) job.progress = l.slice(5); } }).then(out => {
    const file = out.trim().split('\n').filter(l => !l.startsWith('NMGP ')).pop().trim();
    if (!file || !fs.existsSync(file)) throw new Error('arquivo não gerado');
    // Verifica tamanho do arquivo
    const stats = fs.statSync(file);
    if (stats.size > MAX_FILE_SIZE) {
      fs.rmSync(file, { force: true });
      throw new Error('Arquivo excede o limite de tamanho permitido.');
    }
    job.file = file; job.state = 'done'; job.size = stats.size;
  }).catch(e => {
    console.error('[download]', d.url, '->', String(e.message).slice(0, 500));
    const errorInfo = classifyError(e);
    job.state = 'error'; job.error = errorInfo.userMsg; job.errorCode = errorInfo.code;
  }).finally(() => { if (job.counted) { running--; job.counted = false; } });
  res.json({ id });
});
app.get('/api/status/:id', (req, res) => {
  const j = jobs.get(req.params.id);
  if (!j) return res.status(404).json({ state: 'error', error: 'Pedido expirou. Tente de novo.' });
  const memUsage = getMemoryMB();
  res.json({
    state: j.state,
    error: j.error || undefined,
    progress: j.progress || '',
    age: Math.round((Date.now() - j.created) / 1000),
    memoryMB: memUsage,
    memLimit: MAX_MEMORY_MB
  });
});
app.get('/api/file/:id', (req, res) => {
  const j = jobs.get(req.params.id);
  if (!j || j.state !== 'done') return res.status(404).send('Arquivo não encontrado ou expirado.');
  const ext = path.extname(j.file);
  const base = safeName(path.basename(j.file, ext));
  res.download(j.file, `NMG10M_${base}${ext}`, () => { rmJob(req.params.id); });
});
app.get('/api/health', (_req, res) => res.json({
  ok: true,
  running,
  maxConcurrent: MAX_CONCURRENT,
  memoryMB: getMemoryMB(),
  memoryLimitMB: MAX_MEMORY_MB,
  ytDlpVersion: YTDLP_VERSION,
  jsRuntime: JS_RUNTIME_OK,
  uptime: Math.round(process.uptime())
}));

/* ---------- /api/image (foto do Instagram, via link direto) ---------- */
app.get('/api/image', async (req, res) => {
  try {
    const u = new URL(String(req.query.u || ''));
    const h = u.hostname.toLowerCase();
    if (u.protocol !== 'https:' || !THUMB_OK.some(d => h === d || h.endsWith('.' + d))) return res.sendStatus(403);
    const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0' } });
    if (!r.ok) return res.sendStatus(404);
    res.set('Content-Type', r.headers.get('content-type') || 'image/jpeg');
    res.set('Content-Disposition', 'attachment; filename="NMG10M_foto.jpg"');
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch { res.sendStatus(400); }
});

app.listen(PORT, () => console.log(`NMG10M rodando em http://localhost:${PORT}`));
