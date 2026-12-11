# Validation card: SPI bus, Arduino master mode on an Uno into a 74HC595

This is a bus card, not a part card: it lives in boards/ because the catalog audit pairs every card in docs/validation with a catalog component kind, and the bus is not a component.

## Part

- This card covers the bus, not one catalog part. The proof part is the catalog kind `ic-74hc595` (74HC595 8-bit
  serial-in parallel-out shift register), which already had a bit-banged model in `src/simulation/simulationEngine.ts`.
- Board: `arduino-uno`. Its catalog pins are already typed: D13 `spi_sck`, D12 `spi_miso`, D11 `spi_mosi`,
  D10 `spi_cs` (`src/catalog/mcuCatalog.ts:271-274`).
- The 74HC595's pins the bus uses: SER (serial data in), SRCLK (shift clock), RCLK (latch clock), SRCLR (active low,
  held high), OE (active low, held low), QH' (serial out, typed `spi_miso` in the catalog).

## Accuracy label

`generic-model`

## Sources

- Microchip 74HC595 datasheet function table for the shift and storage registers, as already recorded for the
  bit-banged model in this repository: the register shifts on the rising edge of SRCLK and loads the storage register on
  the rising edge of RCLK, SRCLR is asynchronous and active low.
- ATmega328P datasheet register summary for the AVR side: SPCR 0x4c, SPSR 0x4d, SPDR 0x4e in data space, SPE (bit 6)
  and MSTR (bit 4) in SPCR, SPIF (bit 7) in SPSR. The same map is already in `src/simulation/monitor.ts` for register
  display.
- Arduino `SPI.h` API surface for the calls accepted: begin, end, beginTransaction, endTransaction, setBitOrder,
  setDataMode, setClockDivider, usingInterrupt, transfer.
- Not opened for this card: the AVR library's own source. The SPIF clear on reading SPDR is written from the datasheet
  register description, and it is what the library's polling loop requires, not a line read from the library.

## Model

A byte-granularity bus, in three pieces:

- `src/simulation/cPythonRuntime.ts`: `callbacks.onSpiByte`, and `invokeSpi` for the Arduino `SPI` object.
  begin/end/beginTransaction/endTransaction/setBitOrder/setDataMode/setClockDivider/usingInterrupt/notUsingInterrupt
  change nothing a case can see, because a transfer is atomic. `transfer(v)` clocks one byte. The buffer form
  `transfer(buf, len)` and anything else report that they are not supported.
- `src/simulation/simulationEngine.ts`: `spiTransferByte` puts the byte on the nets the board's own `spi_mosi` and
  `spi_sck` pads are wired to, shifts it MSB first into every 74HC595 whose SER and SRCLK sit on those nets, and reads
  one bit per clock off the part whose QH' sits on the board's `spi_miso` net, before that part shifts. The transfer is
  reported on the `SPI` bus with the byte each way.
- `src/simulation/mcuEmulators.ts`: `Avr8HexRunner` hooks SPDR so compiled firmware takes the same route. A write to
  SPDR with SPE and MSTR set clocks the byte out through the same callback, stores the received byte in SPDR and sets
  SPIF; a read of SPDR clears SPIF. The runner also reports every GPIO level change on the same `onPinWrite` path the
  source runtime uses, so a compiled sketch's latch edge reaches the 595; without that the byte shifted in and the
  outputs never followed.

## Test cases

- `src/__tests__/arduinoSpi.test.ts` (4 tests), Arduino source mode on an Uno with one 74HC595 (D13 to SRCLK, D11 to
  SER, D10 to RCLK, QH' to D12): a transferred byte reaches the shift register and, on the latch edge, the storage
  register; `transfer` returns the byte the part shifted out (shift 0x3C, then `transfer(0x81)` returns 0x3C); a second
  595 on the same SCK and MOSI but with its latch clock on another pin latches nothing; the transfer is reported on the
  SPI bus.
- Compiled `.hex` firmware, same rig, hand-assembled: SPCR = 0x51, a byte written to SPDR, SPIF polled, then
  `sbi DDRB,2` and `sbi PORTB,2` to latch. The part ends up holding 0xA5 and the transfer is reported once, not twice.
- The buffer form `transfer(buf, 3)`: the notice fires, no SPI event is reported, and the part's register stays at its
  reset value.
- One clock edge is one shift: a compiled program sets SER high, gives one rising edge on SRCLK, then touches another
  pin on the same port, and the register holds 0x01 rather than 0xFF.
- Mutants, measured: the clock dropped (the shift loop does nothing) reddens 4 of 7, the three source-mode cases that
  assert a shifted byte and the compiled `.hex` case; MISO replaced by a constant reddens the read case only; a bus
  that latches every part it shifted reddens the other-latch case only; masking a non-numeric argument to a byte
  reddens the buffer case only; restoring the duplicate report in the AVR runner reddens the hex case only; dropping
  the AVR runner's onPinWrite routing reddens the hex case only; dropping the edge gate that reports a level only
  when it changes reddens the one-edge case only.

## Known limits

- No clock edges: CPOL, CPHA, bit order and the clock divider change nothing, and setup/hold times do not exist.
- Master mode only. A board cannot be the slave on a bus another part drives.
- One byte at a time. `transfer(buf, len)` and DMA or interrupt-driven transfers are not modelled.
- MicroPython `machine.SPI` and `machine.SoftSPI` construct but do not clock a bus yet.
- The SD card keeps its own SPI path (`src/simulation/sdHost.ts`); this bus does not model contention with it.
- Windows, macOS and a real Electron build are unverified, and nothing here was run on real hardware.

## Status

draft, reviewer: pending, date: 2026-12-11
