# Editor over SSH for FilePilot

Open the server folder you chose in VS Code, Cursor, Windsurf or VSCodium, over their
Remote - SSH extension: the whole project, with search, Git, extensions and a terminal on the
server. Right-click a folder (or a file: its folder) → **Open in code editor**, or the empty
space of the file list for the folder you are in.

The editor connects with `ssh` itself: your `~/.ssh/config`, ssh-agent and keys in `~/.ssh`,
or it asks for the password. If the connection uses a key FilePilot has elsewhere, add it to
ssh-agent or to `~/.ssh/config` for that host. The first time, the editor installs its server
part on the server (about a minute).

The first time, FilePilot asks you to allow the plugin to open the editor.

## Settings

- **Editor**: the one installed (VS Code first), or the one you choose.
- **Editor program**: only if it is somewhere unusual.
- **Test settings** says which editor it found.

## Limits

- SFTP connections only. A server behind a jump host needs a `ProxyJump` entry in
  `~/.ssh/config`; then open it from the editor's Remote Explorer.

Visual Studio Code, Cursor, Windsurf and VSCodium are trademarks of their owners. This plugin
is not made or endorsed by them; it starts the editor you installed.
