/* The reset entry: set the stack, zero .bss, call main. Windowed ABI, so call8 (main never returns). */
    .section .text.start, "ax"
    .align  4
    .global _start
    .type   _start, @function
_start:
    movi    a1, _stack_top
    movi    a2, _bss_start
    movi    a3, _bss_end
    movi    a4, 0
1:
    bgeu    a2, a3, 2f
    s32i    a4, a2, 0
    addi    a2, a2, 4
    j       1b
2:
    call8   main
3:
    j       3b
    .size   _start, . - _start
