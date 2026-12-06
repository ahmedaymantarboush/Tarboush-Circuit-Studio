# Security Policy

Circuit Studio runs firmware images and project files it did not write, and it starts external toolchains on the user's machine. Both are attack surfaces.

## Reporting a vulnerability

Do not open a public issue.

TODO: a private reporting address, or enable GitHub private vulnerability reporting and say so here. Until an address exists, contact a maintainer directly.

Include:

- the version or commit you tested,
- the input involved: a project file, a hex, bin, elf or uf2 image, a netlist, or a firmware build,
- what happened: crash, hang, unbounded memory growth, code execution, a file written outside the project, a network request you did not expect,
- steps to reproduce, and the file itself if you can share it.

## In scope

- The emulator core and the WebAssembly boundary: memory safety, sandbox escapes, state corruption across load and step.
- The solver: crafted netlists that crash it, hang it, or make it produce NaN or silently wrong results.
- Parsers for uploaded files: hex, bin, elf, uf2, and project files. Malformed input is in scope.
- Anything that starts an external program: command construction, paths, arguments.
- The web build's handling of untrusted content.

## Out of scope

- Vulnerabilities in ESP-IDF, compilers, or other toolchains you installed. Report those upstream. Tell us if the way the application invokes them makes the problem worse.
- Issues that require a modified build of the application or an already compromised machine.
- Missing hardening with no demonstrated impact. Open a normal issue for those.

## What we do

- Acknowledge the report. TODO: a realistic first-response window, once someone owns the inbox.
- Investigate and tell you what we found, including when we conclude it is not a vulnerability.
- Credit you in the fix note if you want credit.
- No bug bounty. TODO: confirm.

## Supported versions

Pre-release. Only the current `develop` branch is supported. TODO: update this section when releases exist.
