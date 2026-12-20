# Yorin Bot: one container, no build step (Node runs the TypeScript directly).
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY fonts ./fonts
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s CMD node -e "process.exit(0)"
CMD ["node", "src/index.ts"]
