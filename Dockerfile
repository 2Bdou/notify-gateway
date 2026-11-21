FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm install
COPY . .
RUN npm run typecheck && npx wrangler deploy --dry-run --outdir dist

FROM node:26-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8787
COPY --from=build /app .
EXPOSE 8787
VOLUME ["/data"]
CMD ["node", "scripts/node-server.mjs"]
