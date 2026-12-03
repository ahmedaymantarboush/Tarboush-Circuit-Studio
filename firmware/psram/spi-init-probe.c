// An ESP32-S3 probe for the PSRAM command path over the SPI1 peripheral (CS1), the path a driver uses to configure and test
// the part BEFORE it maps the cache window. It prints one line per step on UART0 as hex, no setup: "<tag> <hex bytes>".
// Question it answers: does the model quietly succeed on commands it does not implement, and where do the bytes come from?
#ifndef PAST_END
#define PAST_END 0x800000u /* first byte past an 8 MB array */
#endif
#define SPI1 0x60002000u
#define R(o) (*(volatile unsigned int *)(SPI1 + (o)))
#define UART_FIFO (*(volatile unsigned int *)0x60000000u)
#define GPIO_BASE 0x60004000u
#define GPIO_ENABLE_W1TS (*(volatile unsigned int *)(GPIO_BASE + 0x24))
#define GPIO_OUT_W1TS (*(volatile unsigned int *)(GPIO_BASE + 0x08))
#define MMU_TABLE (*(volatile unsigned int *)0x600C5000)

static void put(char c) { UART_FIFO = (unsigned char)c; }
static void hex8(unsigned v) { const char *d = "0123456789abcdef"; put(d[(v >> 4) & 15]); put(d[v & 15]); }
static void tag(const char *s) { while (*s) put(*s++); put(' '); }
static void bytes_out(unsigned n) { for (unsigned i = 0; i < n; i++) hex8(R(0x58 + (i & ~3u)) >> ((i & 3) * 8)); put('\n'); }

/* One user-command transaction on CS1 (CS0 disabled): cmd16 in USER2 (16 bits), addr_bits of address, mosi/miso bytes. */
static void xfer(unsigned cmd16, unsigned addr, unsigned addr_bits, unsigned miso, unsigned mosi, const unsigned *w) {
  R(0x34) = 1;                                     /* MISC: CS0 disabled (bit0), CS1 enabled (bit1 clear) */
  R(0x20) = (15u << 28) | (cmd16 & 0xffff);        /* USER2: command bit length 16, value */
  R(0x1c) = (addr_bits ? (addr_bits - 1) << 26 : 0);
  R(0x04) = addr;
  unsigned user = (1u << 31);                      /* command phase */
  if (addr_bits) user |= (1u << 30);
  if (miso) user |= (1u << 28);
  if (mosi) user |= (1u << 27);
  R(0x18) = user;
  R(0x24) = mosi ? mosi * 8 - 1 : 0;
  R(0x28) = miso ? miso * 8 - 1 : 0;
  for (unsigned i = 0; i < 16; i++) R(0x58 + 4 * i) = w ? w[i & 3] : 0xa5a5a5a5u; /* fill W with a marker: untouched bytes show */
  R(0x00) = 1u << 18;                              /* USR */
  while (R(0x00) & (1u << 18)) { }
}

void main(void) {
  GPIO_ENABLE_W1TS = 1u << 2; GPIO_OUT_W1TS = 1u << 2;
  tag("start"); put('\n');
  /* A: no reset, no mode-register setup, no OPI enable: read ID-ish registers and a sync read straight away. */
  xfer(0x009f, 0, 0, 3, 0, 0);        tag("kgd_009f"); bytes_out(3);
  xfer(0x9f9f, 0, 0, 3, 0, 0);        tag("kgd_9f9f(doubled)"); bytes_out(3);
  for (unsigned mr = 0; mr < 5; mr++) { xfer(0x4040, mr, 32, 2, 0, 0); tag("mr_4040"); hex8(mr); put(' '); bytes_out(2); }
  /* B: write four bytes through the command path with a quad opcode (0x38), then read them back with a plain 0x03 and with an
   *    octal-style opcode (0x0000): neither mode was ever enabled, and the read uses no dummy cycles. */
  { unsigned w[4] = { 0x11223344u, 0, 0, 0 }; xfer(0x0038, 0x100, 24, 0, 4, w); tag("wr_38"); put('\n'); }
  xfer(0x0003, 0x100, 24, 4, 0, 0);   tag("rd_03 "); bytes_out(4);
  xfer(0x000b, 0x100, 32, 4, 0, 0);   tag("rd_000b"); bytes_out(4);
  xfer(0x00eb, 0x100, 32, 4, 0, 0);   tag("rd_00eb"); bytes_out(4);
  xfer(0x0b0b, 0x100, 32, 4, 0, 0);   tag("rd_0b0b(doubled)"); bytes_out(4);
  { unsigned w[4] = { 0x55667788u, 0, 0, 0 }; xfer(0x8080, 0x200, 32, 0, 4, w); tag("wr_8080"); put('\n'); }
  xfer(0x0000, 0x200, 32, 4, 0, 0);   tag("rd_0000"); bytes_out(4);
  { unsigned w[4] = { 0xdeadbeefu, 0, 0, 0 }; xfer(0x0002, PAST_END, 24, 0, 4, w); tag("wr_02_past_end"); put('\n'); }
  /* C: commands the model does not list: reset (0x00ff), a made-up opcode, and an unwritten address. */
  xfer(0x00ff, 0, 0, 0, 0, 0);        tag("reset_00ff done"); put('\n');
  xfer(0x7e7e, 0, 0, 4, 0, 0);        tag("bogus_7e7e"); bytes_out(4);
  xfer(0x0003, 0x2000, 24, 4, 0, 0);  tag("rd_03_unwritten"); bytes_out(4);
  xfer(0x0003, 0x7ffffc, 24, 4, 0, 0);tag("rd_03_last_word_of_8MB"); bytes_out(4);
  xfer(0x0003, PAST_END, 24, 4, 0, 0);tag("rd_03_past_end"); bytes_out(4);
  /* D: the cache window sees the same array: map page 0 and read what the command path wrote. */
  MMU_TABLE = 0x8000u;
  tag("window_0x100 "); { unsigned v = *(volatile unsigned int *)0x3C000100u; hex8(v); hex8(v >> 8); hex8(v >> 16); hex8(v >> 24); put('\n'); }
  tag("done"); put('\n');
  for (;;) { }
}
