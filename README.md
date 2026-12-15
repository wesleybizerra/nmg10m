# NMG10M - Site Completo

Baixador de vídeos e fotos (YouTube, TikTok, Instagram) em um único pacote.

## Estrutura

```
Site completo/
├── public/                 # Arquivos estáticos (frontend)
│   ├── index.html         # Página principal
│   └── config.js          # Configuração do API
├── server.js              # Servidor Express (backend)
├── package.json           # Dependências do Node.js
├── package-lock.json      # Lock de dependências
├── Dockerfile             # Para deploy em Docker
├── netlify.toml           # Configuração do Netlify
├── .env                   # Variáveis de ambiente
└── LEIAME.md              # Instruções originais
```

## Como funciona

O site é dividido em duas partes:

1. **Frontend** (`public/`) - Interface do usuário, servida estaticamente
2. **Backend** (`server.js`) - API que processa os downloads usando yt-dlp

### Opção 1: Frontend no Netlify + Backend externo (Recomendado)

O backend requer yt-dlp e ffmpeg, que não estão disponíveis no Netlify Functions por padrão.

**Deploy do Frontend no Netlify:**
1. Conecte este repositório ao Netlify
2. Configure como site estático:
   - Build command: (vazio)
   - Publish directory: `public`
3. Configure a variável de ambiente `NMG_API_URL` apontando para seu backend

**Deploy do Backend (escolha um):**
- **Render.com**: Web Service gratuito com suporte a Docker
- **Railway.app**: Deploy fácil com Docker
- **Fly.io**: Deploy global com Docker
- **Seu próprio VPS**: Com Docker

### Opção 2: Tudo no seu PC (para testes)

```bash
# 1. Instale dependências
npm install

# 2. Instale yt-dlp e ffmpeg no sistema
# Windows: scoop install yt-dlp ffmpeg
# Mac: brew install yt-dlp ffmpeg
# Linux: pip install yt-dlp && apt install ffmpeg

# 3. Rode o servidor
node server.js
# Abre em http://localhost:3000
```

### Opção 3: Docker (produção)

```bash
docker build -t nmg10m .
docker run -p 3000:3000 -e ALLOWED_ORIGIN=* nmg10m
```

## Configuração da API

O arquivo `public/config.js` define onde o frontend busca o backend:

```javascript
// Vazio = mesmo domínio (quando servido pelo próprio servidor)
// Para Netlify, aponta para o backend externo
window.NMG_API = process.env.NMG_API_URL || 'https://SEU-BACKEND.onrender.com';
```

**Importante:** A URL do backend **NÃO** deve terminar com `/api/` - apenas a base URL (ex: `https://api.exemplo.com`).

## Variáveis de ambiente do Backend

| Variável | Padrão | Descrição |
|----------|--------|-----------|
| `PORT` | 3000 | Porta do servidor |
| `YTDLP_PATH` | yt-dlp | Caminho do yt-dlp |
| `COOKIES_FILE` | (vazio) | Arquivo de cookies do Instagram (opcional) |
| `MAX_CONCURRENT` | 3 | Downloads simultâneos máximos |
| `ALLOWED_ORIGIN` | * | CORS origin permitido |

## Atualizando yt-dlp

O yt-dlp precisa estar atualizado para funcionar com YouTube/Instagram:

```bash
yt-dlp -U
```

No Docker, reconstrua a imagem periodicamente.

## Endpoints da API

| Método | Endpoint | Descrição |
|--------|----------|-----------|
| POST | `/api/info` | Obtém info do vídeo (título, duração, qualidades) |
| POST | `/api/prepare` | Inicia preparação do download |
| GET | `/api/status/:id` | Verifica progresso do download |
| GET | `/api/file/:id` | Baixa o arquivo pronto |
| GET | `/api/thumb` | Proxy para thumbnails |
| GET | `/api/image` | Proxy para imagens do Instagram |
| GET | `/api/health` | Health check |

## Testando

```bash
# Health check
curl https://SEU-BACKEND.onrender.com/api/health

# Info de um vídeo
curl -X POST https://SEU-BACKEND.onrender.com/api/info \
  -H "Content-Type: application/json" \
  -d '{"url":"https://www.youtube.com/watch?v=VIDEO_ID"}'
```

## Limitações conhecidas

- Conteúdo privado/removido não pode ser baixado
- Lives do YouTube só funcionam após terminadas e processadas
- Instagram requer login para alguns conteúdos (use cookies)
- TikTok pode bloquear IPs de datacenter

## Suporte

- Ajude o criador: https://livepix.gg/wesleybizerra22
- Instagram: https://www.instagram.com/wesleybizerrayt/