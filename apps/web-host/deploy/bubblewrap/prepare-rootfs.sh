#!/bin/sh
# 原生安装和镜像构建共用目录布局、隔离标识和固定网络信息。
set -eu
target=${1:?}
case "$target" in /*) ;; *) exit 2 ;; esac
[ "$(realpath -e -- "$target")" = "$target" ] && [ "$target" != / ] && [ -d "$target/etc" ] || exit 2
install -d -m 0755 "$target/workspace" "$target/project" "$target/personal" "$target/skills"
# 运行根只保留固定值。
rm -f -- "$target/etc/resolv.conf" "$target/etc/hosts" "$target/etc/hostname" \
    "$target/etc/machine-id" "$target/var/lib/dbus/machine-id"
printf '%s\n' '# Gugu sandbox has no DNS' > "$target/etc/resolv.conf"
printf '%s\n' '127.0.0.1 localhost' '::1 localhost' > "$target/etc/hosts"
printf '%s\n' 'gugu-sandbox' > "$target/etc/hostname"
: > "$target/etc/machine-id"
# 不挂载宿主 /proc、/home 或依赖目录。降权检查独立运行根的解释器和动态链接库。
env -i PATH=/usr/sbin:/usr/bin:/bin chroot --userspec=65534:65534 "$target" /bin/sh -ec '
    /usr/bin/node --version | grep -q "^v26\."
    /usr/bin/python3 -B -c "import json, sys"
    /usr/bin/perl -MIO::Select -MIO::Socket::INET -MIO::Socket::UNIX -
    /bin/bash --version
' </dev/null >/dev/null
printf '%s\n' 'gugu-bubblewrap-rootfs-v2' > "$target/etc/gugu-sandbox-release"
