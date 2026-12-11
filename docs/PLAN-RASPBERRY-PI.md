# Raspberry Pi support: what is real, what is a stand-in, and what it costs

Status: plan for approval. No code written, nothing scheduled. The December 19
delivery has priority over everything here.

This is the phased plan behind the feasibility answer given on December 5. The
question it answers is not "can we?" (answered) but "in what order, and what does
each step cost in weeks". Every estimate below is a range and an estimate, not a
measurement: nobody on the team has built any of the Linux-board path yet.

## What is real in the app today

| Board | Today | Honest label |
|---|---|---|
| Pico, Pico H (RP2040) | Real. A chip-level RP2040 model in the app runs uploaded firmware, timing accurate to our model. | Real, and the only Pi-class board that is. |
| Pico W | RP2040 part real. The Wi-Fi radio does not exist yet. | "Wi-Fi not available yet." |
| Pico 2 / 2 W (RP2350) | Nothing. No core, no board. | "Not available yet." |
| Every full Linux board (Pi Zero through Pi 5) | Nothing. The app has no QEMU integration, no image picker, no console, no network. | Not offered in the UI at all until Phase 1. |

So the starting point is: one Pi-class board real (RP2040), one missing Wi-Fi
radio, one missing chip (RP2350), and the whole Linux-board story unbuilt.

## The split that decides the plan

Two mechanisms, and they are not equally faithful:

- **A faithful board model** (QEMU's `raspi0`, `raspi1ap`, `raspi2b`, `raspi3b`,
  `raspi3ap`): the guest sees the board's real memory map, its real peripherals
  and its real boot path, and boots an unmodified Raspberry Pi OS image. Slow,
  not cycle-exact, no PWM, and on those boards the network is a virtual USB
  adapter because the onboard Ethernet is not modelled.
- **A generic virtual machine** (`virt`) with a kernel we build: the guest sees
  virtio disk, virtio net and a real XHCI controller. It runs Pi OS software, and
  it is not a Pi. There is no VideoCore, no Pi firmware, no real GPIO hardware.

Pi 1, 2, 3 and Zero fall in the first group. Pi 5 falls in the second: no QEMU
machine models it (QEMU's newest Raspberry Pi board model is `raspi4b`), and
nothing models the RP1 southbridge. Pi 4 is the open case. QEMU has had a Pi 4
machine (`raspi4b`) since 9.0, but it models USB 2 and not the Pi 4's USB 3, it
has no PWM, and its PCIe root complex and Ethernet arrived only in later
releases. Phase 6 therefore begins by evaluating `raspi4b` as the preferred
machine for Pi 4, with `virt` as the documented fallback, and decides between
them on evidence at that point rather than on a premise. That is the honest
answer, and the UI labels below say it in the user's words rather than ours.

Phase 6 is decided on evidence, and the evidence has a pass and a fail. `raspi4b`
wins if Raspberry Pi OS bookworm boots on `raspi4b` under the app's minimum QEMU
version and one real USB device passes through to the DWC2 controller on at least
one host OS. It loses if DWC2 passthrough fails, or if the Pi 4 userland needs
something `raspi4b` does not model. The Pi 4 sentence the app shows for that
board (`src/simulation/qemu/boards.ts`) and the test that pins it are tied to this
decision: whichever way Phase 6 goes, that sentence and its test change in the
same commit as the decision.

## Where a model cannot be faithful, said plainly

- **Pi 5.** No RP1 southbridge, no Pi 5 kernel, no VideoCore. It is
  software-compatible, not hardware-faithful. Nothing we can build in weeks
  changes that.
- **Pi 4.** Same shape: a Pi 4-compatible virtual machine on our kernel. No
  VideoCore, no camera, no DSI, no real GPIO. USB devices are passed through from
  the host, which is real USB but not Pi USB.
- **Pi 1 Model B and Zero 2 W.** No QEMU machine of their own. They are
  approximated by the neighbouring model (1 A+ and 3 A+ respectively) and the
  label says "approximated".
- **Pi 1, 2, 3, Zero.** No PWM, not cycle-exact, and slow under TCG. USB host
  passthrough on these boards is unproven: QEMU lists a USB host controller for
  them and the generic passthrough device attaches to any QEMU USB bus, but I
  found no report of a real device working through it. Do not promise it; spike
  it in Phase 4 and, if it fails, the answer for those boards is virtual USB
  devices only.
- **Pico W.** A virtual access point inside the project, not a radio. No RSSI, no
  channels, no interference, no Bluetooth, no power saving.
- **Guest GPIO.** A virtual Pi's pins do not reach canvas parts in this version.
  A Linux board here is a screen, a shell and a network, not a Pi wired into the
  circuit. Wiring it to the canvas is a separate piece of work with its own
  design (a replacement gpiozero/lgpio layer inside the guest talking to the
  app), and it is not in any phase below.
- **Networking generally.** A per-project private network with fixed addresses,
  host ports on loopback and no DHCP from the user's LAN. A device reaching the
  user's real LAN is a per-device opt-in (Phase 9), not the default.

## Licensing position on everything external

Ahmed's rule, restated: nothing whose licence forbids commercial use goes into
the codebase as source or as a linked library; a program that runs as a separate
process is allowed.

| External thing | Licence | How we use it | Obligation |
|---|---|---|---|
| QEMU | GPLv2 | A separate program the user installs, or the app fetches only after asking. We never link it, vendor it or copy its code. | If we ever ship a QEMU build, we must offer its source. We do not plan to ship one. |
| Linux kernel (our `virt` build) | GPLv2 | Our own config and build, running as the guest. It stays outside our source tree. | If we distribute the binary we publish the source, the config and the build script. Met by construction. |
| Raspberry Pi OS images | Pi OS licence | The user supplies the image path, as with ESP-IDF today. | We never redistribute an image. The app may offer a download, and must ask first. |
| `tartelette` (CYW43439 model) | GPL-3.0 | Reference only for the Pico W work. | Read for behaviour, never copy a line. |
| `rp2040py` (CYW43439 over gSPI) | MIT | Reference only. MIT would permit vendoring; we still write our own from public chip behaviour so the radio model is ours to fix. | Attribution if we ever do vendor it. |
| Velxio, Wokwi | AGPL / closed | Never read, never copied. | None; we stay out of their code. |

**The QEMU floor and Phase 6 pull against each other.** Phase 0 requires QEMU 9.0
or newer. QEMU 9.0's `raspi4b` has no GENET Ethernet model, so if Phase 6 promises
Ethernet to the user, the floor has to rise, and raising the floor is a product
decision with a support cost rather than a footnote. The floor and the Phase 6
machine are therefore decided together, and the constraint is recorded as
`pi-qemu-floor-vs-raspi4b-ethernet` in `docs/ledgers/known-gaps.json`.

## Phases, in build order, with weeks

Weeks are engineer-weeks for one person who knows this codebase, and they assume
the December 19 work is done first. The order is chosen so that each phase leaves
something the user can see and use.

| # | Phase | What it delivers | Weeks |
|---|---|---|---|
| 0 | QEMU finder | The app uses the copy on PATH, or a path the user sets, and offers a download only when he asks. It reads the version, requires 9.0 or newer, and otherwise says "install QEMU" with the command. Nothing runs without it. | 0.5 |
| 1 | Pi 3 boots to serial | Pick a Pi OS image, boot `raspi3b`, see the boot log and a login prompt in a terminal panel, power off cleanly. The first visible Pi. | 1.5-2 |
| 2 | SSH from the host | One loopback host port per device, `ssh -p PORT`, a lease registry that stays stable across reopenings and never hands two projects the same port. | 1 |
| 3 | Project network | Our own L2 switch in the app process, QEMU devices attached over the stream netdev, gateway with static leases, DNS names and optional NAT. Two emulated Pis ping each other. | 2-3 |
| 4 | Manage from the app | Terminal over SSH, file panel over SFTP, `apt install` from a button, desktop over VNC. Includes the USB-passthrough spike for the raspi board classes. | 2 |
| 5 | The other faithful boards | Zero, 1 A+, 2, 3 A+ boot to serial and carry their honest labels; 1 B and Zero 2 W as labelled approximations. | 1 |
| 6 | Pi 4 class: `raspi4b` or `virt`, decided at the start | The user gets Raspberry Pi OS running as a Pi 4, his own USB device visible inside the guest on at least one host OS, and a label that says which hardware the guest thinks it is. `raspi4b` is tried first, because it is a real Pi 4 machine; `virt` with our kernel (mainline arm64, virtio disk and net, XHCI, USB serial and storage classes) is the documented fallback. Either way the spike is the same: virtio net plus XHCI plus passthrough on a Pi OS rootfs is a combination I could not find reported working. | 3-4 (the `virt` path's estimate; `raspi4b` is not estimated until the spike says what it needs) |
| 7 | Pi 5 class | The same virtual machine with a Cortex-A76 profile, labelled as software-compatible. Small because it reuses Phase 6. | 0.5-1 |
| 8 | Pico and ESP32 on the project network | The engine exposes a send-frame / receive-frame port, so a Pico or ESP32 on the canvas is a device on the same project subnet as the Pis. An ESP32 sketch serves a page and a Pi curls it. | 1-1.5 |
| 9 | Bridged LAN, per device | One device gets a real address on the user's network, on macOS and Linux, as an explicit opt-in with a plain-language notice. | 1 |
| 10 | Pico W Wi-Fi | Our own CYW43439 model: gSPI, firmware download, the ioctl layer, scan and join a virtual AP, DHCP, TCP and UDP both ways. The hardest Pico item by a distance. | 3-5 |
| 11 | Cloud host | One public IP, name-based routing to projects, SSH routed by username, each project in its own network namespace. | 3-4 |
| 12 | RP2350 | Separate plan. Armv8-M core first, then the Pico 2 board. | 6+ |

Reading the table honestly: a user-visible, useful Pi story (Phases 0-4) is five
to seven weeks. Faithful Pi 4 and Pi 5 (Phases 6-7) add four to five more, and
they are the two that are labelled stand-ins rather than board models. Pico W
Wi-Fi and RP2350 are each larger than everything before them and belong on their
own line.

None of this fits before December 19, and none of it should start before the
December 19 work is delivered. The earliest honest slice to schedule after that
is Phase 0 plus Phase 1, three weeks for a Pi 3 booting to a login prompt.

## What the UI will say, per model

Exact strings, because the label is the promise:

- Pico, Pico H: "Pico (RP2040). Emulated at chip level. Runs your real firmware.
  Timing is accurate to our model, not to the nanosecond."
- Pico W: "Pico W (RP2040 + Wi-Fi). Emulated at chip level. Wi-Fi joins a virtual
  access point inside your project. There is no real radio and no Bluetooth."
  Until Phase 10: "Wi-Fi not available yet."
- Pico 2 / 2 W: "Not available yet. In development."
- Pi Zero, Pi 1 A+: "Emulated Raspberry Pi board model (QEMU). Runs real
  Raspberry Pi OS images. Slow. No PWM. Not cycle-exact."
- Pi 1 B: "Approximated by the Pi 1 A+ model. Ethernet is virtual."
- Pi 2, Pi 3, Pi 3 A+: "Emulated Raspberry Pi board model (QEMU). Runs real
  Raspberry Pi OS images. Slow. No PWM. Not cycle-exact. Network is a virtual USB
  adapter."
- Pi Zero 2 W: "Approximated by the Pi 3 A+ model. No Wi-Fi hardware: networking
  is virtual."
- Pi 4: "Pi 4-compatible virtual machine. Runs Raspberry Pi OS software on our
  kernel. Not the Pi 4 board: no VideoCore, no real GPIO hardware. USB devices are
  passed through from your computer."
- Pi 5: "Software-compatible with Pi 5. Not hardware-faithful: no RP1 chip, no Pi 5
  kernel. USB devices are passed through from your computer."
- Bridged LAN: "This device is on your real network at <IP>. Other devices on the
  network can reach it."

## Settled

1. **QEMU**: the app uses the copy on PATH when there is one, and offers a
   download only when the user asks for it. It never pulls a few hundred
   megabytes on its own: his connection is slow, and a surprise download on his
   machine is exactly what we have been told not to do.
2. **Our `virt` kernel**: shipped as a release artifact, with its source, its
   config and the build script published alongside. That meets GPLv2 and spares
   the user a cross-toolchain. It is not built at install time.
3. **Guest GPIO**: does not reach canvas parts in v1. See the limits above. A
   Linux board in this version gives a screen, a shell and a network; it does not
   pretend to be a Pi wired into the circuit.
4. **Windows**: loopback TCP instead of UNIX sockets for the network device. That
   is an assumption, marked untested, and it is not promised to the user.

Sources for the technical claims are the same list as the implementation spec of
December 5 (QEMU raspi and USB documentation, the Pi 4 `virt` guide, the
buildroot aarch64-virt kernel config, and the two CYW43439 projects). The label
strings and the week ranges are ours, not sourced.
