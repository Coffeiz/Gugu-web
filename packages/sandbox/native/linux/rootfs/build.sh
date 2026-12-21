#!/bin/sh
# 仅用于原生 Linux。Docker 的独立构建阶段复用同一工具清单和封装脚本。
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
target=${1:?请指定新的运行根}
if [ "$(id -u)" -ne 0 ] || [ -e "$target" ] || [ -L "$target" ] || [ "$(realpath -m -- "$target")" != "$target" ]; then
    echo '请以 root 指定尚不存在的规范绝对路径' >&2
    exit 2
fi
umask 022

# 只复制受信任的 Node 发行版，不继承服务账号的全局包、家目录或 npm 配置。
trusted() {
    entry=$1
    while [ "$entry" != / ]; do
        mode=$(stat -c '%a' -- "$entry")
        if [ "$(stat -c '%u' -- "$entry")" != 0 ] || [ "$((0$mode & 022))" -ne 0 ]; then
            echo 'Node、npm 及其父目录必须由 root 所有且其他用户不可写' >&2
            exit 2
        fi
        entry=$(dirname -- "$entry")
    done
}
node=$(realpath -e -- "${GUGU_SANDBOX_NODE:-$(command -v node || :)}")
npm=$(realpath -e -- "${GUGU_SANDBOX_NPM:-$(command -v npm || :)}")
case "$npm" in
    */npm/bin/npm-cli.js) npm_dir=${npm%/bin/npm-cli.js} ;;
    *) echo '请提供 Node 发行版自带的 npm 入口' >&2; exit 2 ;;
esac
trusted "$node"
trusted "$npm"
unsafe=$(find "$npm_dir" \( ! -user root -o \( ! -type l -perm /022 \) \) -print -quit)
if [ -n "$unsafe" ]; then
    echo 'npm 包含非 root 所有或其他用户可写的文件' >&2
    exit 2
fi
env -i PATH=/usr/bin:/bin "$node" --version | grep -q '^v26\.' || { echo '需要 Node 26' >&2; exit 2; }

mirror=${DEBIAN_MIRROR:-https://deb.debian.org}
keyring=/usr/share/keyrings/debian-archive-keyring.gpg
debootstrap --force-check-gpg --keyring="$keyring" --variant=minbase --include=ca-certificates \
    bookworm "$target" "$mirror/debian"
printf 'deb %s/debian bookworm main\ndeb %s/debian bookworm-updates main\ndeb %s/debian-security bookworm-security main\n' \
    "$mirror" "$mirror" "$mirror" > "$target/etc/apt/sources.list"
env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin DEBIAN_FRONTEND=noninteractive chroot "$target" /bin/sh -ec '
    apt-get update
    apt-get -o Dpkg::Use-Pty=0 upgrade -y --no-install-recommends
    xargs apt-get -o Dpkg::Use-Pty=0 install -y --no-install-recommends
' < "$here/packages.txt"
stripped=$(mktemp)
trap 'rm -f -- "$stripped"' EXIT
strip --strip-unneeded -o "$stripped" "$node"
sh "$here/prepare.sh" "$target" "$stripped" "$npm_dir"
