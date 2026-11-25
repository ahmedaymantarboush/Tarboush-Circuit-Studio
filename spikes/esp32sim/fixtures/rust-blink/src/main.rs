//! Bare-metal GPIO blink for the ESP32-C3 emulator test. No IDF, no HAL: raw GPIO registers
//! (base 0x6000_4000: OUT_W1TS 0x08, OUT_W1TC 0x0C, ENABLE_W1TS 0x24; IDF gpio_reg.h).
#![no_std]
#![no_main]
use core::ptr::write_volatile;

core::arch::global_asm!(".section .text.init", ".global _start", "_start:", "lui sp, 0x3fcdf", "j main");

const GPIO: usize = 0x6000_4000;
const PIN: u32 = 2;

#[no_mangle]
pub extern "C" fn main() -> ! {
    unsafe {
        write_volatile((GPIO + 0x24) as *mut u32, 1 << PIN);
        loop {
            write_volatile((GPIO + 0x08) as *mut u32, 1 << PIN);
            delay(300);
            write_volatile((GPIO + 0x0C) as *mut u32, 1 << PIN);
            delay(300);
        }
    }
}

#[inline(never)]
fn delay(n: u32) {
    let mut i = n;
    while i != 0 {
        i = core::hint::black_box(i) - 1;
    }
}

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! { loop {} }
