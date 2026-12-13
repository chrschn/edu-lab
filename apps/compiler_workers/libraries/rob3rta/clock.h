// The milliseconds since the start, counted by the LED timer's overflows.
// Part of EDU Lab, Apache License 2.0.
#ifndef EDU_ROB3RTA_CLOCK_H
#define EDU_ROB3RTA_CLOCK_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

uint32_t clock_millis(void);
void clock_delay(uint32_t ms);
// Advances the clock by one timer overflow, 256 µs; called from the overflow interrupt.
void clock_tick(void);

#ifdef __cplusplus
}
#endif

#endif
