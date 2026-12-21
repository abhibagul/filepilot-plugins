# Changes

## 1.0.0

- **Tor panel**: turn Tor on and off, see the address servers see, get a new address, and choose which connections go through Tor (or all).
- Uses Tor Browser's Tor or a Tor service when one is running, else starts its own in the background (and stops it with FilePilot).
- SFTP, FTP and cloud storage, also in syncs, the SSH terminal and for AI agents; connections it carries never connect without Tor.
- Workflow blocks: **Tor: new address** and **Tor: check it is on**; command palette: turn on, turn off, new address.
- Needs FilePilot 0.8.0.
