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

## On a file

Right-click a file or folder:

- **History of this file**: only the commits that changed it, also from before it was renamed.
- **Compare with an earlier version…**: choose a commit; the file as it was then and as it is now,
  side by side.

## Good to know

- Git must be installed: on this computer for local folders, on the server for SFTP folders.
- This version only reads. FilePilot lets plugins change a repository (pull, commit, checkout,
  push) only after you confirm the exact command; the next versions use that for pulling on a
  server and deploying.
- Addresses with a token in them (`https://user:token@github.com/…`) are never shown to the plugin.

Git Logo by Jason Long is licensed under the Creative Commons Attribution 3.0 Unported License
(https://creativecommons.org/licenses/by/3.0/). This plugin is not made or endorsed by the Git
project, GitHub, GitLab or Atlassian.
