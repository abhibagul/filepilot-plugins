# Git - FilePilot

The history of your Git folders, right where your files are: on this computer and on SFTP
servers (over SSH). It works with any Git host: GitHub, GitLab, Bitbucket, Gitea, Codeberg,
Azure DevOps or your own.

## In every Git folder

Open a folder that is a Git repository (or any folder inside one) and a bar appears above the
file list:

- the **branch**, and how many commits are not pushed (↑) or not pulled yet (↓);
- how many files are changed and not committed;
- the **last commit**: its message, who made it and when;
- **History**, and a link to the repository on GitHub, GitLab or wherever its `origin` is.

## History

A full-width tab with every commit: search the messages, filter by author, and choose one to see
its message, author, date, branches and tags, and the **files it changed** with added and removed
lines. **Compare** shows a file before and after the commit side by side. Each commit and file
links to its page on the Git host.

The **Git** panel in the activity bar shows the recent commits of the repository you are in.

## Changes and branches

The History tab also has:

- **Changes**: the files changed and not committed, each with **Compare** (the last commit and the
  file as it is now). On a server, these are often edits made there by hand: the plugin says so,
  because the next pull may clash with them or a deploy may overwrite them.
- **Branches**: the branches here, with what is not pushed (↑) or pulled (↓), and those only on the
  remote; **Switch** to another.

**Pull** appears in the bar when the branch is behind its remote, and the ↻ button asks the remote
for new commits first (`git fetch`). Pull (fast-forward only) and Switch are always asked first,
with the exact command shown.

## Workflow blocks

| Block | What it does | For later steps |
|---|---|---|
| Git: pull | Gets the new commits (fast-forward only, or merge); stops on uncommitted changes | `{gitCommit}`, `{gitPulled}` |
| Git: check the repository | Stops the workflow unless on the right branch, nothing uncommitted, not behind | `{gitBranch}`, `{gitCommit}` |
| Git: current commit | Reads the commit, branch, message, author and latest tag | `{gitCommit}`, `{gitShortCommit}`, `{gitBranch}`, `{gitMessage}`, `{gitAuthor}`, `{gitTag}` |
| Git: files changed since | The files changed since a tag, commit or branch | `{gitChangedFiles}`, `{gitChangedCount}` |
| Git: commit changes | Commits with your message (and pushes, if you like) | `{gitCommit}` |
| Git: switch branch or tag | Checks out a branch, tag or commit | `{gitCommit}` |
| Git: tag this commit | Tags it, e.g. `deploy-{date}` (and pushes the tag) | `{gitTag}` |

For example: *Git: check the repository* → *Git: pull* on the server → *Clear caches* → a message
“Deployed {gitShortCommit}: {gitMessage}”. In a workflow, the blocks you add are your consent: they
run without asking, and the run's log lists every git command.

## On a file

Right-click a file or folder:

- **History of this file**: only the commits that changed it, also from before it was renamed.
- **Compare with an earlier version…**: choose a commit; the file as it was then and as it is now,
  side by side.

## Good to know

- Git must be installed: on this computer for local folders, on the server for SFTP folders.
- Outside workflows, nothing changes a repository unless you confirm the exact command (pull,
  switch). Asking the remote for new commits (`git fetch`) is not asked: it changes no file.
- Addresses with a token in them (`https://user:token@github.com/…`) are never shown to the plugin.

Git Logo by Jason Long is licensed under the Creative Commons Attribution 3.0 Unported License
(https://creativecommons.org/licenses/by/3.0/). This plugin is not made or endorsed by the Git
project, GitHub, GitLab or Atlassian.
