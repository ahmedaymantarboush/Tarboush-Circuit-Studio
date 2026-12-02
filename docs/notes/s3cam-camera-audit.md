# ESP32-S3-CAM camera preview audit (brief 4, 2026-12-02)

Written from the brief, the OV2640 datasheet and the esp32-camera API docs. No Velxio source was read or copied.

Audit (tests in `src/__tests__/s3camPreview.test.ts`, code in `src/simulation/camera.ts`, `src/components/CameraPreview.tsx`):

- The S3-CAM catalog pins match the Freenove / S3-EYE map; the `camera_pins.h` macros give the same pins.
- Right pins: init works and a frame arrives. A wrong data, VSYNC, HREF or PCLK pin (each tested) gives a working init but no frame. A wrong SCCB or XCLK pin fails the probe with 0x105.
- A frame held without `esp_camera_fb_return` starves the pool (1 buffer: second get fails; 2 buffers: third fails); returning it frees the pool.

Small fixes made: the preview shows the sensor fps limit, `held/total` buffers, the format name (quality only for JPEG) and a line saying there is no lens, exposure or noise model. An out-of-range `set_pixformat` is refused with -1 and an unknown format is labelled as such instead of "JPEG".

Gaps are in `docs/ledgers/known-gaps.json` (ids starting `s3cam-`).
