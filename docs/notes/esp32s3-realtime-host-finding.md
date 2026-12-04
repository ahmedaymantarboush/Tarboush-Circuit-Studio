# ESP32-S3 real-time on a small host: measured 2026-12-04

Accuracy label: generic-model (esp32sim engine, interpreted). Host: Linux, 1 vCPU Intel Xeon Platinum 8375C @ 2.9 GHz, headless Chrome through Playwright, software rendering, `vite preview` of the build from 180a5148. Windows, macOS and real hardware are UNVERIFIED.

Scenario: Examples, ESP32 Weather Station (DHT22), flashed with an ESP-IDF S3 image (`s3-valid-4m.bin`), Compile & Run, Monitor tab read after 25 s.

| Run | Pin latency panel | Dropped | Rate since start |
| --- | --- | --- | --- |
| No throttle, S3 at the default 240 MHz | level "dropping" | 5103 ms, 19 percent | 1.0x |
| CPU throttle 4x | "Simulated time is falling behind" | 473 ms, 2 percent | 1.8x (toolbar showed running 0.75x of the 1x target) |

Findings:
- The S3 at 240 MHz cannot hold real time on this host: 19 percent of the time the engine asked for was dropped. This is a performance finding about the host, not a model error. The panel says so and labels pin timing approximate.
- Both non-healthy panel states were reproduced and judged on the rendered page. The healthy state was NOT reproduced here: one attempt with a lighter image (`s3-blink.bin`) showed no pin-latency panel at all, so there was nothing to judge. It stays unreproduced on this box.
- The 4x throttle run reads less dropped than the unthrottled run. The two runs are single samples on a shared 1 vCPU box with the first-load work in different places, so no ordering between them is claimed. Repeat on a faster host before drawing conclusions.
