FROM node:22-bookworm-slim

WORKDIR /app

COPY package*.json ./
RUN npm install --legacy-peer-deps

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000
ENV SISMA_DATA_DIR=/data

RUN mkdir -p /data && chown -R node:node /app /data

EXPOSE 3000

CMD ["npx", "tsx", "server.ts"]
