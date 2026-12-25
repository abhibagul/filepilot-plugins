# Tor for FilePilot

Send the connections you choose, or all of them, through [Tor](https://www.torproject.org/):
servers see a Tor address instead of yours, and **New address** gives you another one at any time.
It works for SFTP, FTP and cloud storage (S3 and compatible, Google Drive, Dropbox, OneDrive,
WebDAV and the others), and FilePilot uses it everywhere those connections are used: browsing,
uploads, syncs, the SSH terminal and AI agents.

Open the **Tor** panel in the activity bar:

- **Connect**: FilePilot uses Tor Browser's Tor when Tor Browser is open, or a Tor service on
  this computer, and otherwise starts a Tor of its own in the background (it stops when FilePilot
  closes). The panel shows Tor's stages as it gets ready, then the address servers see and the
  country of that Tor exit (from the Tor Project's list of relays, asked through Tor), on a small
  dotted map: you (placed only by your computer's time zone, never looked up), two relays along
  the way, and the exit.
- **All connections**, or only the ones you switch on in the list. Each says how it is doing:
  open through Tor, waiting for Tor, or refused through Tor.
- **New address**: a new Tor circuit; the open connections move onto it.
- **Check**: asks check.torproject.org which address servers see.

## When Tor stops, or a server refuses it

- While Tor is on, FilePilot asks every 30 seconds that it still answers. If Tor Browser is closed
  or Tor stops, the panel says so, the connections it carries **wait**, and you get one
  notification. They carry on by themselves when Tor answers again; or start FilePilot's own Tor,
  or turn Tor off, from the panel.
- A server that refuses Tor (many hosts block Tor addresses, especially for SSH on an unusual
  port) shows **Refused through Tor**. **Try other addresses** tries three new Tor circuits on it
  and keeps the one that worked; if none does, **Let it connect directly** sends just that one with
  your own address, while every other connection, new ones too, stays on Tor. **Back on Tor** undoes
  it. (FilePilot 0.9.1 and later.)

## FilePilot's own Tor

In the panel, **FilePilot's own Tor…** (or **Exit country**):

- **Exit country**: only Tor exits in the countries you choose are used. The fewer, the slower Tor
  gets, and the easier to tell apart. It needs Tor's list of addresses by country, which Tor
  Browser and the Tor Expert Bundle have.
- **Bridges**, for networks that block Tor: **Snowflake** or **obfs4** (the bridges built into Tor
  Browser, read again from the Tor Project through Tor once it is on), or **your own** lines from
  [bridges.torproject.org](https://bridges.torproject.org). They use lyrebird, the bridge program
  that comes with Tor Browser and the Tor Expert Bundle.

Tor Browser's Tor keeps its own settings for these.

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

- Many hosting companies block Tor addresses, especially for SSH. If a server refuses, try other
  addresses, or let just that one connect directly.
- Tor is slower than your own connection; large uploads take longer.
- Tor hides your address from servers; it does not hide what you send. Use SFTP or FTPS rather than
  plain FTP, as always.

Tor and the onion logo are trademarks of The Tor Project, Inc. This plugin is not made or endorsed
by The Tor Project; it uses the Tor you install.

The map is made from [Natural Earth](https://www.naturalearthdata.com) (public domain).
