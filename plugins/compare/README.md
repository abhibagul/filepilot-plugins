# Compare files for FilePilot

See what differs in your own compare tool: WinMerge, Beyond Compare, Meld, KDiff3 or VS Code,
or any other program you set.

- **Compare with the other side**: right-click a file → it is compared with the file of the same
  name in the folder open in the other pane. Your local copy against the server's, for example,
  before you upload.
- **Compare these two**: select two files (or two folders on this computer) → right-click.

Files on a server are downloaded to temporary copies first and opened read-only where the tool
can (WinMerge, Beyond Compare), so comparing never changes the server. Copies are deleted when
FilePilot closes. The first time, FilePilot asks you to allow the plugin to open the tool.

## Settings

- **Compare tool**: the one installed (WinMerge, Beyond Compare, Meld, KDiff3, VS Code, in that
  order), one you choose, or another program.
- **Compare program**: where it is, if unusual.
- **Its arguments** for another program: `{left} {right}`, with `{leftTitle}` and
  `{rightTitle}` for what each side is.
- **Test settings** says which tool it found.

Folders are compared on this computer only (a server folder would have to be downloaded whole).
