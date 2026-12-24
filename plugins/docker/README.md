# Containers for Docker

The Docker containers of the server you are on, beside its files. Open an SFTP connection to a
server and the **Docker** panel in the activity bar shows what runs there; everything goes over
that SSH connection with the server's own `docker` command.

## The side panel

The one list of the server's containers, beside its files:

- Find one by name, image or port; show **All**, **Running**, those that need a **Look**, or **Stopped**.
- What **needs a look** first (unhealthy, restarting again and again, stopped with an error), then
  each **Compose project** with its services, then the other containers, each with its memory.
- Point at one (or open it) for its buttons: restart, a shell in it (FilePilot's SSH terminal opens a
  new tab already inside it), its files; start or resume a stopped or paused one.
- **Images**, **Volumes**, **Clean up** and **Activity**, with what they hold, and **Run a container**.
- A container's or project's name opens it in the server's Docker tab; the server's name opens the overview.

## The server's tab

The whole width is the server's: tabs for the overview, each container or project you open, and the
tools (Images and disk, Activity, Run — also there when the side panel is closed).

- **Overview**: the server and its Docker and Compose versions; **containers** (how many run, need a
  look, are paused or stopped), **CPU**, **memory** and **disk**, each with a line of how it went while
  the tab was open; the containers that **need a look**, with why (*its health check (false) has failed
  58 times in a row, every 5 s*), their last health checks or stops, and the button that helps;
  **everything running here** as cards (image, port, CPU and memory); **what happened** in the last
  hour. It is read again every 15 seconds while you look at it.
- **A container**: restart, stop, pause, open a shell, **its files**, kill or remove it; its CPU,
  memory, network and restarts as they go; and
  - **Log**: followed as it grows (new lines every 5 seconds), find a word, only warnings, errors, or
    a web server's **4xx and 5xx** answers, the last 100 to 5,000 lines; beside it the container at a
    glance, its files (inside it, and the folders it keeps) and its health check.
  - **Details**: what it runs, its files, its network; settings you can change while it runs (start
    again by itself, memory and CPU limits, its name).
  - **Environment** (passwords, tokens and keys hidden until you show them), **Processes**
    (`docker top`) and **Health checks** (the last results Docker keeps).
- **Its files** open in FilePilot's own file pane, in a tab of their own (FilePilot 0.9.1 and later):
  browse, open, edit and save, upload, download, rename and delete inside the running container, as
  on any server. A note above them says which folders are kept when the container is made again (its
  volumes and server folders) and offers **Restart** after you change its configuration. Files are
  read and written with `docker exec` as root, so their owner and rights stay as they were.
- **A Compose project**: Up, Update (pull the newest images, then make again what changed), Restart,
  Stop, Down; a card per service (state, port, image, CPU and memory; Log, Restart, Shell, Files);
  the log of all of them, followed; and its **compose.yaml** to edit: **Check** (Docker reads it and
  says what applying it would change: *Applying it makes web again; db and cache stay as they are*),
  **Save** (the old file kept as `compose.yaml.bak`; refused if the file changed on the server since
  you opened it), **Save and apply**.
- **Images, Volumes, Networks**: which containers use each; pull an image, run one, remove what
  nothing uses; make a network. Beside them the **disk** Docker uses and **clean-up**: stopped
  containers, leftover image layers, unused images, the build cache, unused volumes — each with what
  it frees, always asked first.
- **Run a container**: image, name, ports (only for this server, or for everyone), environment (or
  read from a `.env` file on the server), volumes and folders, restart policy, network, command — with
  the `docker run` command it makes. The image is pulled first when it isn't there. Environment values
  go to Docker in a file only your user can read, removed right after: never on the command line.
- **Activity**: what happened in the last hour, day or week.

On a server marked **production**, every button that changes something is confirmed first.

When Docker can't be used, the panel says why, and offers the one thing that fixes it: install it,
add your user to the docker group, or start its service (each typed into FilePilot's terminal).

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
- Docker can change a running container's memory or CPU limit, but not take one away.
- A container's files in the file pane need a shell (`sh`) inside it; images without one (distroless)
  still show their folders on the server.
- Needs FilePilot 0.9.0 or later; a container's files in the file pane need 0.9.1.

Docker and the Docker logo are trademarks or registered trademarks of Docker, Inc. in the United States
and/or other countries. This plugin is not made or endorsed by Docker, Inc.
