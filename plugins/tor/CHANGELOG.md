# Changes

## 1.0.1

- When Tor stops while it is on, the panel says Tor is not running (the connections it carries wait) and offers **Try again** and **Turn off**: before, it said "Tor is off" with no way to let those connections go directly again.
- If following FilePilot's own Tor while it starts goes wrong, the panel says so and the next start is followed again (before, it was never followed again until FilePilot restarted).
- The **Tor: check it is on** block says why the address could not be asked, instead of "not going through Tor".
- Its code is now made of modules (in `src/`), built into the one file FilePilot runs.

## 1.0.0

- **Tor panel**: turn Tor on and off, see the address servers see, get a new address, and choose which connections go through Tor (or all).
- Uses Tor Browser's Tor or a Tor service when one is running, else starts its own in the background (and stops it with FilePilot).
- SFTP, FTP and cloud storage, also in syncs, the SSH terminal and for AI agents; connections it carries never connect without Tor.
- Workflow blocks: **Tor: new address** and **Tor: check it is on**; command palette: turn on, turn off, new address.
- Needs FilePilot 0.8.0.
