# Operate a self-hosted Gugu instance

> The installer instructions require a release containing both `compose.yaml` and `apps/web-host/deploy/install.sh`. If either is missing, use the single-container instructions in the NAS section below and the image from the same release.

[Documentation](../OVERVIEW_en.md) · [First installation](../quick-deploy_en.md) · [简体中文](deploy.md)

## Images and platforms

Choose a [release](https://github.com/Coffeiz/gugu-workspace/releases) that includes Web Host. Replace `vX.Y.Z` with its exact tag, including the leading `v`. The [release workflow](../../.github/workflows/docker-release.yml) publishes the same multi-platform index to GHCR and `docker.io/coffeiz/gugu-web`. Desktop-only releases do not publish an image. Check the digest and Cosign signature for the selected release before deploying.

```sh
export GUGU_IMAGE='ghcr.io/coffeiz/gugu-web:vX.Y.Z'
docker pull "$GUGU_IMAGE"
```

Docker selects Linux amd64 or arm64. Use Linux containers on macOS or Windows. For an offline NAS, pull on a connected machine with `docker pull --platform linux/arm64 "$GUGU_IMAGE"` (use `linux/amd64` for x86-64). Export with `docker image save -o gugu-web.tar "$GUGU_IMAGE"`, verify the transfer and import the archive on the NAS. The archive is created locally.

## Docker environment variables

**For a new installation with admin access, set only `ADMIN_PASSWORD` to get started.** On a NAS, enter each name and value in the container settings. For command-line deployment, copy the [environment template](../../.env.example) and add optional settings as needed, one `NAME=value` per line. The container manages PostgreSQL and Redis internally. Leave external database addresses and ports unset.

| Container variable | Image default | When to change it |
| --- | --- | --- |
| `ADMIN_PASSWORD` | Empty | Set a unique strong password. An empty value prevents admin login on a fresh installation. Older instances may retain a previous password. |
| `ADMIN_USERNAME` | `admin` | Change the admin login name. |
| `ADMIN_SECURITY_PATH` | `admin` | For a custom admin entry, supply 16–128 letters, digits, hyphens or underscores without a slash. |
| `ADMIN_ALLOWED_HOSTS` | Empty | Empty skips the admin hostname check. To restrict access by Host header, enter names such as `admin.example.org,admin.example.net` without schemes or paths. Other hosts return 404. This does not filter client IPs. |
| `GUGU_SITE_PUBLIC_URL` | Empty | Behind a reverse proxy or for links to web forms in IM, use the browser-facing origin such as `https://gugu.example.org`. A non-default port is allowed. Omit paths. The configuration file’s `public_app_url` takes precedence. |
| `SECRET_KEY` | Empty | Leave empty to generate and reuse `/config/.secret-key` on first start. If supplied manually, preserve the same value across migrations and restores. |
| `IM__RUNTIME_OWNER` | `disabled` | Set to `node` and configure the platform to receive messages. Enable consumption on one instance per bot. |
| `AGENT__SHELL_ENABLED` | `true` | Set to `false` to disable Shell. Execution still requires a working sandbox and authorization. |
| `AGENT__SHELL_SYSTEM_ENABLED` | `false` | Keep system-wide Shell disabled for normal deployments. |
| `SANDBOX__NETWORK_PROFILE` | `none` | Sandbox networking is off by default. See [host requirements](../../apps/web-host/deploy/bubblewrap/README.md). |
| `CREDENTIALS_MASTER_KEY` | Empty | Master key material for BYOK. Leading and trailing whitespace is stripped before derivation. |
| `CREDENTIALS_MASTER_KEY_FILE` | Empty | Path to a master key file. Its contents are derived the same way, after stripping leading and trailing whitespace. |

**Master key material is stripped of leading and trailing whitespace before derivation**, so for ASCII key material, supplying the same passphrase through an environment variable and through a key file derives the same key. If an environment variable already carried surrounding whitespace, upgrading to a version that strips it changes the derived key, and the upgraded service will fail during configuration loading before serving the admin interface. **Before upgrading**, use the old version with a full backup to recover/switch to a value without surrounding whitespace and re-enter affected credentials.

Before rotating a key or upgrading across a change in key derivation, stop new tasks and complete or cancel pending confirmations in the old version. Re-entering model credentials leaves existing sealed confirmations unchanged. If an old confirmation cannot resume, check the execution record before starting and confirming the action again.

**Recreate the container with the same mounts after editing its environment.** Restarting alone does not reread the host file. Keep secrets out of Git. Leave internal listener, storage, log and key paths at their image defaults. Change the host port mapping and keep port `9595` inside the container.

### Compose launch settings

For the repository configuration `compose.yaml`, use `export` in the shell that starts the installer. When importing an image directly on a NAS, select the image, port and mounts in the NAS interface.

| Setting | Default | Purpose |
| --- | --- | --- |
| `GUGU_IMAGE` | `gugu-web:local` | The installer builds from source when unset or uses the specified image. |
| `GUGU_ENV_FILE` | `.env` | File containing the container environment. |
| `GUGU_PORT` | `9595` | Port published on the host loopback interface. |
| `GUGU_DATA_VOLUME` / `GUGU_CONFIG_VOLUME` | `gugu-data` / `gugu-config` | Mount at `/data` and `/config` respectively. Changing names selects different volumes without migrating data. |

## NAS and persistent storage

Create a single container. Map TCP 9595 to a trusted interface and attach **two dedicated writable directories**. Startup adjusts permissions. Do not mount a shared home directory. The Compose example `compose.yaml` publishes to loopback and uses named volumes instead.

| Mount | Default volume | What to preserve |
| --- | --- | --- |
| `/data` | `gugu-data` | User files, PostgreSQL, Redis, model key material and logs |
| `/config` | `gugu-config` | Generated service secrets, database password and `config.override.json` |

Provide `ADMIN_USERNAME` and a strong `ADMIN_PASSWORD`. An empty password disables admin login. Keep externally supplied secrets and the original environment file with the backup. No external database or Redis address is required. Only one instance should consume IM events for a given account. Set `IM__RUNTIME_OWNER=node` there only.

## Network and checks

- Terminate TLS at the reverse proxy, preserve Host and cookies, enable WebSocket upgrades and disable buffering for SSE. Keep PostgreSQL and Redis private.
- Restrict admin access with `ADMIN_ALLOWED_HOSTS`. The default login is `/admin/login`. If using a custom `ADMIN_SECURITY_PATH`, use 16–128 letters, digits, underscores or hyphens without a slash. Visit that path before signing in within 15 minutes. Protect the path from logs and caches. A direct request without the entry cookie can return 404.
- Check `/health` for liveness and `/health/ready` for readiness. Test sign-in, projects, file access, previous attachments and live updates with a test account. Check IM delivery separately.
- A healthy web service does not guarantee a working terminal. Check Shell diagnostics for user namespaces, cgroup v2 limits, seccomp and AppArmor. Review the [sandbox guide](../../apps/web-host/deploy/bubblewrap/README.md) before enabling execution. Do not grant privileged access or mount the Docker socket to fix a failed probe.

## Upgrade and recover

1. Record the current image digest, mount names, environment and sandbox settings. The admin update page reports status. The operator replaces the container. The first-install script refuses existing instances and volumes.
2. Check `/data/postgres/PG_VERSION`. The current image embeds PostgreSQL 19. For earlier major versions, export with the original version and rehearse a restore into a separate PostgreSQL 19 instance. External database deployments require an explicit migration. Removing connection variables does not copy data.
3. Test migrations and recovery on an isolated copy. Stop writes and IM consumption before the final consistent backup of both mounts and all external secrets. Never let two services open the same database volume concurrently.
4. Recreate the container with the verified image and original mounts, port mapping and security settings. Wait for migrations, repeat the checks above and restore traffic. Keep the previous image and backup.
5. If recovery is needed, stop new writes. If the schema changed, restore the matching database, Redis, files, configuration and keys from the same backup before restarting the previous image. Never delete volumes or edit the migration ledger to bypass checks.
