# Tor for FilePilot

Send the connections you choose, or all of them, through [Tor](https://www.torproject.org/):
servers see a Tor address instead of yours, and **New address** gives you another one at any time.
It works for SFTP, FTP and cloud storage (S3 and compatible, Google Drive, Dropbox, OneDrive,
WebDAV and the others), and FilePilot uses it everywhere those connections are used: browsing,
uploads, syncs, the SSH terminal and AI agents.

Open the **Tor** panel in the activity bar:

- **Turn Tor on**: FilePilot uses Tor Browser's Tor when Tor Browser is open, or a Tor service on
  this computer, and otherwise starts a Tor of its own in the background (it stops when FilePilot
  closes). The panel shows how far Tor got, then the address servers see.
- **All connections**, or only the ones you switch on in the list.
- **New address**: a new Tor circuit; the open connections move onto it.
- **Check**: asks check.torproject.org which address servers see.

Connections that go through Tor show **via Tor** in the status bar and a **Tor** mark in the
connection list.

## Safe by default

While Tor is on, the connections it carries **never connect without it**: if Tor is not running yet
(or has stopped), they wait or fail instead of going out with your own address. Host names are
looked up through Tor too. When you turn Tor off, they connect directly again. If Tor was on when
FilePilot closed, it comes back on when FilePilot starts.

## What you need

One of these on your computer:

- [Tor Browser](https://www.torproject.org/download/): open it and connect; or FilePilot starts
  the Tor inside it by itself;
- the [Tor Expert Bundle](https://www.torproject.org/download/tor/) (choose its `tor.exe` in the
  settings if it is not found);
- a Tor service (port 9050), as on Linux with `apt install tor`.

## Workflow blocks

- **Tor: new address**, e.g. before each upload.
- **Tor: check it is on**: stops the workflow unless the connections really go through Tor, so an
  upload never comes from your own address by mistake.

The command palette has **Tor: turn on**, **Tor: turn off** and **Tor: new address**.

## Good to know

- Many hosting companies block Tor addresses, especially for SSH. If a server refuses, switch that
  connection off in the panel.
- Tor is slower than your own connection; large uploads take longer.
- Tor hides your address from servers; it does not hide what you send. Use SFTP or FTPS rather than
  plain FTP, as always.

Tor and the onion logo are trademarks of The Tor Project, Inc. This plugin is not made or endorsed
by The Tor Project; it uses the Tor you install.
