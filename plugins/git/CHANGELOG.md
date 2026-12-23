# Changes

## 1.2.0

- **History**: drag the edge between the commit list and a commit's files to give either more room; FilePilot keeps the width. (Needs FilePilot 0.9.1; before that the list keeps its width.)
- **Ctrl+Alt+G** shows the Git panel (with FilePilot 0.9.1).

## 1.1.0

- **Changes** view: uncommitted files with Compare (last commit and now); on a server it warns these are edits made there.
- **Branches** view: branches here and only on the remote, ahead and behind, **Switch** (asked first).
- **Pull** in the bar and the History tab when the branch is behind (fast-forward only, asked first); ↻ asks the remote for new commits.
- **Workflow blocks**: pull, check the repository, current commit, files changed since, commit changes, switch branch or tag, tag this commit; they give `{gitCommit}`, `{gitBranch}`, `{gitMessage}`, `{gitTag}`, `{gitChangedFiles}` and more to later steps.

## 1.0.0

- A **Git bar** above the file list in Git folders, on this computer and on SFTP servers: branch, ahead and behind, uncommitted changes, the last commit, History, and a link to the repository's host.
- **History tab**: search and filter commits; a commit's message, branches, tags and changed files with line counts; side-by-side **Compare** of a file before and after.
- **Git panel** with the recent commits of the repository you are in.
- **History of this file** (through renames) and **Compare with an earlier version…** in the right-click menu.
- Links to GitHub, GitLab, Bitbucket, Gitea, Codeberg and Azure DevOps.
- Needs FilePilot 0.8.0.
