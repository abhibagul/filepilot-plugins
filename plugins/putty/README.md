# PuTTY connector for FilePilot

Open PuTTY on the SFTP server you are on, already signed in and in the folder you chose.
Right-click a folder (or a file: its folder) → **Open in PuTTY**, or right-click the empty
space of the file list to open it in the folder you are in. The toolbar and the command
palette have it too.

FilePilot hands PuTTY what it needs, so you type nothing twice:

- **The password** in a file only you can read, given to PuTTY with `-pwfile` and deleted a
  minute later (never on the command line, where other programs could see it). Needs PuTTY
  0.77 or newer; turn it off in the settings to type it yourself.
- **The private key** as a `.ppk` file: the connection's own key file when it already is one,
  else a converted copy (OpenSSH and PEM keys), deleted a minute later.
- **The host key FilePilot trusts** (`-hostkey`), so PuTTY does not ask whether to trust the
  server, and refuses one that changed.
- **The folder**: PuTTY starts in it, with your usual login shell.

The first time, FilePilot asks you to allow the plugin to open PuTTY, and shows how it starts it.

## Settings

- **PuTTY program**: found by itself (Program Files, Scoop, Chocolatey, PATH); choose
  `putty.exe` if it is elsewhere. KiTTY works too (it asks for the password itself).
- **Start from a saved PuTTY session**: its colours, font and window size are used.
- **Hand over the password** and **Use the host key FilePilot trusts**: on by default.
- **Test settings** says which PuTTY it found.

## Limits

- SFTP connections only (PuTTY is an SSH client).
- A connection through a jump host is not set up in PuTTY: use FilePilot's Terminal tab, or a
  saved PuTTY session with an SSH proxy.
- To bring your PuTTY sessions into FilePilot as connections, use **Settings → Import sites**.

PuTTY is © Simon Tatham, under the MIT licence; its icon is used to show what the plugin opens.
