# Folder projects

A project folder is any folder with a `project.tcs` file at its root. The folder is shown and edited as it really is: files are files, folders are folders, in their real places (for example `src/main.ino`, `wiring/notes.txt`). `project.tcs` holds only the circuit. Source files are never packed into it.

## What is where
- `project.tcs`: the circuit (boards, parts, wires, name, notes) plus `sourceDirs`, a map from each board's file group to the folder that holds its code. `fileGroups` is written empty.
- Default folders when `sourceDirs` is missing: `src` for one group, `src/<group id>` for several.
- Everything else in the folder (docs, wiring notes, images, a README) is just files in the tree. The tree hides `.git` and `node_modules`.
- A plain exported `.tcs` file (single-file project) keeps its sources inside, as before. Opening a legacy `project.tcs` that still has `fileGroups` works; the first save writes those files out as real files and empties `fileGroups`.

## Format of project.tcs
- Path: `<folder>/project.tcs`. A `project.tcs` in a subfolder is ignored.
- Content: the normal project JSON, read through `normalizeTcsProject` (so older files still open).
- Written with 2-space indent, a fixed top-level key order, nested keys sorted, and a trailing newline. The same project always gives the same text, so git diffs show only real changes.
- `hostDevices` (the camera, microphone and speaker the user chose for each part) is saved in `project.tcs`, as in GITHUB-PROJECTS.md. Device ids are specific to one browser or machine, so on another machine a missing device makes the app ask the user to pick again.
- `exportedAt` changes only when the content changed. Saving an unchanged project writes nothing.

## Safety rules
- Open and save go through the folder backend, so the picked-folder checks apply: no `.git` or `node_modules`, no traversal, size caps.
- Save writes only what changed: project.tcs if the circuit changed, and each source file whose text changed. Nothing is deleted by a save; deleting is an explicit tree action that the UI must confirm.
- Tree actions (create file, create folder, rename, delete) refuse to overwrite, stay inside the folder, and refuse `.git` and `node_modules`. Deleting a folder that contains a `.git` or `node_modules` anywhere inside is refused.
- Binary files (with NUL bytes) are not loaded as source text.
- A save never overwrites a change made outside the app (a git pull, an editor). The app remembers a hash of the file as last read or written. If any file to be written differs, the result is `conflict` with the list of paths and nothing at all is written. The UI then offers: reload from disk, save as a copy, or keep mine (force).
- Conflicts are also reported if the file appeared or disappeared since the last open or save.
- The read-only web folder can open a project but never saves (`read-only`).
- An unreadable or non-project file gives `invalid` with a short message and is never modified.

## Git
On desktop the backend exposes `rootId`. The git panel uses that same root, so Open folder, Save, and git work on one folder. After a pull or checkout, reload from disk (ask first if there are unsaved changes).

## Reversible
Delete `project.tcs` and the folder is just a folder again. A later version may split source files out of the single file; the reader would keep accepting this format.

## Not verified
Windows and macOS packaged runs are unverified until a person runs the checklist in docs/DESKTOP-TESTING.md.

## In the app: useFolderWorkspace
`src/hooks/useFolderWorkspace.ts` holds the folder as app state. App.tsx creates it once (`const workspace = useFolderWorkspace(...)`) and passes `workspace.rootId` and `workspace.name` to the git panel, so git and the tree work on one folder.
- Status: `closed`, `no-project` (a folder without project.tcs; `save()` writes the current project into it), `ready`, `error` (project.tcs unreadable; never overwritten).
- `dirty`: the circuit or a source file differs from the folder. `dirtyFiles`: plain files with unsaved edits.
- `diskChanged`: git pulled, switched branch or cloned. The app never replaces the project by itself; the UI asks, then calls `reload()`. Unsaved work is never discarded without that choice.
- `conflict`: `{ scope: 'project' | 'file', paths: [{ path, reason }] }`. Choices: `reload()` or `reloadFile(path)` (use disk), `save({ force: true })` or `saveFile(path, { force: true })` (keep mine), `dismissConflict()`.
- `saveProjectCopy()`: "Save as copy". Asks for another folder and writes the current project there; never overwrites (a folder that already has a project.tcs, including the open one, returns `conflict`); leaves the open folder and the conflict as they are. Returns `saved | cancelled | read-only | conflict | error`.
- Files: `openFile`, `editFile`, `saveFile`, `closeFile`, `newFile`, `newFolder`, `rename`, `remove` (ask first). A board's code file edits the project (and is saved by `save()`); any other file is its own buffer.
