// A PSRAM window probe for the ESP32-S3: program one MMU entry, write a word through the data-bus window, read it back, and
// report the result on GPIO2 (high = the window retained the word). Built with PROBE_MAP_MMU it maps the page first; built
// without it, the window is unmapped and the probe must NOT get its value back - that negative is the point, because a
// window that answers without the mapping would let a program work here that cannot work on the board.
// GPIO4 high marks "the store returned", so a run that dies on the store is distinguishable from one that reads something
// else: without it, a low GPIO2 means either a failed compare or a probe that never got that far.
#define GPIO_BASE 0x60004000u
#define GPIO_ENABLE_W1TS (*(volatile unsigned int *)(GPIO_BASE + 0x24))
#define GPIO_OUT_W1TS (*(volatile unsigned int *)(GPIO_BASE + 0x08))
#define GPIO_OUT_W1TC (*(volatile unsigned int *)(GPIO_BASE + 0x0C))
#define MMU_TABLE (*(volatile unsigned int *)0x600C5000)
#define PSRAM_WINDOW (*(volatile unsigned int *)0x3C000000)

#define PSRAM_PAGE 0u          /* psram page 0 -> window offset 0 */
#define MMU_SPIRAM_BIT 0x8000u /* bit 15 of an MMU entry: this page is PSRAM, not flash */

void main(void) {
  GPIO_ENABLE_W1TS = (1u << 2) | (1u << 4);
#ifdef PROBE_MAP_MMU
  MMU_TABLE = PSRAM_PAGE | MMU_SPIRAM_BIT;
#endif
  PSRAM_WINDOW = 0xdeadbeefu;
  GPIO_OUT_W1TS = 1u << 4; /* the store returned: a trap on the store would skip this */
  unsigned back = PSRAM_WINDOW;
  if (back == 0xdeadbeefu) GPIO_OUT_W1TS = 1u << 2; else GPIO_OUT_W1TC = 1u << 2;
  for (;;) { }
}
