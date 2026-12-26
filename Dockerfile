FROM node:22-slim
WORKDIR /app
COPY . .
RUN npm install -g pnpm@10 && pnpm install --frozen-lockfile && pnpm build
WORKDIR /app/apps/api
ENV NODE_ENV=production HOST=0.0.0.0 UPLOADS=/data/uploads
RUN mkdir -p /data/uploads && chown -R node /data
USER node
CMD ["node", "dist/src/main.js"]
