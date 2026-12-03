// An ESP32-S3 probe for the quad-PSRAM INIT commands over SPI1 (CS1), one command at a time. Build with -DSEQ=0x66,0x99 (any list of
// 8-bit commands). It sends each command alone (no data phase), then does one quad write (0x38) and one quad read (0xEB) of the
// same word and prints "rd_eb <hex>". Which notices the engine queued is read from the fault ABI by the test, not printed here:
// what matters per command is whether it was ACCEPTED (no "unimplemented" notice) and whether it counted as init (the data
// commands that follow raise no "used before reset" notice). Not a driver: the sequence is only what a driver sends.
#ifndef SEQ
#define SEQ 0xfffeu /* 0xfffe: send nothing */
#endif
#define SPI1 0x60002000u
#define R(o) (*(volatile unsigned int *)(SPI1 + (o)))
#define UART_FIFO (*(volatile unsigned int *)0x60000000u)
static void put(char c) { UART_FIFO = (unsigned char)c; }
static void hex8(unsigned v) { const char *d = "0123456789abcdef"; put(d[(v >> 4) & 15]); put(d[v & 15]); }
static void tag(const char *s) { while (*s) put(*s++); put(' '); }

static void xfer(unsigned cmd, unsigned addr, unsigned addr_bits, unsigned miso, unsigned mosi, unsigned word) {
  R(0x34) = 1;                                     /* CS0 disabled, CS1 enabled */
  R(0x20) = (7u << 28) | (cmd & 0xffff);           /* 8-bit command, the quad-PSRAM shape */
  R(0x1c) = (addr_bits ? (addr_bits - 1) << 26 : 0);
  R(0x04) = addr;
  unsigned user = (1u << 31);
  if (addr_bits) user |= (1u << 30);
  if (miso) user |= (1u << 28);
  if (mosi) user |= (1u << 27);
  R(0x18) = user;
  R(0x24) = mosi ? mosi * 8 - 1 : 0;
  R(0x28) = miso ? miso * 8 - 1 : 0;
  for (unsigned i = 0; i < 16; i++) R(0x58 + 4 * i) = i == 0 ? word : 0xa5a5a5a5u;
  R(0x00) = 1u << 18;
  while (R(0x00) & (1u << 18)) { }
}

void main(void) {
  static const unsigned seq[] = { SEQ, 0xffffu };  /* 0xffff ends the list, 0xfffe is skipped */
  tag("start"); put('\n');
  for (unsigned i = 0; seq[i] != 0xffffu; i++) if (seq[i] != 0xfffeu) xfer(seq[i], 0, 0, 0, 0, 0);
  xfer(0x38, 0x100, 24, 0, 4, 0x11223344u);
  xfer(0xeb, 0x100, 32, 4, 0, 0);
  tag("rd_eb"); for (unsigned i = 0; i < 4; i++) hex8(R(0x58) >> (i * 8)); put('\n');
  tag("done"); put('\n');
  for (;;) { }
}
