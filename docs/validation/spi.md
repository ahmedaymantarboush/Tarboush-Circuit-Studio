# SPI, Arduino master mode (slice notes)

What this slice adds: a board can be an SPI master and its bytes reach the parts on the wires. The proof part is the
74HC595, which the catalog already carries and which already had a bit-banged model.

## The path a byte takes

1. Arduino `SPI.begin()` and the settings calls (`setBitOrder`, `setDataMode`, `setClockDivider`, `beginTransaction`,
   `endTransaction`, `usingInterrupt`) do nothing a case can see: the transfer is atomic here, so there is no clock to
   shape. They are accepted rather than reported unsupported.
2. `SPI.transfer(v)` calls `callbacks.onSpiByte(v)` (`src/simulation/cPythonRuntime.ts`, `invokeSpi`).
3. The engine's `spiTransferByte` (`src/simulation/simulationEngine.ts`) puts the byte on the nets the board's own
   `spi_mosi` and `spi_sck` pads are wired to, shifts it into every 74HC595 whose SER and SRCLK sit on those nets, and
   reads the byte back off the part whose QH' sits on the board's `spi_miso` net, one bit per clock.
4. Compiled AVR firmware takes the same route from the chip's own registers: `Avr8HexRunner` hooks SPDR (data space
   0x4e) and, when SPCR has SPE and MSTR set, clocks the byte out through the same callback, puts the received byte in
   SPDR and sets SPIF in SPSR (0x4d). A read of SPDR clears SPIF, which is the sequence the AVR library uses.

So a MicroPython or Arduino-source program and a compiled `.hex` share one bus model.

## What the cases prove, and what they do not

`src/__tests__/arduinoSpi.test.ts`, four cases, Arduino source mode on an Uno with a 74HC595:

- a transferred byte reaches the shift register and, on the latch edge, the storage register;
- the byte `transfer` returns is the one the part shifted out (shift `0x3C`, then `transfer(0x81)` returns `0x3C`);
- a second 595 on the same SCK and MOSI but with its latch clock on another pin shifts the same bits and latches
  nothing;
- the transfer is reported on the SPI bus with the byte each way.

Mutants, each measured:

| mutant | what it does | result |
| --- | --- | --- |
| clock dropped | the shift loop does nothing | 3 of 4 red: every case that asserts a shifted byte |
| MISO constant | `transfer` returns 0 | 1 red: the read-back case |
| latch ignored | the bus latches every part it shifted | 1 red: the other-latch case |

Not covered, and in the ledger as their own rows: MicroPython `machine.SPI`/`SoftSPI`, slave mode, the buffer form
`transfer(buf, len)` and any DMA or interrupt transfer, and CPOL/CPHA timing.

The read-back case is the reason a case here cannot pass with the part removed: the value comes out of the part's
shift register, so removing the part makes the read return 0.

## What is not proven

Nothing here was run on real hardware, and Windows, macOS and a real Electron build stay UNVERIFIED. The model is a
bus at byte granularity: it does not reproduce clock edges, setup times or a part that answers late.
