import { defineBehavior } from '../sdk';

/**
 * Register-level MPU-6050 behavior is attached by the I2C device factory
 * (src/simulation/devices/factory.ts, kind 'mpu6050-gy521'): address from the AD0 pin
 * (0x68 low / 0x69 high), on-board LDO reflected in MIN_VDD; the INT pin is driven by the engine from the device's INT registers. Nothing left to do per step here.
 */
export default defineBehavior({
  create: () => ({ step: () => {} }),
});
