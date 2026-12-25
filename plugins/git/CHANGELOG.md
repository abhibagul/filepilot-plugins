# Changes

## 1.2.0

- **A branch with a dot in its name** (release-0.9, v1.2.x): the bar, side panel and History tab show it whole, with its remote branch, ahead and behind. Before, the name was cut at the dot and the branch looked "local only".
- **Changes** reads file names exactly as they are (git status -z): names with a quote, a backslash or " -> " are shown, and compared, whole.
- **History** reads a commit with one git command instead of three, and Compare does not read it again: quicker, above all on a server.
- A remote's user and token (https://user:token@github.com/…) are left out of git's errors shown in the bar, the History tab and workflow results (git quotes the address when a fetch, pull or push fails).
- History and Compare of a file at a drive's root on Windows (C:\a.txt) look in C:\, not in the current folder of drive C.
- Workflow blocks refuse a branch, tag or commit that starts with "-" (git would take it for an option).
- Its code is now made of modules (in `src/`), built into the one file FilePilot runs.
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
