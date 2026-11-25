import { defineBehavior } from '../../sdk';

/** Skeleton: a real sensor decodes the I2C transaction from SDA/SCL here and answers register reads. */
export default defineBehavior({
  create() {
    return {
      step(ctx) {
        const raw12 = Math.round(Number(ctx.props.tempC ?? 25) / 0.0625) & 0xfff; // register 0 value
        void raw12;
        void ctx.readPin('SCL');
      },
    };
  },
});
