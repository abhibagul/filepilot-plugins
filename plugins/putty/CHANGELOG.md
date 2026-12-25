# Changes

## 1.0.1

- A connection without a protocol no longer makes the error message itself fail.
- Its code is now made of modules (in `src/`), built into the one file FilePilot runs.

## 1.0.0

- **Open in PuTTY** from the right-click menu of folders and files, the empty space of a file list, the toolbar and the command palette.
- The password goes to PuTTY in a file deleted after a minute (`-pwfile`), the key as a `.ppk` (converted from OpenSSH or PEM when needed), and the host key FilePilot trusts (`-hostkey`).
- PuTTY starts in the folder you chose, with your login shell.
- Settings: where PuTTY is (KiTTY works too), a saved session to take the look from, and a Test that finds PuTTY.
