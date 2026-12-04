# Optional: Betrieb als Container auf dem eigenen Server/NAS (läuft weiterhin komplett lokal)
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY client/package*.json client/
COPY server/package*.json server/
RUN npm ci --prefix client && npm ci --prefix server --omit=dev
COPY . .
RUN npm run build --prefix client

FROM node:22-bookworm-slim
WORKDIR /app/server
COPY --from=build /app/server /app/server
ENV PORT=8080 ALPINRENT_DATA=/data
VOLUME /data
EXPOSE 8080
CMD ["node", "src/index.js"]
