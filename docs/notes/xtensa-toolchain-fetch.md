# Xtensa toolchain fetch script: design before code

Status: design only. No script, no download, no pin values yet. Owner: MCU emulation team. This note exists so the
script that follows has its conditions written down where a reviewer can check the code against them, and so the two
values it cannot invent (the release version and its SHA-256) are named as things a verified download must produce.

Closes nothing on its own. The ledger row `mcu-no-xtensa-compiler` stays open until a blink for the ESP32-S3 and the
classic ESP32 is compiled from these artifacts and its blob hash recorded.

## Why a script at all

Only the C3 has firmware compiled from source in the gate today; the S3 and classic pins are checked with a shipped
IDF hello_world. Compiling for Xtensa needs a toolchain we do not have, and the toolchain is far too large to commit
and is GPL (compiler, with the runtime exception) plus GPL binutils. So it is fetched, verified, used, and never
shipped: the app stays free of it, the repo carries the recipe rather than the bytes.

## Conditions the script must meet

From the project's written rules for the engine (`scripts/fetch-esp32sim.mjs`, `engines/esp32sim/pin.json`) and the
lead's conditions of 2026-12-03:

1. Official Espressif artifacts only: the release host the project itself publishes from, https, nothing mirrored.
2. The version and SHA-256 are pinned in `docs/ledgers/sources.json` (URL, version, hash, licence, date) and in a pin
   file the script reads; the script never takes a hash from the same download or manifest as the bytes it checks.
3. The publisher's own checksum is cross-checked against the pinned value, then the SHA-256 of the downloaded bytes is
   checked. A mismatch stops the run and deletes what was downloaded; nothing is extracted or used.
4. No `curl | sh`, no installer, no `sudo`. Extraction is our own reader, rejecting absolute paths, `..` components and
   symlinks that resolve outside the target, with a cap on compressed and expanded bytes, into a cache directory
   outside the repo. The toolchain is never committed and never bundled.
5. The build runs unprivileged with no network, and the compile step is one recorded command.
6. What lands in the repo is the source of the blink, the exact build command, and the SHA-256 of the compiled blob -
   not the blob's provenance by assertion, but by those three things together.
7. The script is reviewed by Security before it is used; the sha of the branch that adds it goes to Security, not the
   binary.

## Verification order (fail closed at each step)

pin loaded and validated -> cache hit checked against the pin (a cache is not trusted because it exists) -> download
with size cap -> publisher checksum -> pinned SHA-256 -> bounded safe extraction -> artifact structure check (expected
directories and the compiler binary, no unexpected absolute links) -> build with network disabled -> blob SHA-256
recorded -> blob kept out of the repo.

## Tests the script needs (node, no network)

- A pin with a missing or malformed field is refused before any download.
- A checksum mismatch (fixture bytes against a wrong pin) refuses and leaves no extracted tree, and the temp download
  is gone.
- A tar fixture with an absolute member path, with `..`, and with a symlink pointing outside the target: each refused.
- A compressed or expanded size over the cap: refused.
- A cache entry whose bytes do not match the pin: refused, not reused.
- The build step runs with no network (the compile command is fixed, and the test asserts the environment it runs in).
- `scripts/check-ledgers.mjs` sees the new `sources.json` entries and their licences.

## The release: which one, and why (2026-12-03)

First, the finding that decides the rest. No ESP-IDF version is pinned anywhere in this repo. The one IDF build path,
`server/idfBuild.mjs`, deliberately builds with the user's own installed ESP-IDF (`IDF_PATH` in the local settings) and
reads `ESP_IDF_VERSION` at run time; it pins nothing and is not meant to. So a blink cannot inherit an IDF version from
the repo, and choosing a toolchain "to match our IDF" would be choosing against a version we do not have.

That settles the shape of the blink rather than the toolchain: it is register-level, needs the compiler and binutils and
no IDF headers, and therefore no Arduino-ESP32 core and no LGPL question. If an IDF-built blink is ever wanted, pinning
an IDF release comes first, and the toolchain line follows from it - in that order, not the other way round.

With no IDF constraint, the toolchain is chosen on its own merits: a current stable line whose assets publish checksums.

- Release: crosstool-NG tag `esp-16.2.0_20261109`, published 2026-11-10T14:07:21Z, `prerelease: false`, `draft: false`.
- Why this one: it is the current stable line (GCC 16.2, dated 2026-11-09), and every asset in it publishes a sha256
  digest in the release metadata, so the pinned value can be cross-checked against a value that did not come down with
  the bytes. The newest tag is not the reason it was chosen; publishing checksums is.
- Asset for this environment: `xtensa-esp-elf-16.2.0_20261109-x86_64-linux-gnu.tar.gz`, GitHub-published digest
  `sha256:ba3da4d9459bedc951793220bbb57cdaa21a5e9c6e3d292aaece7fda451c74b9`. The gzip twin is the one pinned because
  Node's zlib decompresses gzip in-process with a bounded output length; the xz twin is not used and is not recorded
  here, so nobody later reaches for the wrong one.
- Ruling, stated rather than implied: this fetch builds a blink on a Linux x86_64 host only. It is not a general
  installer, and no Windows or macOS host is supported by it - those stay UNVERIFIED, as everything in this area does.
- Verified from the bytes (2026-12-03): the official asset was downloaded in our build environment, 169,923,417 bytes,
  and sha256 of those bytes is ba3da4d9459bedc951793220bbb57cdaa21a5e9c6e3d292aaece7fda451c74b9 - exactly the digest
  GitHub publishes for the asset. That made it verified-from-bytes; it is now PINNED - the value is in
  `scripts/xtensa-toolchain.mjs` (PINS['esp-16.2.0_20261109']), in `docs/ledgers/sources.json` with its licence and
  date, and it is what `scripts/xtensa-toolchain.mjs` refuses to install anything else against.
- Expanded size, measured: streaming gunzip of the real asset produces 581,447,680 bytes (555 MiB), a 3.4:1 ratio. A
  512 MiB expanded cap therefore refused the real toolchain outright - a bound that refuses the real artefact is a wall,
  not a bound. The caps are now 2 GiB expanded, a 10:1 compression-ratio ceiling checked while decompressing, and the
  compressed-byte cap on the input; the ratio catches a bomb and the absolute cap catches a legitimate giant, and neither
  is relied on alone. The ratio is checked only once 64 MiB of output exists, so a legitimately compressible opening
  cannot trip it, and the absolute cap applies from byte zero. Decompression streams to a temp file rather than holding both buffers, and the sha256 of the
  compressed bytes is checked before anything is decompressed. They were read from the release metadata through the assets
  endpoint (`/releases/440443109/assets`, pages 2 and 3, parsed as JSON rather than read as a truncated blob). A pin is
  written only after the script's own verified download produces the same bytes, cross-checked against the digest
  Espressif publishes as well. That second value is ONE release-wide file,
  `crosstool-NG-esp-16.2.0_20261109-checksum.sha256`, with a line per asset (`<digest> *<filename>`, plus a
  `# <filename>: <bytes> bytes` comment) - not a per-asset `.sha256`, which this release does not ship. The check reads
  our asset's own line, never the first line in the file, and compares both the digest and the declared byte count. If
  the two disagree, the run stops; a second mirror is not tried. Both values are required, not optional: the pin must
  carry `bytes` as a positive integer (`validatePin` refuses otherwise) and the publisher's line must carry a size
  comment, so neither comparison can be skipped for want of a value. A fixture of the real file's four lines for our
  asset is in `src/__tests__/fixtures/xtensa-publisher-checksum.sha256`, so a format change shows up in the gate rather
  than at install time.

## How the ledger records this, and what keeps it honest

The row in `docs/ledgers/sources.json` uses a class added for exactly this case: `external-tool`, meaning a third-party
binary we download, verify and invoke, never vendored. It is not `idea-reference-only` (that is for something read, not
run) and it is not `dependency` (nothing links against it). `allowedInRepo` stays false. The checker enforces five
conditions, and a sixth is enforced here rather than promised:

- `allowedInRepo` false, or the ledger fails.
- the entry carries the pin reference and the digest, and says the tool is invoked as a separate process and is never
  linked, vendored, bundled or shipped.
- `scripts/external-tool-shipping.mjs`, called from `check-ledgers.mjs`, refuses when anything under desktop
  `build.files` or `extraResources`, or inside a `dist` or `release` tree, references the cache directory or the tool's
  own files. That is the condition that keeps "downloaded to our server" from becoming "shipped to a user", and it is a
  test, not a sentence. It fails closed: a `desktop/package.json` that is missing, unparseable or has no `build` section
  is an error, and so is a build config that has moved to `electron-builder.*` anywhere this scan does not read. The
  markers include the cache's own name and `XTENSA_CACHE_DIR`, and `node_modules` inside a shipped tree is scanned,
  because `extraResources` copies `../dist` wholesale. What it cannot see is stated rather than assumed
  (`SHIPMENT_SCAN_GAPS`): it reads text files only, so binaries and asar archives are not opened, and a path assembled at
  runtime from `os.homedir()` plus segments is missed today.
- the entry cites the authority for its download. The class is not a general permission: the authority for this one is
  Ahmed's own messages of 2026-12-02 at 06:09:59 and 06:10:48 EET, paraphrased here, after he was told plainly what had
  already been downloaded to our servers. The verbatim wording stays in the audit record; it is not committed, because
  nobody has confirmed this repo is private.
- the licence stays on the ledger, with its exception (GPL-3.0 WITH the GCC runtime exception), and a GPL tool stays out
  of any distributed artifact.

## What the reader accepts from the real archive (measured 2026-12-03)

The archive was read whole, in process, with the reader as it now stands: 5,415 members in, 4,930 entries out
(4,462 files, 383 directories, 54 symlinks, 31 hardlinks), 485 GNU long-name headers consumed, no refusals. The
longest real name is 142 characters. Refusals before and after the rulings:

| Refusal reason | Before | After |
| --- | --- | --- |
| GNU long-name (`L`) header | 485 | 0 |
| Directory member written `d/` | 382 | 0 |
| Name segment ending with a dot | 33 | 0 |
| Hardlink member | 31 | 0 |
| Symlink target using `..` | 1 | 0 |
| Name segment ending with a space | 0 | 0 |
| Windows reserved name (`CON`, `AUX`, ...) | 0 | 0 |
| **Total members refused** | **932** | **0** |

The after-count has to be zero for the archive to be fetchable: any member still refused means the pinned toolchain
cannot be installed at all. What the relaxations are, exactly:

- A directory member's single trailing slash is stripped and every check runs on the stripped name; a file or symlink
  ending with a slash is still refused, and a directory name that still ends with a slash after stripping is refused.
- No Windows reserved-name rule and no trailing-dot rule: this is a Linux-only build host, and the real GCC headers
  include names like `bits/basic_file.` and real C trees include `include/aux.h`. A trailing space is still refused.
- Hardlinks are accepted only when the target is the exact path of an earlier regular file (or of an earlier hardlink,
  which resolves to the final regular file's bytes); the entry records that canonical path in `copyFrom`, and the
  extractor copies from exactly it. Normalising or case-folding the target was a hole: `h -> ./f`, `h -> F` and
  `h -> /f` were all accepted as if they were `f`, and the copy would then come from a path that does not exist. In the
  real archive all 31 hardlinks name exact earlier paths, e.g. `.../esp32s3/libc.a -> .../esp32s3/libg.a`.
- GNU `L`/`K` and pax `path`/`linkpath` headers are honoured, through the same name checks, capped at 4096 bytes of name
  and 64 KiB of pax record; a member takes at most one `L`, one `K` and one `x` (real tar writes `L` plus `K` for a long
  name with a long link target), a repeat of the same type, a header at end of archive, and any pax global (`g`) header
  are refused; pax accepts only `path` and `linkpath` and ignores every other key. The real archive has 485 `L` headers
  and no `K` or `x` at all, and no member preceded by more than one header, so this rule is not carrying real weight
  here - it is there because a rule narrower than real tar for no reason is a wall.
- A symlink target may use `..` only as a leading run (`../../libexec/x`, never `sub/../x`), and then only when the run
  resolves inside the root with no symlink segment on the resolved path. The one real case is
  `lib/bfd-plugins/liblto_plugin.so -> ../../libexec/gcc/xtensa-esp-elf/16.2.0/liblto_plugin.so` - that is the exact
  link string from the listing, and it is leading-only.

  Why leading-only, and not "resolves inside": after a named segment the lexical answer is not the answer on disk,
  because that segment may itself be a symlink. Security reproduced three archives that the earlier, laxer rule accepted
  and that point at the parent of the extraction root on disk: `a -> .` then `b -> a/..`; `d/l -> ..` then `m -> d/l/..`;
  `y -> x/../z` with `x` defined later. All three are now refused, with those archives as tests, alongside `../x` and
  `../../x` accepted where depth allows and `sub/../x` and a climbing `../../x` refused.

### The trap in that checksum file

Its first 64-hex token belongs to a riscv32 asset, because the file lists every asset in the release. An implementation
that took the first digest it found would have compared our archive against a DIFFERENT asset's digest, and it would have
passed whenever both assets were intact - the worst kind of pass, because it looks like verification and is not. The
parser matches the line whose filename is ours and never the first line; the first version of this code did take the
first token, and the real run caught it before it was committed.

### What the parser refuses, after 19 hostile files

Security ran 19 hostile checksum files against the first parser. Three shapes resolved by position or skipped a check
silently, and each is a refusal with its own test now:

- our asset named twice with two different digests. The first version accepted it when our line came first and refused
  it when the evil line came first, so order decided the answer. Exactly one digest line is required; two is refused
  whichever comes first, and two identical lines are refused as well.
- a missing size comment. `bytes` stayed null and the byte comparison was skipped, so deleting one comment line removed
  the second check without any error. Exactly one size comment is required; absent or repeated is refused. A comment
  that comes after the digest line is still collected, so its position cannot decide the answer either.
- a path-prefixed name, `other/dir/<asset>`, matched by basename. Matching is exact now, and a name carrying a path
  prefix is refused rather than matched by its tail.

The checksum fetch reads its body as a stream: the 64 KiB cap is enforced while reading. The earlier version called
`res.text()` and checked the length afterwards, and Security's probe buffered 5 MB before the refusal arrived.

A stricter parser that refuses the real artefact would be another wall, so it was checked against the real one: Espressif's
release-wide file, 82 lines, parsed with the final parser returns our asset's own digest
`ba3da4d9459bedc951793220bbb57cdaa21a5e9c6e3d292aaece7fda451c74b9` and 169,923,417 bytes, matching the pin. The
refusals above only refuse files that are ambiguous, incomplete or path-prefixed.

### What needs the network

The fetch is the only step that touches the network. Decompression, reading and extraction are entirely offline, so a
build host with the tarball already in its cache needs no network at all - which is the property this whole branch
exists to provide.

## Bounds the reader and the extractor enforce

- A hardlink's own header size is 0, so the bytes it will copy used to be free: one 1 MiB file plus 200 hardlinks was
  accepted under a 2 MiB cap and wrote 201 MiB, and at the real 2 GiB cap one 500 MB file and 10,000 hardlinks would
  write about 5 TB. Each hardlink's source size now counts toward the same expanded total.
- Members are capped at 50,000, generous against the real 5,415, so a million tiny files cannot exhaust inodes.
- Extraction happens in a fresh 0700 staging directory beside the destination, the pinned sha256 is written into it as
  `.xtensa-pin.sha256` last, and only then is it renamed into place. A failed run removes the staging directory, so a
  consumer never finds a half-extracted tree. What the rename does exactly: onto an existing NON-EMPTY directory it
  fails, so a partial leftover is refused rather than reused; onto an existing EMPTY directory it succeeds, because
  rename(2) replaces an empty directory - harmless, and stated here rather than claimed as a refusal. An archive member
  named `.xtensa-pin.sha256` is refused in its own words, so the pin file can never be forged by a member. The swap
  race needs local write access to the cache by the same user, which is outside the hostile-archive threat model.
- The cache root is resolved through its deepest existing ancestor before it is checked: `path.resolve` does not follow
  a symlink in the existing part of a path, so a not-yet-created cache under a symlinked directory was compared as text
  and passed a check the real path fails. The first extraction always starts with a cache directory that does not exist
  yet, so this was the common case, not an edge. The resolved path is what the extractor writes to, so the path checked
  is the path written.
- The extractor re-validates every entry rather than trusting its caller: a hardlink's source must be a safe relative
  path already written in this run, its parents go through the same lstat walk as any write, and its real path must stay
  under the root; a symlink's target goes through the reader's own lexical check, so an absolute target or a ".." after
  a named segment is refused at extraction time too.
- Measured end to end on the real asset (2026-12-03): 169,923,417 compressed bytes to 581,447,680 expanded, 4,930
  entries read, 4,462 files, 383 directories, 54 symlinks and 31 hardlinks written, `.xtensa-pin.sha256` present,
  `xtensa-esp-elf/bin/xtensa-esp32s3-elf-gcc` 385,760 bytes mode 0755, and `libc.a` and `libg.a` the same size with
  different inodes - a byte copy, not a link. Three seconds.

## The download step and the chain

- `fetchToolchain` validates the pin, checks the cache root, walks redirects by hand, refuses anything but a 200,
  streams the body to an exclusive 0600 file while enforcing the compressed-byte cap and hashing, and deletes the file if
  the hash is not the pin's. Nothing is decompressed before the hash matches, so a mismatch never reaches gunzip or the
  reader.
- Every hop, the first URL included, must be https on the default port with no credentials in the URL and an
  allowlisted host. A downgrade to http, a `:8443`, or `user:pw@host` is refused: the sha pin already makes a tampered
  body useless, but the ruling is that this fetch is https-only against the official hosts, and a clear-text request
  leaks who is asking.
- No hang: each request carries an overall deadline (15 minutes) through `AbortSignal.timeout`, and the body read has a
  stall watchdog - no bytes for 60 seconds fails the fetch instead of waiting forever. A slow body that keeps arriving
  completes; a stalled one fails, and both are tested.
- The publisher cross-check is not optional: `installToolchain` fetches the checksum file itself through the same checked
  path (same host rules, same redirects, its own 64 KiB size cap) when it is not handed one, and refuses to install if
  it has neither. A caller cannot forget the second value. It is NOT a second independent source: it comes from the
  same release on the same host through the same redirect chain, so what it establishes is consistency with the
  publisher's own file. The independent part is our side of it - the pin was written by us after reproducing the bytes
  on our own machine.
- `installToolchain` is the whole chain in the order that makes each refusal meaningful: fetch and verify the compressed
  bytes, cross-check Espressif's own `.sha256` asset, decompress exactly one member to a temp file, read the archive with
  its limits, extract atomically under a cache root outside the repo, and delete both temp files on every path. The
  publisher digest and the pin are not independent sources - the publisher file is the same release on the same host -
  but if they disagree, neither is used.
- Known limit, deliberately not fixed yet: the tar is read into memory with one `fs.readFileSync` after decompression
  (581 MB for the real asset), because the reader takes bytes. The compressed download never is. Revisit when either trigger fires: the toolchain
  grows past roughly 1 GB expanded, or peak RSS on the build host becomes a problem. A streaming reader is a refactor to
  do after the blink is proven, not before.

## Open, and honestly not settled here

- The pin itself. The release and asset are chosen above; the hashes stay candidates until the script's own download
  reproduces them and Espressif's `.sha256` asset agrees. A value nobody verified is worse than no value.
- Decompression bounds, and the limit that reads stronger than it is: the compressed-byte cap bounds the INPUT only.
  gzip expands about 1000:1, so 512 MiB in could be hundreds of GiB out, and the expanded cap inside `readTarBounded`
  runs after decompression, which is too late. The gunzip step must enforce the expanded cap itself (`maxOutputLength`
  or a streaming counter that aborts at the cap), refuse concatenated members and trailing bytes after the stream,
  check the sha256 of the compressed bytes before decompressing, and stream to a temp file rather than holding both
  buffers.
- Licence position. The compiler and binutils are GPL with the runtime exception, the Arduino-ESP32 core is LGPL-2.1 and
  is blocked by the repo's ledger rule until the project makes an explicit decision. A blink built against the Arduino
  core would embed LGPL code; a bare IDF or register-level blink avoids that. This note assumes the latter and says so
  plainly rather than leaving it implicit.
- Whether the blink blob is committed at all, or only rebuilt on demand from source plus the recorded command. Current
  leaning: committed only if it is small, with its source, command and hash beside it; otherwise rebuilt.
