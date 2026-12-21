# Open in Terminal for FilePilot

Open your own terminal with `ssh` on the SFTP server you are on, in the folder you chose.
Right-click a folder (or a file: its folder) → **Open in Terminal**, or the empty space of the
file list for the folder you are in. The toolbar and the command palette have it too.

- **Windows**: a new tab in Windows Terminal, or a console window (on Windows 11 that opens
  in your default terminal app). It uses Windows' own OpenSSH.
- **Mac**: Terminal or iTerm.
- **Linux**: your desktop's terminal (GNOME Terminal, Konsole, Xfce, Tilix, Alacritty, kitty,
  WezTerm, xterm…), or the one you set.

FilePilot hands `ssh` the connection's private key as a file deleted a minute later (a
converted copy when it is a PuTTY `.ppk`), and the jump host when there is one (`-J`). ssh
asks for a password itself: OpenSSH takes none from other programs. The first time ssh meets
a server it asks whether to trust it, as usual.

The first time, FilePilot asks you to allow the plugin to open the terminal (and shows how).

## Settings

- **Terminal**: the usual one, Windows Terminal, a console window, Terminal or iTerm, or a
  program you choose (it is given `-e` or `--` and the ssh command).
- **ssh program**: found by itself.
- **Test settings** says what it found.

SFTP connections only.
