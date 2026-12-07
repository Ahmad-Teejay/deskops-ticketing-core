FROM node:22-alpine
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig.json prisma7.config.ts ./
COPY prisma ./prisma
COPY src ./src
COPY openapi.yaml ./

RUN npx prisma generate --config prisma7.config.ts

EXPOSE 8080
CMD ["sh", "-c", "npx prisma migrate deploy --config prisma7.config.ts && npm run dev"]