// A classic ESP32 probe for the fault surface. GPIO2 high proves main ran; GPIO4 high proves the store under test
// RETURNED. Both low after a fault means the chip reset, which is the failure this probe exists to catch.
#define GPIO_ENABLE_W1TS (*(volatile unsigned int *)0x3ff44024)
#define GPIO_OUT_W1TS (*(volatile unsigned int *)0x3ff44008)
#define LEGAL (*(volatile unsigned int *)0x3ffb0000)
void main(void) {
  GPIO_ENABLE_W1TS = 1u << 2;
  GPIO_OUT_W1TS = 1u << 2;
  LEGAL = 0x5a5a5a5a;
#ifdef PROBE_FAULT
  *(volatile unsigned int *)PROBE_FAULT = 0x1u;
#endif
  GPIO_ENABLE_W1TS = 1u << 4;
  GPIO_OUT_W1TS = 1u << 4; // reached only if the store above returned
  for (;;) { }
}
