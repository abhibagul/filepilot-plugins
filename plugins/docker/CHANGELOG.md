# Changes

## 1.0.0

- A **Docker** side panel that follows the SSH server you are on, and is its one list of containers: find one (name, image or port), show all, running, those that need a look or stopped; what needs a look first, each Compose project's services, the other containers, each with its memory; restart, a shell (FilePilot's SSH terminal), its files, start or resume; Images, Volumes, Clean up, Activity, Run a container.
- A tab per server, the whole width its own:
  - **Overview**: containers, CPU, memory and disk, with how they went while you looked; the containers that need a look, why, their last health checks or stops, and the button that helps; every container as a card; what happened in the last hour.
  - **A container**: CPU, memory, network and restarts as they go; its log (followed, find, warnings, errors, 4xx and 5xx), details, environment with secrets hidden, processes, health checks; restart, stop, pause, kill, remove.
  - **Its files in FilePilot's file pane** (FilePilot 0.9.1): browse, edit, upload, download, rename and delete inside the container, with what is kept when it is made again, and Restart.
  - **A Compose project**: up, update, restart, stop, down; a card per service; their log; its compose.yaml checked (with what applying it changes), saved (with a .bak) and applied.
  - **Images, volumes, networks**, the disk and clean-up; **Run a container** (environment values never on the command line); **Activity**.
- When Docker can't be used: why, and the command that fixes it, typed into the terminal.
- Workflow blocks: restart a container, update a Compose project, run a command in a container, clean up.
- `sudo -n docker` when docker needs it and sudo needs no password.
