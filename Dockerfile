# syntax=docker/dockerfile:1
FROM node:26.13.1-bookworm-slim AS build
WORKDIR /workspace
RUN npm install --global pnpm@10.15.0
COPY . .
RUN --mount=type=cache,id=gugu-pnpm,target=/pnpm/store \
    pnpm install --store-dir=/pnpm/store --filter '@gugu/webui...' --filter 'gugu-web...' --frozen-lockfile \
    && pnpm --filter @gugu/webui build \
    && pnpm --filter gugu-web build \
    && node scripts/release/stage-web.ts /runtime \
    && cd /runtime \
    && pnpm install --store-dir=/pnpm/store --filter '@gugu/webui...' --prod --frozen-lockfile --offline \
    && node /workspace/scripts/release/strip-loopscope.ts /runtime \
    && node -e "import('./apps/web-host/dist/main.js')"

# 沙盒运行根不包含应用代码、配置、密钥或编译工具。
FROM debian:bookworm-slim AS sandbox-root
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/* && mkdir -p /proc /dev /tmp

FROM debian:bookworm-slim AS sandbox-build
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev libseccomp-dev
WORKDIR /workspace
COPY packages/sandbox/native/linux/ packages/sandbox/native/linux/
COPY apps/web-host/deploy/bubblewrap/install-pty.sh apps/web-host/deploy/bubblewrap/
RUN sh apps/web-host/deploy/bubblewrap/install-pty.sh \
    && cc -O2 -Wall -Wextra -Werror packages/sandbox/native/linux/command-filter.c -lseccomp -o /tmp/filter \
    && /tmp/filter > /usr/libexec/gugu-command.bpf

FROM node:26.13.1-bookworm-slim AS runtime
# Gateway 的语音、图片和视频转换由服务进程调用，与 Agent Shell 的开关相互独立。
# 依赖已在构建阶段安装，生产环境只运行 Node。
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
    && apt-get update && apt-get upgrade -y --no-install-recommends \
    && apt-get install -y --no-install-recommends ca-certificates ffmpeg libatomic1 bubblewrap util-linux \
    && rm -rf /var/lib/apt/lists/* \
    && ffmpeg -version > /dev/null && ffprobe -version > /dev/null
COPY --from=sandbox-root / /var/lib/gugu-sandbox/rootfs/
COPY --from=sandbox-build /usr/libexec/gugu-* /usr/libexec/
RUN --mount=type=bind,source=apps/web-host/deploy/bubblewrap/prepare-rootfs.sh,target=/tmp/prepare-rootfs.sh \
    sh /tmp/prepare-rootfs.sh /var/lib/gugu-sandbox/rootfs \
    && chmod 0755 /usr/bin/bwrap && bwrap --help | grep -q -- --ro-bind-fd
# 供从镜像创建容器的 NAS 界面展示。敏感值仅在部署时填写。
ENV SECRET_KEY="" \
    ADMIN_USERNAME=admin \
    ADMIN_PASSWORD="" \
    ADMIN_ALLOWED_HOSTS="" \
    GUGU_DB_HOST="" \
    GUGU_DB_PORT=5432 \
    GUGU_DB_USER=gugu \
    GUGU_DB_NAME=gugu \
    GUGU_DB_PASSWORD="" \
    GUGU_WEBUI_DATABASE_URL="" \
    GUGU_WEBUI_PG_POOL_MAX=10 \
    GUGU_REDIS_HOST="" \
    GUGU_REDIS_PORT=6379 \
    GUGU_REDIS_PASSWORD="" \
    GUGU_WEBUI_REDIS_URL="" \
    IM__RUNTIME_OWNER=disabled \
    GUGU_SITE_PUBLIC_URL="" \
    NODE_ENV=production \
    GUGU_WEBUI_HOST=0.0.0.0 \
    GUGU_WEBUI_PORT=9595 \
    GUGU_WEBUI_STATIC_DIR=/app/apps/ui/dist \
    STORAGE__LOCAL_PATH=/data/users \
    GUGU_CONFIG_OVERRIDE_FILE=/config/config.override.json \
    CREDENTIALS_MASTER_KEY_FILE=/data/byok/.byok-master-key \
    GUGU_LOG_FILE=/data/logs/gugu.log \
    GUGU_BUBBLEWRAP_ROOTFS=/var/lib/gugu-sandbox/rootfs \
    GUGU_BUBBLEWRAP_SCOPE=container \
    SANDBOX__NETWORK_PROFILE=none \
    AGENT__SHELL_ENABLED=true \
    AGENT__SHELL_SYSTEM_ENABLED=false
WORKDIR /app
COPY --from=build /runtime/ ./
RUN mkdir -p /data/users /data/byok /data/keys /config /data/logs /app/logs \
    && printf '{}\n' > /config/config.override.json \
    && chown -R node:node /data /config /app/logs \
    && chmod 700 /data/byok /data/keys /config
USER node
EXPOSE 9595
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.GUGU_WEBUI_PORT + '/health/ready').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", "apps/web-host/deploy/production-entry.mjs", "apps/web-host/dist/main.js"]
# 从镜像直接创建容器时托管数据库。Compose 继续使用独立数据库和非特权应用进程。
FROM runtime AS standalone
USER root
ADD --checksum=sha256:0144068502a1eddd2a0280ede10ef607d1ec592ce819940991203941564e8e76 --chmod=0644 https://www.postgresql.org/media/keys/ACCC4CF8.asc /usr/share/keyrings/pgdg.asc
RUN echo 'deb [signed-by=/usr/share/keyrings/pgdg.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main' > /etc/apt/sources.list.d/pgdg.list \
    && mkdir -p /etc/postgresql-common && echo 'create_main_cluster = false' > /etc/postgresql-common/createcluster.conf \
    && apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends postgresql-19 redis-server tini \
    && rm -rf /var/lib/apt/lists/* /etc/ssl/private/ssl-cert-snakeoil.key /etc/ssl/certs/ssl-cert-snakeoil.pem
COPY --chmod=0644 apps/web-host/deploy/embedded.ts /app/apps/web-host/deploy/embedded.ts
VOLUME ["/data", "/config"]
ENV GUGU_EMBEDDED_DEPS=1
CMD ["/usr/bin/tini", "--", "node", "apps/web-host/deploy/embedded.ts"]
ARG GUGU_VERSION=unknown
ARG GUGU_REVISION=unknown
LABEL org.opencontainers.image.version=$GUGU_VERSION \
      org.opencontainers.image.revision=$GUGU_REVISION
