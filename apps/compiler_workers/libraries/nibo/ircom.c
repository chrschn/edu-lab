// IR messages between robots: one code from 0 to 255 per message.
// Part of EDU Lab, Apache License 2.0.
//
// On air, in ticks of 250 µs: a bit is 8 ticks dark and then 8 ticks lit for 1 or dark for 0. A
// nibble is a 1, its 4 bits from the highest, and a 0. A message is the nibbles 0xF, the code's
// high and low nibble, and the inverted XOR of both. This is the vendor firmware's format, so
// BOB3s and ROB3RTAs with either firmware understand each other.
#include "ircom.h"

#include <avr/io.h>

#include "analog.h"
#include "iodefs.h"

#define BIT_TICKS 16
#define MESSAGE_BITS 24
// The change of the IR reading within half a bit that counts as the light going on or off.
#define EDGE_DELTA 20
// How far a bit's light may come before or after the time expected, in ticks: senders' clocks
// differ by a few percent, so each lit bit resynchronizes the receiver.
#define EARLY_TICKS 6
#define LATE_TICKS 3

static void start_ticks(void) {
    TCCR1A = 0;
    TCNT1 = 0;
    OCR1A = 250 - 1;
    TIFR1 = _BV(OCF1A);
    TCCR1B = _BV(WGM12) | _BV(CS11);  // CTC at 8 MHz / 8: a tick every 250 µs
}

static void stop_ticks(void) {
    TCCR1B = 0;
}

static void wait_tick(void) {
    while (!(TIFR1 & _BV(OCF1A))) {
    }
    TIFR1 = _BV(OCF1A);
}

static void send_bit(uint8_t lit) {
    for (uint8_t i = 0; i < BIT_TICKS / 2; i++) wait_tick();
    if (lit) set_output_bit(IO_EN_IR);
    for (uint8_t i = 0; i < BIT_TICKS / 2; i++) wait_tick();
    clear_output_bit(IO_EN_IR);
}

static void send_nibble(uint8_t nibble) {
    send_bit(1);
    for (uint8_t mask = 0x08; mask; mask >>= 1) send_bit(nibble & mask);
    send_bit(0);
}

void ircom_transmit(uint8_t code) {
    // The ADC interrupt also drives the IR LED, for the reflection measurement.
    uint8_t sampling = analog_enable(0);
    clear_output_bit(IO_EN_IR);
    activate_output_bit(IO_EN_IR);
    start_ticks();
    uint8_t high = code >> 4;
    uint8_t low = code & 0x0f;
    send_nibble(0x0f);
    send_nibble(high);
    send_nibble(low);
    send_nibble(~(high ^ low) & 0x0f);
    stop_ticks();
    analog_enable(sampling);
}

static uint16_t read_ir(void) {
    ADMUX = _BV(REFS1) | _BV(REFS0) | IOG_ANALOG_BIT_SENS_IR;
    ADCSRA |= _BV(ADSC);
    while (ADCSRA & _BV(ADSC)) {
    }
    return ADC;
}

// The code of the 24 bits of a message; -1 if they aren't one.
static int16_t decode(uint32_t bits) {
    uint8_t nibbles[4];
    for (int8_t i = 3; i >= 0; i--) {
        uint8_t frame = bits & 0x3f;
        bits >>= 6;
        if ((frame & 0x21) != 0x20) return -1;  // not framed by a 1 and a 0
        nibbles[i] = (frame >> 1) & 0x0f;
    }
    if (nibbles[0] != 0x0f || (nibbles[1] ^ nibbles[2] ^ nibbles[3]) != 0x0f) return -1;
    return (nibbles[1] << 4) | nibbles[2];
}

int16_t ircom_receive(uint16_t timeout) {
    uint8_t sampling = analog_enable(0);
    clear_output_bit(IO_EN_IR);
    ADCSRA = _BV(ADEN) | _BV(ADPS2) | _BV(ADPS0);
    read_ir();  // the first reading after switching the reference is off
    start_ticks();

    uint16_t history[BIT_TICKS / 2];
    uint16_t first = read_ir();
    for (uint8_t i = 0; i < BIT_TICKS / 2; i++) history[i] = first;
    uint8_t pos = 0;
    uint8_t lit = 0;
    // While a message comes in: the bits so far, how many, and the tick the current bit's light
    // is expected at.
    uint8_t receiving = 0;
    uint32_t bits = 0;
    uint8_t count = 0;
    uint16_t light_at = 0;
    int16_t result = -1;

    uint32_t ticks = (uint32_t)timeout * 4;
    for (uint16_t tick = 0; ticks; ticks--, tick++) {
        wait_tick();
        uint16_t value = read_ir();
        int16_t change = (int16_t)value - (int16_t)history[pos];
        history[pos] = value;
        pos = (pos + 1) % (BIT_TICKS / 2);
        uint8_t was_lit = lit;
        if (change > EDGE_DELTA) {
            lit = 1;
        } else if (change < -EDGE_DELTA) {
            lit = 0;
        }
        uint8_t rose = lit && !was_lit;

        if (!receiving) {
            if (!rose) continue;
            receiving = 1;
            bits = 0;
            count = 0;
            light_at = tick;
        } else if (rose) {
            int16_t offset = (int16_t)(tick - light_at);
            if (offset >= -EARLY_TICKS && offset <= LATE_TICKS) light_at = tick;
        }
        // Each bit is read in the middle of its lit half.
        if ((uint16_t)(tick - light_at) != BIT_TICKS / 4) continue;
        bits = (bits << 1) | lit;
        count++;
        light_at += BIT_TICKS;
        uint8_t place = (count - 1) % 6;
        if ((place == 0 && !lit) || (place == 5 && lit)) {
            receiving = 0;
        } else if (count == MESSAGE_BITS) {
            result = decode(bits);
            if (result >= 0) break;
            receiving = 0;
        }
    }
    stop_ticks();
    analog_enable(sampling);
    return result;
}
