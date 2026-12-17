# Slack, Teams and Discord for FilePilot

Workflow steps that post a title, a message and a colour for how it went:

- **Post to Slack**: a message with a coloured bar (Slack incoming webhook).
- **Post to Microsoft Teams**: an Adaptive Card (a Teams channel's “Workflows” webhook).
- **Post to Discord**: an embed (a channel's webhook).

Messages can use values like `{workflow}`, `{date}`, `{file}` or `{error}`. Put a webhook address in
each step, or a default for each service in **Settings → Plugins**.

Tip: in a workflow, use **If → “The step before had a problem”** to post a red message only when
something failed.

## Permissions

- **Connect to the internet**: only to the webhook addresses you give it.
