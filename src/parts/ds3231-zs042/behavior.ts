import { defineBehavior } from '../sdk';

/**
 * The ZS-042 attaches TWO I2C devices via the device factory (kind 'ds3231-zs042'):
 * the register-level DS3231 at 0x68 and an AT24C32 EEPROM at 0x57 (32-byte pages,
 * 5 ms write cycle with NACK). Nothing left to do per step here.
 */
export default defineBehavior({
  create: () => ({ step: () => {} }),
});
