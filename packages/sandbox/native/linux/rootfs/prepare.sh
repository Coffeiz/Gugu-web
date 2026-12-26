#!/bin/sh
# 仅封装新建的 Debian 暂存目录，禁止在宿主根或正在使用的运行根上清理。
set -eu
target=${1:?}
node=${2:?}
npm=${3:?}
[ "$(realpath -e -- "$target")" = "$target" ] && [ "$target" != / ] &&
    [ -f "$target/etc/debian_version" ] && [ ! -e "$target/etc/gugu-sandbox-release" ] || exit 2
umask 022
cd "$target"
install -d -m 0755 workspace project personal skills proc dev usr/lib/node_modules
install -m 0755 "$node" usr/bin/node
cp -a "$npm" usr/lib/node_modules/npm
ln -s ../lib/node_modules/npm/bin/npm-cli.js usr/bin/npm
ln -s ../lib/node_modules/npm/bin/npx-cli.js usr/bin/npx
# 只保留固定标识，清除构建时的主机信息和临时文件。
rm -f etc/resolv.conf etc/hosts etc/hostname etc/machine-id var/lib/dbus/machine-id
printf '%s\n' '# Gugu sandbox has no DNS' > etc/resolv.conf
printf '%s\n' '127.0.0.1 localhost' '::1 localhost' > etc/hosts
printf '%s\n' 'gugu-sandbox' > etc/hostname
: > etc/machine-id
rm -rf var/cache/apt/* var/lib/apt/lists/* var/log/* tmp/* usr/share/man usr/share/info
find usr/share/doc -type f ! -name copyright ! -iname '*license*' -delete
find usr/lib/python3* -type d \( -name __pycache__ -o -name tests \) -prune -exec rm -rf {} +
# 无显示设备和 GPU。保留软件编解码、常规字重和中日韩字形。
rm -f usr/share/fonts/opentype/noto/*-Bold.ttc usr/share/fonts/opentype/noto/NotoSerifCJK-*.ttc
rm -rf usr/lib/*/dri usr/lib/*/libLLVM-*.so* usr/lib/*/libz3.so.* usr/lib/*/mfx usr/lib/*/libmfxhw64.so* var/cache/fontconfig/*
find usr/share/locale -mindepth 1 -maxdepth 1 -type d ! -name 'zh*' ! -name 'ja*' ! -name 'en*' -exec rm -rf {} +
rm -f usr/share/unicode/*Test.txt
# 默认嵌入可提取文字的字体，避免 CJK 字体按 Type 3 输出后丢失 Unicode 映射。
sed -E '/^[[:space:]]*(font\.sans-serif|pdf\.fonttype)[[:space:]]*:/d' etc/matplotlibrc > tmp/matplotlibrc.clean
cat tmp/matplotlibrc.clean > etc/matplotlibrc
rm tmp/matplotlibrc.clean
printf '\nfont.sans-serif: Noto Sans CJK JP, DejaVu Sans\npdf.fonttype: 42\n' >> etc/matplotlibrc
run() {
    env -i PATH=/usr/sbin:/usr/bin:/bin HOME=/tmp LANG=C.UTF-8 MPLBACKEND=Agg \
        PYTHONDONTWRITEBYTECODE=1 chroot --userspec=65534:65534 "$target" "$@"
}
env -i PATH=/usr/sbin:/usr/bin:/bin HOME=/tmp chroot "$target" /usr/bin/fc-cache -f
run /bin/sh -ec '
    node --version | grep -q "^v26\."
    npm --version
    python -c "import json, venv, pip, PIL, matplotlib.pyplot"
    perl -MIO::Select -MIO::Socket::INET -MIO::Socket::UNIX -
    for cmd in git curl jq less zip unzip xz sqlite3 pdftotext rg file getfacl; do command -v "$cmd"; done
    ffmpeg -version
    ffprobe -version
    fc-list :lang=zh | grep -q "Noto Sans CJK"
    bash --version
' </dev/null >/dev/null
find tmp -mindepth 1 -delete
printf '%s\n' 'gugu-bubblewrap-rootfs-v3' > etc/gugu-sandbox-release
