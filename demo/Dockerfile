# MyTube PUBLIC DEMO image (claude-2, 6 Dec 2026). Build context = repo root:  docker build -f demo/Dockerfile .
# One container: read-only MyTube + demo gateway + hourly reset. Only port 8080 is exposed. No volume needed:
# the data is rebuilt from the baked-in seed (made-up ffmpeg clips, no real footage) on every start and every hour.
FROM node:22-bookworm-slim AS client
WORKDIR /client
COPY client/package*.json ./
RUN npm ci --no-audit --no-fund
COPY client/ .
RUN npm run build

FROM node:22-bookworm-slim AS seed
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends ffmpeg >/dev/null && rm -rf /var/lib/apt/lists/*
COPY demo/make-seed.sh /make-seed.sh
RUN bash /make-seed.sh /seed

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY server/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY server/ .
RUN rm -rf public uploads db.json
COPY --from=client /client/dist ./public
COPY demo/gateway.mjs demo/demo-banner.js demo/run.mjs /demo/
COPY --from=seed /seed /demo/seed
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s \
  CMD node -e "require('http').get('http://127.0.0.1:8080/__demo/status',r=>{let b='';r.on('data',d=>b+=d);r.on('end',()=>process.exit(JSON.parse(b).state==='ready'?0:1))}).on('error',()=>process.exit(1))"
CMD ["node", "/demo/run.mjs"]
