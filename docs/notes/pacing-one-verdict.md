# Pacing: one verdict for the toolbar and the monitor panel

Accuracy label: generic-model. Every number in the "harness" sections below comes from a virtual clock inside a test and says nothing about how fast any real machine is. The only real measurement is `docs/notes/esp32s3-realtime-host-finding.md` (2026-12-04, 1 vCPU Intel Xeon Platinum 8375C @ 2.9 GHz): 19 percent dropped, one sample. This note does not promise real time on that class of host.

## What changed

- The toolbar speed readout and the monitor's "Pin latency" row are lengths of one state (`describePacing` in `src/simulation/pacing/verdict.ts`). Thresholds live there once: rate within 2 percent of the target is keeping up, a dropped share above 1 percent is dropping, more than two solver steps of pin lag is lagging.
- Before: the toolbar called a board "on target" within 10 percent of the speed asked for, and the panel called it dropping above a 1 percent dropped share, so a board dropping 5 percent read "running 1.00x" in one and "falling behind" in the other.
- The panel's old `rtf < 1` lagging rule is gone. `rtf` is the worker's compute rate, not the rate the board ran at.
- The dropped share the panel quotes is the app's windowed one (the meter's couple of seconds) when the frame loop supplies it, so a stall that was repaid stops reading as a fault. A caller without the frame loop gets the runner's cumulative figure and the sentence says "since the worker started".
- "Ahead of target" is no longer a toolbar state: a board faster than asked reads as `running Nx`.

## MAX_SPEED, harness (virtual clock, 5 s, worker costing exactly 1 ms of wall per simulated ms)

At MAX_SPEED the app asks for as much simulated time as the machine will take and the runner's queue overflows by design, so the dropped share is measured against an ask that means nothing. The board itself ran at 1.0x (harness true rate 0.99).

Before (panel, original latency.ts):

> Simulated time is falling behind: 29994900 ms dropped since the worker started (100 percent of the time the engine asked for), running at 1.0x real time since start. Pin timing is approximate.

After (panel, same run):

> Running flat out at 1x real time: simulated time is not tied to the wall clock, so there is no clock to keep. Pins are 200 ms behind the circuit.

Toolbar, before and after: `running 1x (max)`. The panel reports applied throughput and says simulated time is not tied to the wall clock. It does not read as keeping up by definition: a worker costing 2 ms per simulated ms at max reads `running 0.5x (max)` in the toolbar and "Running flat out at 0.5x real time" in the panel.

## What is not established

- Real-machine behaviour at MAX_SPEED. The harness reproduces the wording defect, not a measurement.
- Whether a 1 vCPU box can hold real time. The Dec 4 capture says it did not (19 percent dropped, one sample). The panel now says the number and says the pin timing is approximate; it does not promise anything.
- The Arabic strings for the "pins lagging" toolbar wording (`spLagging`, EBAR and EBMSA) were reviewed by the owner's assistant for register, not by a native reviewer of the final UI.
- With several boards, the toolbar and the app's aggregate snapshot are the WORST board's (per-board applied time, never summed: boards share one clock, so two that each ran half their time ran at 0.5x). Each board's own panel is built from that board's own windowed rate, dropped share and pin lag, because workers are independent: a starving board does not slow a healthy one, and a sentence under the healthy board must not say it is dropping. A first version gave every panel the aggregate and printed "falling behind: 50 percent dropped" under a board running at about 1x. A board that leaves the window stops counting toward the worst.
