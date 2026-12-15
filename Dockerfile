FROM node:20-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-venv \
    ffmpeg \
    curl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

RUN python3 -m venv /opt/ytdlp

RUN /opt/ytdlp/bin/python -m pip install --no-cache-dir --upgrade pip \
    && /opt/ytdlp/bin/python -m pip install --no-cache-dir "yt-dlp[default]"

ENV PATH="/opt/ytdlp/bin:${PATH}"
ENV YTDLP_PATH="/opt/ytdlp/bin/yt-dlp"

RUN yt-dlp --version \
    && ffmpeg -version \
    && ffprobe -version \
    && node --version \
    && python3 --version

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY server.js ./

ENV PORT=3000
ENV NODE_ENV=production

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
    CMD curl -fsS "http://127.0.0.1:${PORT}/api/health" || exit 1

CMD ["node", "server.js"]
