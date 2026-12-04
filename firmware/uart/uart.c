/*
 * Bare-metal ESP32-S3 UART1 probe: no SDK. The firmware routes UART1 TX to GPIO17 and RX to GPIO18 through the GPIO matrix,
 * sets 9600 baud, sends "$PING\r\n", then waits (bounded) for an answer on its RX FIFO and prints what it read on the
 * console UART0 as "RX:<bytes>" or "TIMEOUT". It is real compiled firmware doing real register accesses; it is NOT an IDF
 * or Arduino build.
 */
#define U0 0x60000000u
#define U1 0x60010000u
#define GPIO 0x60004000u
#define MUX 0x60009000u
#define CLKCONF (U1 + 0x78u)
#define TXPIN 17u
#define RXPIN 18u
#define SIG 15u

static inline void w32(unsigned a, unsigned v) { *(volatile unsigned *)a = v; }
static inline unsigned r32(unsigned a) { return *(volatile unsigned *)a; }
static void put0(char c) { w32(U0, (unsigned char)c); }

__attribute__((noreturn)) void main(void) {
  w32(CLKCONF, (3u << 20) | (1u << 12));
  w32(U1 + 0x14u, 2083u | (5u << 20));              /* 9600 baud: XTAL / 2 / (2083 + 5/16) */
  w32(GPIO + 0x24u, 1u << TXPIN);                   /* TX pad is an output */
  w32(MUX + 4u + TXPIN * 4u, 1u << 12);
  w32(MUX + 4u + RXPIN * 4u, 1u << 9);              /* RX pad input enable */
  w32(GPIO + 0x554u + TXPIN * 4u, SIG);             /* matrix: UART1 TXD -> pad */
  w32(GPIO + 0x154u + SIG * 4u, 0x80u | RXPIN);     /* matrix: pad -> UART1 RXD */
  w32(U1 + 0x24u, 1u);
  w32(U1 + 0xcu, 1u);
  const char *q = "$PING\r\n";
  for (; *q; q++) w32(U1, (unsigned char)*q);
  char buf[32];
  unsigned n = 0, idle = 0;
  for (unsigned spin = 0; spin < 4000000u && idle < 200000u; spin++) {
    unsigned cnt = r32(U1 + 0x1cu) & 0xffu;
    if (cnt && n < sizeof buf) { buf[n++] = (char)r32(U1); idle = 0; }
    else if (n) idle++;
  }
  if (n) { put0('R'); put0('X'); put0(':'); for (unsigned i = 0; i < n; i++) put0(buf[i]); put0('\n'); }
  else { const char *t = "TIMEOUT\n"; for (; *t; t++) put0(*t); }
  for (;;) { }
}
