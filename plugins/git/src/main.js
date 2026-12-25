// Git - FilePilot: the history of Git folders, on this computer and on SFTP
// servers. A bar above the file list (branch, ahead/behind, changes, last
// commit), a side panel of recent commits, a History tab (search, the files
// a commit changed, compare before and after), the history of a single file,
// and links to the commit on GitHub, GitLab, Bitbucket and others.

import { ago, hideCredentials, parseBranches, parseChanges, parseFiles, parseLog, parseStatus, relative, webOf } from './parse.js';
import './bar.js';
import './side-panel.js';
import './history.js';
import './commands.js';
import './steps.js';

if (typeof module !== 'undefined') module.exports = { ago, hideCredentials, parseStatus, parseLog, parseFiles, parseChanges, parseBranches, webOf, relative };
