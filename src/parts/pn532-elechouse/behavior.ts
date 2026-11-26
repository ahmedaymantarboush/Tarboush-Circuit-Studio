import { defineBehavior } from '../sdk';

/**
 * The Elechouse module reuses the register-level PN532 device, attached by the device
 * factory only when the DIP mode prop selects I2C (SW1 ON, address 0x24). In HSU
 * (factory default) or SPI mode the chip is not visible on the I2C bus, matching the
 * manual. UART/HSU and SPI transports are not modeled yet.
 */
export default defineBehavior({
  create: () => ({ step: () => {} }),
});
