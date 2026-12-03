// Does firmware-visible CCOUNT track instructions or the engine's reference counter?
// Spin until CCOUNT advances 240,000 (what a 1 ms delay at 240 MHz means to a delay loop), then raise GPIO2 as the
// end marker. The engine-side measurement is the reference cycles elapsed at that moment: 240,000 means CCOUNT counts
// core cycles (1 per instruction here), 1,440,000 means it counts reference ticks (6 per instruction on classic).
#ifdef BLINK_CHIP_S3
#define GPIO_BASE 0x60004000u
#else
#define GPIO_BASE 0x3ff44000u
#endif
#define GPIO_ENABLE_W1TS (*(volatile unsigned int *)(GPIO_BASE + 0x24))
#define GPIO_OUT_W1TS (*(volatile unsigned int *)(GPIO_BASE + 0x08))
#define RSR_CCOUNT(v) __asm__ volatile("rsr %0, ccount" : "=r"(v))
#ifndef TARGET
#define TARGET 240000u
#endif

static inline unsigned ccount(void) { unsigned v; RSR_CCOUNT(v); return v; }

void main(void) {
  GPIO_ENABLE_W1TS = 1u << 2;
  unsigned start = ccount();
  while ((unsigned)(ccount() - start) < TARGET) { }
  GPIO_OUT_W1TS = 1u << 2; // end marker: the loop is over
  for (;;) { }
}
