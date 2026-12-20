#!/bin/sh
# 在部署机安装前，由管理员在干净的 Linux 构建环境生成独立运行根。
set -eu
if [ "$(id -u)" -ne 0 ] || [ "$#" -ne 1 ]; then
    echo "以 root 运行，参数为尚不存在的绝对目标目录" >&2
    exit 2
fi
target=$1
case "$target" in
    /*) ;;
    *) echo "运行根必须使用绝对路径" >&2; exit 2 ;;
esac
if [ -e "$target" ] || [ -L "$target" ] || [ "$(realpath -m -- "$target")" != "$target" ]; then
    echo "运行根目标必须为尚不存在的规范路径" >&2
    exit 2
fi
umask 022
keyring=/usr/share/keyrings/debian-archive-keyring.gpg
if [ ! -r "$keyring" ]; then
    echo "缺少 Debian 软件包签名密钥，请安装 debian-archive-keyring" >&2
    exit 2
fi
# 只允许管理员安装的独立 Node。不能从服务账号的可写目录向可信运行根引入程序。
node_bin=$(realpath -e -- "${GUGU_SANDBOX_NODE:-$(command -v node || :)}") || {
    echo '请指定由 root 安装的独立 Node 26 可执行文件' >&2
    exit 2
}
[ -f "$node_bin" ] && [ -x "$node_bin" ] || exit 2
entry=$node_bin
while [ "$entry" != / ]; do
    mode=$(stat -c '%a' -- "$entry")
    if [ "$(stat -c '%u' -- "$entry")" != 0 ] || [ "$((0$mode & 022))" -ne 0 ]; then
        echo 'Node 及其父目录必须由 root 持有且其他用户不可写' >&2
        exit 2
    fi
    entry=$(dirname -- "$entry")
done
if ! env -i PATH=/usr/bin:/bin "$node_bin" --version | grep -q '^v26\.'; then
    echo '运行根需要独立 Node 26，请用 GUGU_SANDBOX_NODE 指定可信可执行文件' >&2
    exit 2
fi
debootstrap --force-check-gpg --keyring="$keyring" --variant=minbase \
    --include=bash,coreutils,findutils,grep,sed,tar,ca-certificates,perl-base,python3,libatomic1,libstdc++6 \
    bookworm "$target" https://deb.debian.org/debian
# 运行根只读，重建时重新校验 Debian 仓库，不保留安装缓存。
rm -f -- "$target"/var/cache/apt/archives/*.deb
rm -rf -- "$target"/var/lib/apt/lists/*
install -m 0755 -- "$node_bin" "$target/usr/bin/node"
exec sh "$(dirname -- "$0")/prepare-rootfs.sh" "$target"
