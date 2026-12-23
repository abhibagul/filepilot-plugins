# Containers for Docker

The Docker containers of the server you are on, beside its files. Open an SFTP connection to a
server and the **Docker** panel in the activity bar shows what runs there; everything goes over
that SSH connection with the server's own `docker` command.

## The panel

- Every container with its state, health, image and published ports; stopped ones too if you like.
- **Start**, **stop**, **restart**, and **open a shell** in a running container: FilePilot's SSH
  terminal opens a new tab already inside it (`bash`, or `sh`).
- **CPU and memory** of each container, on request.
- **Compose projects** (Docker Compose v2): **Up**, **Update** (pull the newest images, then recreate
  what changed) and **Restart**.

## A container's tab

Its **log** (the last 100 to 5,000 lines, with times; find a word in it), and its **details**: the
folders it uses — **Open** shows a bind-mounted folder in the file pane — and its environment, with
the values of passwords, tokens and keys hidden.

## Docker on a server (All)

- **Containers**, filterable.
- **Compose**: each project with its files, containers and log; Up, Update, Restart, Stop, Down, and
  **Open its folder**.
- **Images**: pull one, see which are in use, remove the others.
- **Volumes** and **Networks**.
- **Disk and clean-up**: what Docker uses and what can be freed; remove stopped containers,
  leftover or unused images, the build cache, unused volumes (always asked first).

On a server marked **production**, starting, stopping and restarting are confirmed first.

## Workflow blocks

- **Docker: restart a container** (or start, or stop it), e.g. after uploading its settings.
- **Docker Compose: update a project** — pull and up, start, restart, pull or down; `{dockerRunning}`.
- **Docker: run a command in a container**, e.g. `php artisan migrate --force`; `{dockerOutput}`.
- **Docker: clean up** — leftover or unused images, stopped containers, the build cache; `{dockerFreed}`.

## Good to know

- Your SSH user needs to be allowed to use Docker: in the `docker` group, or with `sudo` for docker
  without a password (the setting **Run docker with sudo** tries `sudo -n` when docker says
  permission denied).
- Docker's own volume folders (`/var/lib/docker/volumes`) usually need root to read.
- Needs FilePilot 0.9.0 or later.

Docker and the Docker logo are trademarks or registered trademarks of Docker, Inc. in the United States
and/or other countries. This plugin is not made or endorsed by Docker, Inc.
