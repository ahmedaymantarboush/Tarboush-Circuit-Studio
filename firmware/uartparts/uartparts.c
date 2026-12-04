/*
 * Bare-metal ESP32-S3 UART1 probe for the UART part models: no SDK (not IDF, not Arduino). Compile-time inputs:
 *   TX_BYTES  comma list of bytes to send first (empty list: send nothing, only listen, for a part that talks unprompted)
 *   WAIT_SPINS  bound on the wait for the first answer byte
 *   IDLE_SPINS  how long the line must stay silent after a byte before the firmware stops reading and prints (default 300000)
 * UART1 TX -> GPIO17, GPIO18 -> UART1 RX through the GPIO matrix, 9600 baud. After the first answer byte it reads until the line has
 * been idle, then prints "RX:<hex of every byte read>\n" on the console UART0; with no byte it prints "TIMEOUT\n".
 * Hex, not raw text, so a part's CR/LF framing is unambiguous.
 */
#define U0 0x60000000u
#define U1 0x60010000u
#define GPIO 0x60004000u
#define MUX 0x60009000u
#define CLKCONF (U1 + 0x78u)
#define TXPIN 17u
#define RXPIN 18u
#define SIG 15u
#ifndef TX_BYTES
#define TX_BYTES
#endif
#ifndef IDLE_SPINS
#define IDLE_SPINS 300000u
#endif
#ifndef WAIT_SPINS
#define WAIT_SPINS 20000000u
#endif

static inline void w32(unsigned a, unsigned v) { *(volatile unsigned *)a = v; }
static inline unsigned r32(unsigned a) { return *(volatile unsigned *)a; }
static void put0(char c) { w32(U0, (unsigned char)c); }

static const unsigned char tx[] = { TX_BYTES 0 }; /* trailing 0 is not sent: length below drops it */

__attribute__((noreturn)) void main(void) {
  w32(CLKCONF, (3u << 20) | (1u << 12));
  w32(U1 + 0x14u, 2083u | (5u << 20));              /* 9600 baud: XTAL / 2 / (2083 + 5/16) */
  w32(GPIO + 0x24u, 1u << TXPIN);
  w32(MUX + 4u + TXPIN * 4u, 1u << 12);
  w32(MUX + 4u + RXPIN * 4u, 1u << 9);
  w32(GPIO + 0x554u + TXPIN * 4u, SIG);
  w32(GPIO + 0x154u + SIG * 4u, 0x80u | RXPIN);
  w32(U1 + 0x24u, 1u);
  w32(U1 + 0xcu, 1u);
  for (unsigned i = 0; i + 1 < sizeof tx; i++) w32(U1, tx[i]);
  unsigned char buf[96];
  unsigned n = 0, idle = 0;
  for (unsigned spin = 0; spin < WAIT_SPINS && idle < IDLE_SPINS; spin++) {
    unsigned cnt = r32(U1 + 0x1cu) & 0xffu;
    if (cnt && n < sizeof buf) { buf[n++] = (unsigned char)r32(U1); idle = 0; }
    else if (n) idle++;
  }
  if (n) {
    const char *hx = "0123456789abcdef";
    put0('R'); put0('X'); put0(':');
    for (unsigned i = 0; i < n; i++) { put0(hx[buf[i] >> 4]); put0(hx[buf[i] & 15]); }
    put0('\n');
  } else { const char *t = "TIMEOUT\n"; for (; *t; t++) put0(*t); }
  for (;;) { }
}
