// The eyes, multiplexed over shared PWM colour lines, and the belly LEDs.
// Part of EDU Lab, Apache License 2.0.
#include "leds.h"

#include <avr/interrupt.h>
#include <avr/io.h>

#include "clock.h"

// Eye selects (active high) and belly LEDs (active high) on port B.
#define EYE_RIGHT _BV(PB1)
#define EYE_LEFT _BV(PB2)
#define BELLY_RIGHT _BV(PB7)
#define BELLY_LEFT _BV(PB6)
// The colour lines (active low): red OC0A, green OC0B, blue OC2B.
#define COLOUR_LINES (_BV(PD6) | _BV(PD5) | _BV(PD3))

// Compare values per eye (red, green, blue); 255 keeps a line off.
static volatile uint8_t compare[2][3] = {{255, 255, 255}, {255, 255, 255}};
// Whether each eye is lit; an unlit eye isn't selected, which keeps its line quiet next to the
// ear pads.
static volatile uint8_t lit[2];
// The eye whose compare values the timers latched at the last overflow.
static uint8_t latched;

void leds_init(void) {
    PORTD |= COLOUR_LINES;
    DDRD |= COLOUR_LINES;
    PORTB &= ~(EYE_RIGHT | EYE_LEFT | BELLY_RIGHT | BELLY_LEFT);
    DDRB |= EYE_RIGHT | EYE_LEFT | BELLY_RIGHT | BELLY_LEFT;

    // Both timers in fast PWM at 8 MHz / 8 / 256, started together so their periods line up. Each
    // line is set (off) at the start of a period and cleared (on) at its compare match.
    GTCCR = _BV(TSM) | _BV(PSRASY) | _BV(PSRSYNC);
    TCCR0A = _BV(COM0A1) | _BV(COM0B1) | _BV(WGM01) | _BV(WGM00);
    TCCR0B = _BV(CS01);
    TCCR2A = _BV(COM2B1) | _BV(WGM21) | _BV(WGM20);
    TCCR2B = _BV(CS21);
    OCR0A = OCR0B = OCR2B = 255;
    TCNT0 = TCNT2 = 0;
    TIMSK0 = _BV(TOIE0);
    GTCCR = 0;
}

// The compare value for a channel; capped at half a period, so every line stays off for the
// first half, while the overflow interrupt switches to the other eye.
static uint8_t channel_compare(uint8_t value) {
    return 255 - (value >> 1);
}

void leds_set_eye(uint8_t eye, uint8_t r, uint8_t g, uint8_t b) {
    uint8_t sreg = SREG;
    cli();
    compare[eye & 1][0] = channel_compare(r);
    compare[eye & 1][1] = channel_compare(g);
    compare[eye & 1][2] = channel_compare(b);
    lit[eye & 1] = (r | g | b) > 1;
    SREG = sreg;
}

void leds_set_belly(uint8_t led, uint8_t on) {
    uint8_t bit = led ? BELLY_LEFT : BELLY_RIGHT;
    uint8_t sreg = SREG;
    cli();
    if (on) {
        PORTB |= bit;
    } else {
        PORTB &= ~bit;
    }
    SREG = sreg;
}

ISR(TIMER0_OVF_vect) {
    // A new period started with the latched eye's values, and the lines are still off: select
    // that eye, then queue the other eye's values for the next period.
    uint8_t select = !lit[latched] ? 0 : (latched ? EYE_LEFT : EYE_RIGHT);
    PORTB = (PORTB & ~(EYE_RIGHT | EYE_LEFT)) | select;
    latched ^= 1;
    OCR0A = compare[latched][0];
    OCR0B = compare[latched][1];
    OCR2B = compare[latched][2];
    clock_tick();
}
