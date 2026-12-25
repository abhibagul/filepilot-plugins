# Changes

## 1.1.0

- **A new look**, in Tor's purple with the Tor onion: one big Connect button; while connecting, Tor's stages (reaching a relay, loading the list of relays, building a circuit) with its own log line and purple ripples; once on, green ripples and the address servers see.
- **The exit's country**: the panel says where the address servers see is (Germany · exit relay artikel10), from the Tor Project's list of relays, asked through Tor.
- **A dotted map of the way**: from you to the exit's country, through two relays, the line drawn again with each new address. You are placed only by your computer's time zone (your address is never looked up); the two relays are drawn along the way, as Tor does not say where it chose them. Hover a point (or reach it with Tab) for its details: the exit's relay, network, how long it has been a relay and its speed; what each relay knows of you.
- **Watching Tor while it is on**: FilePilot asks every 30 seconds that Tor still answers. If Tor Browser is closed, or Tor stops, the panel says so, the connections it carries wait (never going out with your own address), you get one notification, and they carry on by themselves when Tor answers again. Start FilePilot's own Tor, or turn Tor off, from there.
- **When a server refuses Tor** (FilePilot 0.9.1): the connection says "Refused through Tor"; **Try other addresses** tries three new Tor circuits on it, then keeps the one that worked, or offers **Let it connect directly**: that one goes with your own address while every other connection, new ones too, stays on Tor (**Back on Tor** undoes it).
- **FilePilot's own Tor**: exit countries (only exits in the countries you choose), and **bridges** for networks that block Tor: Snowflake and obfs4 (the bridges Tor Browser has built in, read again from the Tor Project through Tor), or your own lines. Uses the bridge program (lyrebird) of Tor Browser or the Tor Expert Bundle.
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
