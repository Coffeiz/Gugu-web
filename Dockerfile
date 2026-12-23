# syntax=docker/dockerfile:1
FROM node:26.13.1-bookworm-slim AS node-runtime
FROM node-runtime AS build
ARG DEBIAN_MIRROR=http://deb.debian.org
WORKDIR /workspace
# node-pty 与 better-sqlite3 在 Linux 没有预编译产物，只能用 node-gyp 源码编译，
# 构建镜像必须带 Python 和 C++ 工具链；运行镜像不保留这些工具。
RUN sed -i "s|http://deb.debian.org|$DEBIAN_MIRROR|g" /etc/apt/sources.list.d/debian.sources \
    && apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@12.30.1
# 构建依赖只存在于临时工作区，缓存中只保留生产制品和 pnpm 下载缓存。
RUN --mount=type=bind,target=/workspace,rw \
    --mount=type=cache,id=gugu-pnpm,target=/pnpm/store \
    pnpm install --store-dir=/pnpm/store --filter '@gugu/web-host...' --filter '@gugu/ui...' --frozen-lockfile \
    && pnpm --filter @gugu/web-host build \
    && pnpm --filter @gugu/ui build \
    && node scripts/release/stage-web.ts /runtime \
    && cd /runtime \
    && pnpm install --store-dir=/pnpm/store --filter '@gugu/web-host...' --prod --frozen-lockfile --offline \
    && node /workspace/scripts/release/strip-loopscope.ts /runtime \
    && find node_modules/.pnpm -type f \( -name '*.js.map' -o -name '*.mjs.map' -o -name '*.cjs.map' \
        -o -name '*.d.ts.map' -o -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' \
        -o -name '*-musl.node' -o -name 'linuxmusl-*.node' -o -name 'darwin-*.node' -o -name 'win32-*.node' \) -delete \
    && hardlink --method memcmp --ignore-time --minimum-size 1M apps/ui/dist/fonts packages/charts/assets \
    && test -z "$(find node_modules \( -name mxc-sdk -o -name node-pty \) -print -quit)" \
    && node -e "import('./apps/web-host/dist/main.js')"

# 沙盒运行根不包含应用代码、配置、密钥或编译工具。
# npm 自带的 tar 7 尚未升级，独立构建并验证沙盒工具，不影响应用构建。
FROM node-runtime AS sandbox-npm
WORKDIR /tools
COPY packages/sandbox/native/linux/rootfs/npm-tar.ts /tools/npm-tar.ts
RUN npm install --ignore-scripts --no-audit --no-fund npm@12.2.3 tar@8.1.12 \
    && cd node_modules/npm && rm -rf node_modules/tar && mv ../tar node_modules/ \
    && node /tools/npm-tar.ts \
    && mkdir /tmp/sample && cd /tmp/sample \
    && echo '{"name":"sample","version":"1.0.0"}' > package.json \
    && cli=/tools/node_modules/npm/bin/npm-cli.js \
    && node "$cli" pack --offline \
    && node "$cli" install --offline --ignore-scripts --no-audit --no-fund ./sample-1.0.0.tgz \
    && test -f node_modules/sample/package.json \
    && mkdir modified && echo '{"name":"sample","version":"1.0.1"}' > modified/package.json \
    && node "$cli" diff --offline --diff=./node_modules/sample --diff=./modified --diff-name-only > diff.txt \
    && grep -qx package.json diff.txt

FROM debian:bookworm-slim AS sandbox-root
ARG DEBIAN_MIRROR=http://deb.debian.org
RUN --mount=type=bind,source=packages/sandbox/native/linux/rootfs/packages.txt,target=/tmp/packages.txt \
    sed -i "s|http://deb.debian.org|$DEBIAN_MIRROR|g" /etc/apt/sources.list.d/debian.sources \
    && apt-get update && apt-get upgrade -y --no-install-recommends \
    && grep -Ev '^python3-(matplotlib|munkres|pil|pip)$' /tmp/packages.txt > /tmp/base.txt \
    && DEBIAN_FRONTEND=noninteractive xargs apt-get install -y --no-install-recommends < /tmp/base.txt \
    && python3 -m venv /tmp/build-env \
    && /tmp/build-env/bin/python -m pip install --only-binary=:all: --no-cache-dir --no-compile --target=/tmp/wheels \
        pip==26.3.1 setuptools==80.10.2 matplotlib==3.11.2 pillow==13.0.0 fonttools==4.69.1 munkres==1.1.4 \
    && sed -i '1c#!/usr/bin/python3' /tmp/wheels/bin/* \
    && cp -a /tmp/wheels/bin/. /usr/bin/ && rm -rf /tmp/wheels/bin \
    && cp -a /tmp/wheels/. /usr/lib/python3/dist-packages/ \
    && ln -s ../usr/lib/python3/dist-packages/matplotlib/mpl-data/matplotlibrc /etc/matplotlibrc \
    && rm -rf /tmp/build-env /tmp/wheels /tmp/base.txt \
    && rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/*.deb

# pip 仍内嵌旧版 pkg_resources。改为复用兼容该接口的 setuptools，并同步依赖清单。
RUN cd /usr/lib/python3/dist-packages \
    && rm -rf pip/_vendor/pkg_resources && ln -s ../../pkg_resources pip/_vendor/pkg_resources \
    && sed -i '/vendor_path :=/s/__file__/os.path.realpath(__file__)/' pkg_resources/__init__.py \
    && sed -i 's/70\.3\.0/80.10.2/g' pip/_vendor/vendor.txt pip/_vendor/bom.cdx.json \
    && python3 -c 'import pip._vendor.pkg_resources as pkg; assert str(pkg.parse_version("1.2")) == "1.2"' \
    && pip --version

FROM debian:bookworm-slim AS sandbox-build
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev libseccomp-dev
WORKDIR /workspace
COPY packages/sandbox/native/linux/*.c packages/sandbox/native/linux/
COPY apps/web-host/deploy/bubblewrap/install-pty.sh apps/web-host/deploy/bubblewrap/
RUN --mount=type=bind,from=node-runtime,source=/usr/local/bin/node,target=/tmp/node \
    strip --strip-unneeded -o /tmp/node-slim /tmp/node \
    && sh apps/web-host/deploy/bubblewrap/install-pty.sh \
    && cc -O2 -Wall -Wextra -Werror packages/sandbox/native/linux/command-filter.c -lseccomp -o /tmp/filter \
    && /tmp/filter > /usr/libexec/gugu-command.bpf

# 系统层只依赖运行环境和工具清单，应用源码更新不触发 apt 或重建运行根。
FROM debian:bookworm-slim AS sandbox-runtime
ARG DEBIAN_MIRROR=http://deb.debian.org
COPY --from=node-runtime /usr/local/LICENSE /usr/local/LICENSE
ADD --checksum=sha256:0144068502a1eddd2a0280ede10ef607d1ec592ce819940991203941564e8e76 --chmod=0644 https://www.postgresql.org/media/keys/ACCC4CF8.asc /usr/share/keyrings/pgdg.asc
RUN groupadd --gid 1000 node && useradd --gid node --uid 1000 --create-home --shell /bin/bash node \
    && sed -i "s|http://deb.debian.org|$DEBIAN_MIRROR|g" /etc/apt/sources.list.d/debian.sources \
    && apt-get update && apt-get upgrade -y --no-install-recommends \
    && apt-get install -y --no-install-recommends ca-certificates libatomic1 libstdc++6 bubblewrap util-linux \
    && rm -rf /var/lib/apt/lists/* \
    && chmod 0755 /usr/bin/bwrap && bwrap --help | grep -q -- --ro-bind-fd

# 在同一层合并两套根。只对发行版的同名、同元数据、内容相同的程序和库去重。
ARG PGDG_MIRROR=https://apt.postgresql.org/pub/repos/apt
RUN --mount=type=bind,from=sandbox-build,source=/tmp/node-slim,target=/mnt/node-slim \
    --mount=type=bind,from=sandbox-root,target=/mnt/debian \
    --mount=type=bind,from=sandbox-npm,source=/tools/node_modules/npm,target=/mnt/npm \
    --mount=type=bind,source=packages/sandbox/native/linux/rootfs/prepare.sh,target=/mnt/prepare.sh \
    echo "deb [signed-by=/usr/share/keyrings/pgdg.asc] $PGDG_MIRROR bookworm-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
    && mkdir -p /etc/postgresql-common && echo 'create_main_cluster = false' > /etc/postgresql-common/createcluster.conf \
    && apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends postgresql-19 redis-server tini ffmpeg \
    && rm -rf /var/lib/apt/lists/* /etc/ssl/private/ssl-cert-snakeoil.key /etc/ssl/certs/ssl-cert-snakeoil.pem \
    && root=/var/lib/gugu-sandbox/rootfs && mkdir -p "$root" \
    && cp -a /mnt/debian/. "$root/" \
    && sh /mnt/prepare.sh "$root" /mnt/node-slim /mnt/npm \
    && ln "$root/usr/bin/node" /usr/local/bin/node \
    && rm -rf /usr/lib/*-linux-gnu/dri /usr/lib/*-linux-gnu/libLLVM-*.so* /usr/lib/*-linux-gnu/libz3.so.* \
        /usr/lib/*-linux-gnu/mfx /usr/lib/*-linux-gnu/libmfxhw64.so* \
    && hardlink -f -X --method memcmp --minimum-size 8K /usr/lib "$root/usr/lib" /usr/bin "$root/usr/bin" /usr/share "$root/usr/share" \
    && node --version && ffmpeg -version > /dev/null && ffprobe -version > /dev/null \
    && du -sh "$root"
COPY --from=sandbox-build /usr/libexec/gugu-* /usr/libexec/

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
COPY --chmod=0644 apps/web-host/deploy/embedded.ts /app/apps/web-host/deploy/embedded.ts
VOLUME ["/data", "/config"]
CMD ["/usr/bin/tini", "--", "node", "apps/web-host/deploy/embedded.ts"]
ARG GUGU_RELEASE_API_ORIGIN=""
ENV GUGU_RELEASE_API_ORIGIN=$GUGU_RELEASE_API_ORIGIN
ARG GUGU_VERSION=unknown
ARG GUGU_REVISION=unknown
LABEL org.opencontainers.image.version=$GUGU_VERSION \
      org.opencontainers.image.revision=$GUGU_REVISION
