# Pi landing record

Append-only, and it starts at 191397aaff5f552152e11cbe274dd00d50ac4409: heads that landed before that one, 5504f9f6dfd85ae0efc9a252da5abebcc785247b, 73d768fe, 75669bf9e and the fast-forward from 779155a535fe50d52371ebde39e34d45d5dd1a8f itself, are not recorded here and their absence is not evidence that nothing landed. From 191397aaf onward, one entry per head that landed on `develop`, in the order it landed. Each entry is the gate that ran on that exact head, its four return codes, the per-shard test account, and the prerequisites the bundle for that head needed. No prose beyond the fields; if a head was gated but landed under a later head, say which.

A per-shard count is "this head, this file set". `--shard=i/2` hashes each test file's path with sha1, sorts by that hash and slices ranges of `ceil(files / 2)`, so adding one file moves every boundary (see `docs/LOCAL-CI.md`). Compare a part against the same part at the base commit, never against a running total.

## 191397aaff5f552152e11cbe274dd00d50ac4409

- landed: 2026-12-11, fast-forward from 779155a535fe50d52371ebde39e34d45d5dd1a8f, carrying the merge e6169759cdb23cd26fc5bf026eff8e608314bf9a (gated separately at 12298 tests before the fixes below landed on top of it)
- subject: qemu poweroff: a refusal only answers something that was typed, and an exit is not a halt
- gate driver: 2cc62eea4b6700cf969d985d81e7876fbed8b0786d92ca9398016d3576442304
- pin: bb8300680daa7f399bcbca96957e4c064fcd459d, installed MATCH
- static: rc=0, 39s, 32 tests, log sha256 fd73a29056686cd3764800b50f2d758e6cbc953f29cae703648282a439b7c7b7
- engine: rc=0, 17s, log sha256 6e7475ebbeddf68accdbf56a2438a23050a0a2010a7229fd32d4e5b293280d56
- unit-1: rc=0, 333s, 6923 passed, 4 skipped, log sha256 7eace5c45372f4d135fd5306cfdfb3c267e315302a76db1c05e0a1abb9f288fe
- unit-2: rc=0, 263s, 5378 passed, log sha256 87c9c08018a5e41f7b1d13e2e1777cf263c4f70f3a9de121b949e48a1e6a4ddb
- total: 12301 (6923 + 5378), which is the base head's 12298 plus the three cases this head adds, all in unit-2
- bundle: pi-landing-poweroff-e616975.bundle, the .bundle file as sent for that head (sha256 of the bundle file, not of a tree): 5afd7e06e73bc092c75b794d60c0dd658ea904ab4777f4d6ee839302e9136d2b, 8103 bytes, requires 8ff7cfb4b7a91a0ef43d44f34c69ce8d150680d5 and 5504f9f6dfd85ae0efc9a252da5abebcc785247b

## 14dd27cbfd0407fc4a8b9e4dfe0a40b0f1b74ae5

- landed: 2026-12-11, fast-forward from 191397aaff5f552152e11cbe274dd00d50ac4409, carrying 6406571a54f03f8242be7cc8f1512020b110c84b and f4b2cdc0d6ae7fe82653d1c59c5cba1b34e9dc4b
- subject: share dialog: scope the image clause to ESP32, since other boards run a real emulator
- gate driver: 2cc62eea4b6700cf969d985d81e7876fbed8b0786d92ca9398016d3576442304
- pin: bb8300680daa7f399bcbca96957e4c064fcd459d, installed MATCH
- static: rc=0, 39s, 32 tests, log sha256 f0a6f162b1a7585b667e9231aca453bad7b0f047a7a3f2f3e5afc42ffce0d7b5
- engine: rc=0, 16s, log sha256 06953e3dee25291b9b733389a0ea8d8f88d56cfa8ecb554707c110c75e894cc6
- unit-1: rc=0, 339s, 6924 passed, 4 skipped, log sha256 c397d2afc3bf771dd804608acb15ce619cc517da6f8818675d7979f43dc37ecb
- unit-2: rc=0, 269s, 5380 passed, log sha256 97542f5a8e413292cc1b2590c38ef2dcd00f002ea439eaaf27c9f6718d61f175
- total: 12304 (6924 + 5380), which is 191397aaf's 12301 plus the three cases the two share-dialog commits add: the embedded-image round trip in unit-1, and two copy cases in unit-2
- bundle: pi-share-dialog-copy-14dd27c.bundle, sha256 9f6a8f330ff3db9f9ebf1938697a3271aba77a8eec93b746db8ed4ea04a301ae, 6797 bytes, requires 191397aaff5f552152e11cbe274dd00d50ac4409

## 525ff90fc81a05014d0b2387e93af5945aeb4d34

- landed: 2026-12-11, fast-forward from 14dd27cbfd0407fc4a8b9e4dfe0a40b0f1b74ae5, carrying 19cd16a5b, bbe75a1bb and 525ff90fc
- subject: qemu: hold the crash handover with a case, and stop claiming a panic came before the prompt
- gate driver: 2cc62eea4b6700cf969d985d81e7876fbed8b0786d92ca9398016d3576442304
- pin: bb8300680daa7f399bcbca96957e4c064fcd459d, installed MATCH
- static: rc=0, 40s, 32 tests, log sha256 2a2991313f87fd79f3b32a50f07d3e1effd31be5fda5652fa53db8843ca7cffa
- engine: rc=0, 17s, log sha256 8b77f4409af946327006cb8fbc91750d63edb9693c0d05c4a3c50e742017a3b2
- unit-1: rc=0, 335s, 6940 passed, 4 skipped, log sha256 3ca1befb6aedaeba36bd28e9dd75bee2ff1470c2aeb781dbe4d89d248d59e497
- unit-2: rc=0, 269s, 5385 passed, log sha256 0dd95d4711b49308d24975b9bfa68577625c7c80fb28cf08bbf8fa52db9fa05b
- total: 12325 (6940 + 5385), which is the base head's 12304 plus the 21 cases these three commits add: 12 in 19cd16a5b, 8 in bbe75a1bb, 1 in 525ff90fc. Per shard against the base head: unit-1 6924 -> 6940, unit-2 5380 -> 5385
- bundle: pi-board-session-525ff90f.bundle, the .bundle file as sent for that head (sha256 of the bundle file, not of a tree): ad92f42295aa69ade56b2fb6b388cf0cbf39f0cf089429c8f6a25a64dad5c4c7, 13906 bytes, requires 14dd27cbfd0407fc4a8b9e4dfe0a40b0f1b74ae5
