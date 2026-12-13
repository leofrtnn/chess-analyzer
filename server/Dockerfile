# Build from the repository root: docker build -f server/Dockerfile -t neuillechess-server .
FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json ./
RUN npm install --no-audit --no-fund
COPY tsconfig.json ./
COPY scripts ./scripts
COPY src ./src
COPY server ./server
RUN node scripts/fetch-engine.mjs
ENV DATABASE_PATH=/data/neuillechess.sqlite PORT=8787
VOLUME /data
EXPOSE 8787
CMD ["npm", "run", "server"]
