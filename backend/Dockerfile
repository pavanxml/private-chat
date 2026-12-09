FROM node:20-alpine AS web-build

WORKDIR /web
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ .
RUN npm run build

FROM node:20-alpine

WORKDIR /app

COPY backend/package*.json ./
RUN npm install --omit=dev

COPY backend/ .
COPY --from=web-build /web/dist ./web

ENV NODE_ENV=production
EXPOSE 5000

CMD ["node", "src/server.js"]
