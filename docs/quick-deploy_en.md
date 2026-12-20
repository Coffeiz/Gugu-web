# Install Web Host for the first time

> The installer instructions require a release containing both `compose.yaml` and `apps/web-host/deploy/install.sh`. If either is missing, use the single-container instructions in the [deployment guide](ops/deploy_en.md) and the image from the same release.

[Documentation](OVERVIEW_en.md) · [简体中文](quick-deploy.md) · [NAS, upgrades and backups](ops/deploy_en.md)

Desktop works on its own. Use these steps on a host **without an existing instance or data volumes**. If you already have data, start with the [upgrade guide](ops/deploy_en.md#upgrade-and-recover).

## 1. Prepare the configuration

Use Docker with Linux containers on amd64 or arm64, Compose with support for `env_file.format: raw`, and a POSIX shell. From the repository root at the desired release, review the [environment template](../.env.example).

```sh
cp -n .env.example .env
chmod 600 .env
```

Edit `.env` and set a strong, unique `ADMIN_PASSWORD`. The default administrator is `admin`. Keep the file out of Git. One container runs the application, PostgreSQL 19 and Redis.

See [Docker environment variables](ops/deploy_en.md#docker-environment-variables) for admin hosts, the public URL, IM and Shell.

## 2. Check and start

The installer builds from source by default. To use a published image, [pull it and export `GUGU_IMAGE`](ops/deploy_en.md#images-and-platforms) in the same shell first. The installer reads image and port settings from the shell and passes `.env` to the container.

```sh
sh apps/web-host/deploy/install.sh --check
sh apps/web-host/deploy/install.sh
```

`--check` validates the Docker environment and Compose configuration without starting containers. Review the installer `apps/web-host/deploy/install.sh` first. It may request administrator privileges to load a dedicated AppArmor profile. To skip sandbox setup, add `--web-only` to the second command.

### Alternative for a web-only installation

If Compose is unavailable, prepare the environment file in step 1, skip the installer and use the commands below. This path omits Shell sandbox setup. Use it only for a fresh deployment without existing volumes of the same names.

```sh
docker build -t gugu-web:local .
docker run -d --name gugu-web --restart unless-stopped --env-file .env \
  --security-opt no-new-privileges:true -p 127.0.0.1:9595:9595 \
  -v gugu-data:/data -v gugu-config:/config gugu-web:local
```

For this option, check startup logs with `docker logs --tail=100 gugu-web`.

## 3. Verify the service

```sh
curl -fsS http://127.0.0.1:9595/health/ready
```

After HTTP 200, open the [workspace](http://127.0.0.1:9595/) and [default admin login](http://127.0.0.1:9595/admin/login). The published port is loopback-only by default. Adjust the URLs if you changed `GUGU_PORT` or the admin path.

If readiness fails after using the installer, run `docker compose --env-file /dev/null -f compose.yaml logs --tail=100 web` and check mount permissions and the database version. If only the sandbox check failed, Web Host may still be running. Check [sandbox requirements](../apps/web-host/deploy/bubblewrap/README.md) before taking further action. Keep both volumes intact.
