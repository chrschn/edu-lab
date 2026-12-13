// The milliseconds since the start, counted by the LED timer's overflows.
// Part of EDU Lab, Apache License 2.0.
#include "clock.h"

#include <avr/interrupt.h>
#include <avr/io.h>

static volatile uint32_t millis_count;
static uint16_t micros_rest;

uint32_t clock_millis(void) {
    uint8_t sreg = SREG;
    cli();
    uint32_t ms = millis_count;
    SREG = sreg;
    return ms;
}

void clock_delay(uint32_t ms) {
    uint32_t start = clock_millis();
    while (clock_millis() - start < ms) {
    }
}

void clock_tick(void) {
    micros_rest += 256;
    if (micros_rest >= 1000) {
        micros_rest -= 1000;
        millis_count++;
    }
}
