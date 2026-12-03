FROM node:26-alpine

WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN apk add --no-cache libpq postgresql-client \
    && apk add --no-cache --virtual .build-deps build-base python3 postgresql-dev \
    && npm install -g pnpm@12.22.0 && pnpm install --frozen-lockfile \
    && apk del .build-deps

COPY tsconfig.server.json ./
COPY src ./src
COPY public ./public
RUN pnpm build

ENV NODE_ENV=production
ENV PORT=3456
ENV DATA_DIR=/data

VOLUME ["/data"]
EXPOSE 3456

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3456) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "build/server/src/server.js"]
