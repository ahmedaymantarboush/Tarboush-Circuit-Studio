import { defineBehavior } from '../sdk';

/**
 * Behavior attaches outside the per-step hook: the SCCB slave (0x30) is attached by the I2C device
 * factory (kind 'ov2640-camera'), and the DVP frame path is the VirtualCamera with a wiring-derived
 * CameraSpec (src/simulation/camera.ts deriveCameraSpec). Nothing left to do per step here.
 */
export default defineBehavior({
  create: () => ({ step: () => {} }),
});
