// The eyes, multiplexed over shared PWM colour lines, and the belly LEDs.
// Part of EDU Lab, Apache License 2.0.
#ifndef EDU_ROB3RTA_LEDS_H
#define EDU_ROB3RTA_LEDS_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

// Starts Timer0 and Timer2, which drive the eyes and the clock.
void leds_init(void);
// Sets eye 0 (right) or 1 (left) to the colour, 0 to 255 per channel.
void leds_set_eye(uint8_t eye, uint8_t r, uint8_t g, uint8_t b);
// Turns belly LED 0 (right) or 1 (left) on or off.
void leds_set_belly(uint8_t led, uint8_t on);

#ifdef __cplusplus
}
#endif

#endif
