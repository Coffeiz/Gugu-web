#!/bin/sh
# 一体化容器首次安装。用户配置作为原始 env_file 交给容器，不在 Shell 中执行。
set -eu
cd "$(dirname -- "$0")/../../.."
policy=apps/web-host/deploy/bubblewrap
case "${1:-}" in
    ''|--check|--web-only) mode=${1:-install} ;;
    *) echo '用法：sh apps/web-host/deploy/install.sh [--check | --web-only]' >&2; exit 2 ;;
esac
[ "$#" -le 1 ] || exit 2
[ -f "${GUGU_ENV_FILE:-.env}" ] || { echo '请先根据 .env.example 准备 .env，设置管理员密码。' >&2; exit 2; }
docker compose version >/dev/null
security=$(docker info --format '{{json .SecurityOptions}}')
limits=$(docker info --format '{{.CgroupVersion}} {{.MemoryLimit}} {{.SwapLimit}} {{.PidsLimit}} {{.CPUCfsQuota}}')
set -- --env-file /dev/null -f compose.yaml
case "$security:$limits" in
    *name=seccomp*":2 true true true true") sandbox=yes ;;
    *) sandbox=no ;;
esac
if [ -r /proc/sys/user/max_user_namespaces ] && [ "$(cat /proc/sys/user/max_user_namespaces)" = 0 ]; then
    sandbox=no
fi
if [ "$mode" = --web-only ]; then sandbox=no; fi
apparmor=no
if [ "$sandbox" = yes ]; then
    set -- "$@" -f "$policy/compose.yaml"
    case "$security" in
        *name=apparmor*)
            apparmor=yes
            set -- "$@" -f "$policy/compose.apparmor.yaml" ;;
    esac
fi
data=${GUGU_DATA_VOLUME:-gugu-data}
config=${GUGU_CONFIG_VOLUME:-gugu-config}
[ "$data" != "$config" ] || { echo '配置卷和数据卷不得相同。' >&2; exit 2; }
docker compose "$@" config --quiet
printf '启用沙盒配置：%s，使用专用 AppArmor：%s。实际隔离能力以服务启动检查为准。\n' "$sandbox" "$apparmor"
[ "$mode" != --check ] || exit 0
existing=$(docker compose "$@" ps --all -q)
volumes=$(docker volume ls --format '{{.Name}}')
if [ -n "$existing" ] || printf '%s\n' "$volumes" | grep -Fxq -e "$data" -e "$config"; then
    echo '检测到已有实例或持久卷。请核对备份并按升级说明操作。' >&2
    exit 2
fi

if [ "$apparmor" = yes ]; then
    # 不把远端 Docker 或虚拟机的策略写进本机。已有定制策略交给管理员审核。
    endpoint=${DOCKER_HOST:-$(docker context inspect --format '{{.Endpoints.docker.Host}}')}
    case "$endpoint" in
        unix:///var/run/docker.sock|unix:///run/docker.sock) ;;
        *) echo '请在 Docker 宿主机安装 AppArmor 策略，或使用 --web-only。' >&2; exit 2 ;;
    esac
    [ -d /etc/apparmor.d ] && command -v apparmor_parser >/dev/null || {
        echo '请在 Docker 宿主机准备 AppArmor 工具，或使用 --web-only。' >&2; exit 2;
    }
    as_root() {
        if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi
    }
    profile=/etc/apparmor.d/gugu-web
    if [ -e "$profile" ] || [ -L "$profile" ]; then
        if [ -L "$profile" ] || ! cmp -s "$policy/docker.apparmor" "$profile"; then
            echo '现有 gugu-web 策略与发布版不同，保留原文件，请管理员核对。' >&2
            exit 2
        fi
        as_root apparmor_parser -r "$profile"
    else
        as_root apparmor_parser -a "$policy/docker.apparmor"
        if ! as_root install -o root -g root -m 0644 "$policy/docker.apparmor" "$profile"; then
            as_root apparmor_parser -R "$policy/docker.apparmor"
            exit 2
        fi
    fi
fi
if [ "$sandbox" = no ]; then
    echo '仅启动 Web 服务。未配置沙盒隔离条件，沙盒命令将被拒绝。' >&2
fi
if [ -n "${GUGU_IMAGE:-}" ]; then
    docker compose "$@" up --no-build -d --wait --wait-timeout 180
else
    docker compose "$@" up --build -d --wait --wait-timeout 180
fi
echo 'Web 服务已就绪。'
if [ "$sandbox" = yes ]; then
    docker compose "$@" exec -T -w /app/apps/web-host web setpriv --bounding-set=-all --no-new-privs \
        --reuid=node --regid=node --clear-groups node --input-type=module -e '
        import { isolatedShellReadiness, resolveBubblewrapRootfs } from "@gugu/sandbox/linux/readiness"
        const s = await isolatedShellReadiness(resolveBubblewrapRootfs(process.env))
        if (!(s.supported && s.ptySupported && s.stdioSupported && s.proxyEnforcement)) process.exitCode = 1
    ' || { echo '沙盒检查未通过，Web 保持运行。请在管理后台核对 Shell 沙盒诊断。' >&2; exit 1; }
    echo '命令、交互终端、MCP 标准流及代理通道均已就绪，默认断网。'
fi
