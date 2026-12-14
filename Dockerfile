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
ENV NODE_ENV=production \
    GUGU_WEBUI_HOST=0.0.0.0 \
    GUGU_WEBUI_PORT=9595 \
    GUGU_WEBUI_STATIC_DIR=/app/apps/ui/dist \
    STORAGE__LOCAL_PATH=/data/users \
    GUGU_CONFIG_OVERRIDE_FILE=/config/config.override.json \
    CREDENTIALS_MASTER_KEY_FILE=/data/byok/.byok-master-key \
    GUGU_LOG_FILE=/app/logs/gugu.log \
    GUGU_BUBBLEWRAP_ROOTFS=/var/lib/gugu-sandbox/rootfs \
    GUGU_BUBBLEWRAP_SCOPE=container \
    SANDBOX__NETWORK_PROFILE=none \
    AGENT__SHELL_ENABLED=true \
    AGENT__SHELL_SYSTEM_ENABLED=false
WORKDIR /app
COPY --from=build /runtime/ ./
RUN mkdir -p /data/users /data/byok /data/keys /config /app/logs \
    && printf '{}\n' > /config/config.override.json \
    && chown -R node:node /data /config /app/logs \
    && chmod 700 /data/byok /data/keys /config
USER node
EXPOSE 9595
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:9595/health/ready').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", "apps/web-host/dist/main.js"]
ARG GUGU_VERSION=unknown
ARG GUGU_REVISION=unknown
LABEL org.opencontainers.image.version=$GUGU_VERSION \
      org.opencontainers.image.revision=$GUGU_REVISION
