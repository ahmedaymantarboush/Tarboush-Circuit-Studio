/* ESP32-S3: code and read-only data in IRAM, data, bss and the stack in DRAM, so no flash mapping is needed. */
ENTRY(_start)
MEMORY {
  iram (rwx) : ORIGIN = 0x40370000, LENGTH = 0x40000
  dram (rw)  : ORIGIN = 0x3FC88000, LENGTH = 0x40000
}
SECTIONS {
  .text : { *(.literal .literal.*) *(.text.start) *(.text .text.*) *(.rodata .rodata.*) } > iram
  .data : { *(.data*) } > dram
  .bss  : { _bss_start = .; *(.bss*) *(COMMON) . = ALIGN(4); _bss_end = .; } > dram
  . = ORIGIN(dram) + LENGTH(dram);
  _stack_top = .;
}
