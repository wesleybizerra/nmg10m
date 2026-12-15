FROM node:20-slim
# Cache bust: 2026-12-15-1405
RUN apt-get update && apt-get install -y --no-install-recommends python3 ffmpeg curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY server.js ./

# yt-dlp no build (cacheado) + yt-dlp-ejs para suporte a JavaScript do YouTube
RUN curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp \
 && chmod +x /usr/local/bin/yt-dlp \
 && python3 -m pip install --no-cache-dir yt-dlp-ejs

ENV PORT=3000
ENV NODE_UNBUFFERED=1
ENV YTDLP_PATH=/usr/local/bin/yt-dlp
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD curl -f http://localhost:3000/api/health || exit 1
CMD ["node","server.js"]