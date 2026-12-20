# syntax=docker/dockerfile:1
FROM node:26.13.1-bookworm-slim AS node-runtime
FROM node-runtime AS build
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
    && test -z "$(find node_modules \( -name mxc-sdk -o -name node-pty \) -print -quit)" \
    && node -e "import('./apps/web-host/dist/main.js')"

# 沙盒运行根不包含应用代码、配置、密钥或编译工具。
FROM debian:bookworm-slim AS sandbox-root
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
    && apt-get install -y --no-install-recommends bash perl-base python3 ca-certificates libatomic1 libstdc++6 \
    && rm -rf /var/lib/apt/lists/* && mkdir -p /proc /dev /tmp

FROM debian:bookworm-slim AS sandbox-build
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev libseccomp-dev
WORKDIR /workspace
COPY packages/sandbox/native/linux/ packages/sandbox/native/linux/
COPY apps/web-host/deploy/bubblewrap/install-pty.sh apps/web-host/deploy/bubblewrap/
RUN sh apps/web-host/deploy/bubblewrap/install-pty.sh \
    && cc -O2 -Wall -Wextra -Werror packages/sandbox/native/linux/command-filter.c -lseccomp -o /tmp/filter \
    && /tmp/filter > /usr/libexec/gugu-command.bpf

FROM debian:bookworm-slim AS sandbox-runtime
# 仅复制固定版本的 Node 和许可，不把 npm、Corepack 及构建工具带入生产镜像。
COPY --from=node-runtime /usr/local/LICENSE /usr/local/LICENSE
RUN groupadd --gid 1000 node && useradd --gid node --uid 1000 --create-home --shell /bin/bash node \
    && apt-get update && apt-get upgrade -y --no-install-recommends \
    && apt-get install -y --no-install-recommends ca-certificates libatomic1 libstdc++6 bubblewrap util-linux \
    && rm -rf /var/lib/apt/lists/*
COPY --from=sandbox-root / /var/lib/gugu-sandbox/rootfs/
COPY --from=sandbox-build /usr/libexec/gugu-* /usr/libexec/
RUN --mount=type=bind,source=apps/web-host/deploy/bubblewrap/prepare-rootfs.sh,target=/tmp/prepare-rootfs.sh \
    --mount=type=bind,from=node-runtime,source=/usr/local/bin/node,target=/tmp/node-runtime \
    install -m 0755 /tmp/node-runtime /usr/local/bin/node \
    && ln /usr/local/bin/node /var/lib/gugu-sandbox/rootfs/usr/bin/node \
    && sh /tmp/prepare-rootfs.sh /var/lib/gugu-sandbox/rootfs \
    && node --version && chmod 0755 /usr/bin/bwrap && bwrap --help | grep -q -- --ro-bind-fd

FROM sandbox-runtime AS runtime
# 供从镜像创建容器的 NAS 界面展示。敏感值仅在部署时填写。
ENV SECRET_KEY="" \
    ADMIN_USERNAME=admin \
    ADMIN_SECURITY_PATH=admin \
    ADMIN_PASSWORD="" \
    ADMIN_ALLOWED_HOSTS="" \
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
COPY --from=build --chmod=a+rX /runtime/ ./
RUN mkdir -p /data/users /data/byok /data/keys /config /data/logs \
    && printf '{}\n' > /config/config.override.json \
    && chown -R node:node /data /config \
    && chmod 700 /data/byok /data/keys /config
EXPOSE 9595
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.GUGU_WEBUI_PORT + '/health/ready').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
ADD --checksum=sha256:0144068502a1eddd2a0280ede10ef607d1ec592ce819940991203941564e8e76 --chmod=0644 https://www.postgresql.org/media/keys/ACCC4CF8.asc /usr/share/keyrings/pgdg.asc
RUN echo 'deb [signed-by=/usr/share/keyrings/pgdg.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main' > /etc/apt/sources.list.d/pgdg.list \
    && mkdir -p /etc/postgresql-common && echo 'create_main_cluster = false' > /etc/postgresql-common/createcluster.conf \
    && apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends postgresql-19 redis-server tini ffmpeg \
    && ffmpeg -version > /dev/null && ffprobe -version > /dev/null \
    && rm -rf /var/lib/apt/lists/* /etc/ssl/private/ssl-cert-snakeoil.key /etc/ssl/certs/ssl-cert-snakeoil.pem
COPY --chmod=0644 apps/web-host/deploy/embedded.ts /app/apps/web-host/deploy/embedded.ts
VOLUME ["/data", "/config"]
CMD ["/usr/bin/tini", "--", "node", "apps/web-host/deploy/embedded.ts"]
ARG GUGU_RELEASE_API_ORIGIN=""
ENV GUGU_RELEASE_API_ORIGIN=$GUGU_RELEASE_API_ORIGIN
ARG GUGU_VERSION=unknown
ARG GUGU_REVISION=unknown
LABEL org.opencontainers.image.version=$GUGU_VERSION \
      org.opencontainers.image.revision=$GUGU_REVISION
