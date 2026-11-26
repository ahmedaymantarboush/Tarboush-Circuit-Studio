# MCU machine-level emulation plan (beyond AVR / RP2040)

## Catalog survey (56 boards)
- STM32: F103C8 (Blue Pill), F401CC, F411CE, F407VG, F446RE, L476RG.
- Other ARM: RP2040 (rp2040js, MIT, Cortex-M0+ only), RP2350, SAMD21, SAM3X8E, nRF52840/52833, i.MX RT1062, TM4C123, BCM2711.
- The old GenericArmRiscvHexRunner is a toy: about 6 Thumb instructions and hard-coded GPIO guesses.

## Choice
Own ARMv7-M (Cortex-M3) core in TypeScript, starting with the Blue Pill (the most common STM32 board in the catalog).
- No GPL/AGPL code is used. rp2040js is MIT but only covers M0+.
- Accuracy label: **experimental, generic-model**. This is not a cycle-accurate vendor model (1 cycle per instruction).

## First slice (this branch)
- Core (src/simulation/stm32/armv7m.ts): a broad Thumb-16 subset plus Thumb-2 BL, B.W, B<c>.W, MOVW/MOVT, LDR/STR(B/H).W imm12 and modified-immediate data processing.
- Unknown opcodes, IT blocks, exception return and ARM-state branches halt loudly with a message. Nothing is skipped silently.
- Machine (stm32f1.ts): flash plus boot alias, SRAM, RCC enable/ready bits, GPIO A-E (clock gated), USART1 TX, SysTick polled via COUNTFLAG. Unmapped access gives a bus fault halt. Other peripheral space is a plain register store with no behaviour.
- Runner (runner.ts): hex/bin firmware on `stm32f103-bluepill`. SYSCLK comes from RCC (HSI 8 MHz, or PLL). At most 400k cycles per step, and the monitor shows "slower than real time" when behind.

## Not modelled
Unmodelled peripheral registers are a plain store capped at 1024 distinct addresses (then a loud bus fault). Interrupts and NVIC, SysTick IRQ, timers/PWM, USART RX, ADC, I2C, SPI, DMA, flash wait states, FPU, most of Thumb-2, low-power modes.

## Verification status
- Tests use hand-assembled Thumb machine code (src/__tests__/stm32F1.test.ts).
- No arm-none-eabi toolchain was available, so **real compiled firmware has not been run**.
- No speed benchmark has been measured.
- Windows and macOS are UNVERIFIED.

## Next steps
1. NVIC, SysTick IRQ and exception entry/return.
2. Timers, USART RX, ADC, then I2C/SPI.
3. Thumb-2 expansion and the M4F FPU for F401/F411/F407/F446.
4. More STM32 boards, then L476.
5. ELF loading and validation against real firmware once a toolchain is available.
6. Benchmark.
