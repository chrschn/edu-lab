// Starts the robot and runs the program's setup() once and loop() repeatedly.
// Part of EDU Lab, Apache License 2.0.
#include <avr/interrupt.h>
#include <avr/io.h>

#include "analog.h"
#include "clock.h"
#include "leds.h"
#include "robot.h"

// The touch pads are sampled one by one (single touch).
extern "C" {
uint8_t _arm_mode = 1;
}

int main() {
    // Pull-ups for the code pad, ID_0 to ID_4.
    PORTD |= _BV(PD2) | _BV(PD4);
    PORTB |= _BV(PB3) | _BV(PB4) | _BV(PB5);
    leds_init();
    analog_init();
    sei();
    // Lets the sampling go round a few times, which also gathers noise for the random seed.
    clock_delay(20);
    srand(analog_getRandomSeed());
    setup();
    for (;;) loop();
}
