# Folder projects

A project folder is any folder with one file at its root: `project.tcs`. It is the same JSON the app already exports and imports, so a folder project and a downloaded project file are the same thing.

## Format
- Path: `<folder>/project.tcs`. A `project.tcs` in a subfolder is ignored.
- Content: the normal project JSON, read through `normalizeTcsProject` (so older files still open).
- Written with 2-space indent, a fixed top-level key order, nested keys sorted, and a trailing newline. The same project always gives the same text, so git diffs show only real changes.
- `hostDevices` (chosen camera, microphone, serial port) is never written. It is specific to one machine and stays in the app.
- `exportedAt` changes only when the content changed. Saving an unchanged project writes nothing.

## Safety rules
- Open and save go through the folder backend, so the picked-folder checks apply: no `.git` or `node_modules`, no traversal, size caps.
- A save never overwrites a change made outside the app (a git pull, an editor). The app remembers a hash of the file as last read or written. If the file differs, the result is `conflict` and nothing is written. The UI then offers: reload from disk, save as a copy, or keep mine (force).
- Conflicts are also reported if the file appeared or disappeared since the last open or save.
- The read-only web folder can open a project but never saves (`read-only`).
- An unreadable or non-project file gives `invalid` with a short message and is never modified.

## Git
On desktop the backend exposes `rootId`. The git panel uses that same root, so Open folder, Save, and git work on one folder. After a pull or checkout, reload from disk (ask first if there are unsaved changes).

## Reversible
Delete `project.tcs` and the folder is just a folder again. A later version may split source files out of the single file; the reader would keep accepting this format.

## Not verified
Windows and macOS packaged runs are unverified until a person runs the checklist in docs/DESKTOP-TESTING.md.
