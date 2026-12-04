// ESP32-S3 PSRAM characterization probe. One scenario per build (-DSCEN=n); it prints "<tag> <hex>" lines on UART0 and ends with
// "done". It pins what the model answers TODAY, it is not a driver. Scenarios:
//  1: a real QUAD init (0x66 0x99 0x35 0xc0) and then OCTAL commands (0x8080 write, 0x0000 read, 0x4040 MR2 read) to the same part
//  2: quad reads with the wrong and the right dummy count (0x0b, 0xeb, 0x03), the dummy length register read back as a control
//  3: a word written through the cache window, read through SPI1 at once, no cache operation in between
//  4: the cache window with an MMU entry and no SPI1 traffic at all
//  5: the REAL quad driver's order (ESP-IDF v5.5.4 ap_quad.c): 0xF5, a data write/read check, THEN 0x66 0x99 0x35
//  6: the REAL octal driver's order (octal.c): MR0 write 0xC0C0, write/read check 0x8080/0x0000, THEN MR2 read 0x4040
#ifndef SCEN
#define SCEN 1
#endif
#define SPI1 0x60002000u
#define R(o) (*(volatile unsigned int *)(SPI1 + (o)))
#define UART_FIFO (*(volatile unsigned int *)0x60000000u)
#define MMU_TABLE (*(volatile unsigned int *)0x600C5000)
__attribute__((unused)) static void put(char c) { UART_FIFO = (unsigned char)c; }
__attribute__((unused)) static void hex8(unsigned v) { const char *d = "0123456789abcdef"; put(d[(v >> 4) & 15]); put(d[v & 15]); }
__attribute__((unused)) static void tag(const char *s) { while (*s) put(*s++); put(' '); }
__attribute__((unused)) static void bytes_out(unsigned n) { for (unsigned i = 0; i < n; i++) hex8(R(0x58 + (i & ~3u)) >> ((i & 3) * 8)); put('\n'); }

/* One CS1 transaction. cmd_bits is the command length (8 or 16); dummy is the dummy-cycle count programmed (0 = no dummy phase). */
__attribute__((unused)) static void xfer(unsigned cmd, unsigned cmd_bits, unsigned addr, unsigned addr_bits, unsigned dummy, unsigned miso, unsigned mosi, unsigned word) {
  R(0x34) = 1;
  R(0x20) = ((cmd_bits - 1) << 28) | (cmd & 0xffff);
  R(0x1c) = (addr_bits ? (addr_bits - 1) << 26 : 0) | (dummy ? dummy - 1 : 0);
  R(0x04) = addr;
  unsigned user = (1u << 31);
  if (addr_bits) user |= (1u << 30);
  if (dummy) user |= (1u << 29);
  if (miso) user |= (1u << 28);
  if (mosi) user |= (1u << 27);
  R(0x18) = user;
  R(0x24) = mosi ? mosi * 8 - 1 : 0;
  R(0x28) = miso ? miso * 8 - 1 : 0;
  for (unsigned i = 0; i < 16; i++) R(0x58 + 4 * i) = i == 0 ? word : 0xa5a5a5a5u;
  R(0x00) = 1u << 18;
  while (R(0x00) & (1u << 18)) { }
}
__attribute__((unused)) static void word_out(unsigned v) { hex8(v); hex8(v >> 8); hex8(v >> 16); hex8(v >> 24); put('\n'); }

void main(void) {
  tag("start"); put('\n');
#if SCEN == 1
  xfer(0x66, 8, 0, 0, 0, 0, 0, 0); xfer(0x99, 8, 0, 0, 0, 0, 0, 0); xfer(0x35, 8, 0, 0, 0, 0, 0, 0); xfer(0xc0, 8, 0, 0, 0, 0, 0, 0);
  xfer(0x0038, 16, 0x100, 24, 0, 0, 4, 0x11223344u);   tag("quad_wr_38");  put('\n');
  xfer(0x00eb, 16, 0x100, 32, 0, 4, 0, 0);             tag("quad_rd_eb");  bytes_out(4);
  xfer(0x8080, 16, 0x200, 32, 0, 0, 4, 0x55667788u);   tag("oct_wr_8080"); put('\n');
  xfer(0x0000, 16, 0x200, 32, 0, 4, 0, 0);             tag("oct_rd_0000"); bytes_out(4);
  xfer(0x4040, 16, 2, 32, 0, 2, 0, 0);                 tag("oct_mr2");     bytes_out(2);
#elif SCEN == 2
  xfer(0x66, 8, 0, 0, 0, 0, 0, 0); xfer(0x99, 8, 0, 0, 0, 0, 0, 0);   /* the reset, so notices about init do not mix in */
  xfer(0x0038, 16, 0x100, 24, 0, 0, 4, 0x11223344u);
  xfer(0x000b, 16, 0x100, 32, 8, 4, 0, 0);  tag("rd_0b_dummy8_right");  bytes_out(4);
  xfer(0x000b, 16, 0x100, 32, 0, 4, 0, 0);  tag("rd_0b_dummy0_wrong");  bytes_out(4);
  tag("user_bit29_after_dummy0"); word_out((R(0x18) >> 29) & 1);   /* control: no dummy phase enabled */
  xfer(0x000b, 16, 0x100, 32, 31, 4, 0, 0); tag("rd_0b_dummy31_wrong"); bytes_out(4);
  tag("user_bit29_after_dummy31"); word_out((R(0x18) >> 29) & 1);  /* control: dummy phase enabled */
  xfer(0x00eb, 16, 0x100, 32, 6, 4, 0, 0);  tag("rd_eb_dummy6_right");  bytes_out(4);
  xfer(0x00eb, 16, 0x100, 32, 0, 4, 0, 0);  tag("rd_eb_dummy0_wrong");  bytes_out(4);
  xfer(0x00eb, 16, 0x100, 32, 20, 4, 0, 0); tag("rd_eb_dummy20_wrong"); bytes_out(4);
  xfer(0x0003, 16, 0x100, 24, 8, 4, 0, 0);  tag("rd_03_dummy8_wrong");  bytes_out(4);
  tag("user1_after_last"); word_out(R(0x1c) & 0x3f);                  /* control: the dummy length really sits in the register file */
#elif SCEN == 3
  xfer(0x66, 8, 0, 0, 0, 0, 0, 0); xfer(0x99, 8, 0, 0, 0, 0, 0, 0);
  MMU_TABLE = 0x8000u;
  *(volatile unsigned int *)0x3C000200u = 0xa1b2c3d4u;           /* a store through the cache window, never written back */
  tag("spi1_rd_03_after_window_store"); xfer(0x0003, 16, 0x200, 24, 0, 4, 0, 0); bytes_out(4);
  tag("window_rd"); word_out(*(volatile unsigned int *)0x3C000200u);
#elif SCEN == 4
  MMU_TABLE = 0x8000u;
  *(volatile unsigned int *)0x3C000400u = 0xcafe0001u;
  tag("window_rd_no_spi1"); word_out(*(volatile unsigned int *)0x3C000400u);
#elif SCEN == 5
  xfer(0xf5, 8, 0, 0, 0, 0, 0, 0);
  xfer(0x02, 8, 0, 24, 0, 0, 4, 0x5a6b7c8du);            tag("check_wr_02"); put('\n');
  xfer(0x03, 8, 0, 24, 0, 4, 0, 0);                      tag("check_rd_03"); bytes_out(4);
  xfer(0x66, 8, 0, 0, 0, 0, 0, 0); xfer(0x99, 8, 0, 0, 0, 0, 0, 0); xfer(0x35, 8, 0, 0, 0, 0, 0, 0);
  xfer(0x38, 8, 0x100, 24, 0, 0, 4, 0x11223344u);        tag("after_init_wr_38"); put('\n');
  xfer(0xeb, 8, 0x100, 32, 6, 4, 0, 0);                  tag("after_init_rd_eb"); bytes_out(4);
#elif SCEN == 6
  xfer(0xc0c0, 16, 0, 32, 0, 0, 2, 0x0028u);             tag("mr0_write"); put('\n');
  xfer(0x8080, 16, 0, 32, 0, 0, 4, 0x5a6b7c8du);         tag("check_wr_8080"); put('\n');
  xfer(0x0000, 16, 0, 32, 0, 4, 0, 0);                   tag("check_rd_0000"); bytes_out(4);
  xfer(0x4040, 16, 2, 32, 0, 2, 0, 0);                   tag("mr2_read"); bytes_out(2);
#endif
  tag("done"); put('\n');
  for (;;) { }
}
