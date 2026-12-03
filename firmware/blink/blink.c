/*
 * A register-level blink for the ESP32-S3 and the classic ESP32: no SDK, no headers, no library, no network.
 * Every write below is to a documented register (classic TRM ch. 4 GPIO, S3 TRM ch. 5), and the timing is the Xtensa
 * CCOUNT counter, so the toggle interval is a number of CPU cycles and not a guess about loop cost.
 *
 * The point is the emulator's honesty, not the code: if the pad does not toggle, or toggles at the wrong rate, this
 * firmware shows it.
 */
#ifdef BLINK_CHIP_S3
# define GPIO_BASE 0x60004000u
# define CPU_HZ 160000000u
#else
# define GPIO_BASE 0x3FF44000u
# define CPU_HZ 240000000u
#endif

#define GPIO_OUT_W1TS    (GPIO_BASE + 0x08u)   /* set these output bits */
#define GPIO_OUT_W1TC    (GPIO_BASE + 0x0Cu)   /* clear these output bits */
#define GPIO_ENABLE_W1TS (GPIO_BASE + 0x24u)   /* make these pads outputs */

/* A plain GPIO on both chips (the classic DevKit V1's onboard LED is GPIO2; on the S3 it is a free pad). */
#ifndef BLINK_PIN
# define BLINK_PIN 2u
#endif
/* Half a period at 1 Hz, in CPU cycles. */
#ifndef BLINK_HALF_CYCLES
# define BLINK_HALF_CYCLES (CPU_HZ / 2u)
#endif

static inline void w32(unsigned addr, unsigned v) { *(volatile unsigned *)addr = v; }
/* `rsr ccount`: the cycle counter. In this model it advances one per instruction, so the interval below is exact in
 * emulated cycles; on silicon it is the CPU clock. */
static inline unsigned ccount(void) { unsigned v; __asm__ volatile ("rsr %0, ccount" : "=r"(v)); return v; }

__attribute__((noreturn)) void main(void) {
  w32(GPIO_ENABLE_W1TS, 1u << BLINK_PIN);
  w32(GPIO_OUT_W1TC, 1u << BLINK_PIN);          /* start low */
  unsigned next = ccount();
  unsigned on = 0;
  for (;;) {
    next += BLINK_HALF_CYCLES;
    while ((int)(ccount() - next) < 0) { }      /* wait for the deadline, wrap-safe */
    on = !on;
    w32(on ? GPIO_OUT_W1TS : GPIO_OUT_W1TC, 1u << BLINK_PIN);
  }
}
