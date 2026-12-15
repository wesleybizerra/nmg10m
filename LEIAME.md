# Servidor NMG10M (corrigido)

O site agora já vem DENTRO do servidor (pasta `public/`). Abra a URL do servidor no navegador
e tudo funciona sem Netlify e sem CORS. O zip do Netlify continua funcionando se o config.js apontar para o servidor.

## Rodar no seu PC
1. Instale Node 18+, ffmpeg e yt-dlp (e mantenha atualizado: `yt-dlp -U`).
2. `npm install` e `node server.js` (abre em http://localhost:3000).
3. Para acessar de fora: `cloudflared tunnel --url http://localhost:3000` e abra a URL que ele mostrar.
   Essa URL (trycloudflare.com) MUDA a cada vez. Se usar o site na Netlify, atualize o config.js
   ou abra o site com `?api=https://NOVA-URL`.
4. Teste: abra `SUA-URL/api/health` — deve mostrar `{"ok":true}`.

## Docker / Render / Railway
Mesmo Dockerfile de antes. Variáveis opcionais: ALLOWED_ORIGIN, COOKIES_FILE, MAX_CONCURRENT, YTDLP_PATH.
Os erros do yt-dlp aparecem no log do servidor.
