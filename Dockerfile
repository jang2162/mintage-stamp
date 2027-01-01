# syntax=docker/dockerfile:1
# 서버 이미지. TypeScript 는 빌드하지 않고 Node 의 타입 제거로 그대로 실행한다. 명령은 `mintage-server` 하나다(docker/mintage-server).
# 웹 관리 화면만 Vite 로 빌드해 /app/web 에 담는다(MINTAGE_WEB_DIR).

FROM node:24.21.0-bookworm-slim AS deps
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.0.0 --activate
# 의존성 층은 매니페스트만으로 만든다 — 소스만 바뀐 빌드는 이 층을 다시 쓴다.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .pnpmfile.cjs ./
COPY vendor vendor
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
RUN pnpm install --frozen-lockfile --prod --filter @mintage/server...

# 웹 빌드에는 Vite·Tailwind 같은 개발 의존성이 든다. 결과물(dist)만 최종 이미지로 옮긴다.
FROM node:24.21.0-bookworm-slim AS web
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.0.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .pnpmfile.cjs ./
COPY vendor vendor
COPY packages/core/package.json packages/core/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @mintage/web...
COPY packages/core/src packages/core/src
COPY apps/web/index.html apps/web/vite.config.ts apps/web/
COPY apps/web/public apps/web/public
COPY apps/web/brand/favicon apps/web/brand/favicon
COPY apps/web/src apps/web/src
RUN pnpm --filter @mintage/web build

FROM node:24.21.0-bookworm-slim
ENV NODE_ENV=production \
    MINTAGE_DATA_DIR=/data \
    MINTAGE_WEB_DIR=/app/web
WORKDIR /app
COPY --from=deps /app ./
COPY packages/core/src packages/core/src
COPY apps/server/src apps/server/src
COPY --from=web /app/apps/web/dist web
COPY --chmod=755 docker/mintage-server /usr/local/bin/mintage-server
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
ENTRYPOINT ["mintage-server"]
CMD ["serve"]
