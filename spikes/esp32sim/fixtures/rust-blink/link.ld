/* ESP32-C3 IRAM, loaded by the app_direct path at the entry used by pins/rv32.mjs espImage. */
ENTRY(_start)
SECTIONS {
  . = 0x40380000;
  .text : { KEEP(*(.text.init)) *(.text .text.*) }
  .rodata : { *(.rodata .rodata.*) *(.srodata .srodata.*) }
  /DISCARD/ : { *(.eh_frame*) *(.comment) *(.riscv.attributes) }
}
