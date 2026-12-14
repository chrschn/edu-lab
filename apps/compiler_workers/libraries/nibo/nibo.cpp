// What the robot libraries of BOB3 and ROB3RTA share.
// Part of EDU Lab, Apache License 2.0.
#include "nibo.h"

#include <avr/eeprom.h>
#include <avr/io.h>

#include "analog.h"
#include "clock.h"
#include "leds.h"

// The temperature sensor's change per °C, in mV.
#define TEMPERATURE_MV_PER_DEGREE 1.0
// How long a temperature reading stays current, in ms.
#define TEMPERATURE_MAX_AGE 1000
// The internal reference that the ADC measures the temperature against and Vcc with, in mV.
#define BANDGAP_MV 1100.0

// The colours of the eyes and the belly LEDs.
static uint32_t colours[4];

void nibo_setLed(uint8_t led, uint32_t colour) {
    if (led > 3) return;
    colours[led] = colour;
    if (led < 2) {
        leds_set_eye(led, colour >> 16, colour >> 8, colour);
    } else {
        leds_set_belly(led - 2, colour != OFF);
    }
}

uint32_t nibo_getLed(uint8_t led) {
    return led <= 3 ? colours[led] : OFF;
}

int nibo_getIRSensor() {
    return analog_getValueExt(ANALOG_IR, ANALOG_DIFFERENTIAL);
}

int nibo_getIRLight() {
    return analog_getValueExt(ANALOG_IR, ANALOG_PASSIVE);
}

// The temperature sensor's reading against the internal reference, 0 to 1023.
static uint16_t readTemperatureSensor() {
    // The background sampling switches the reference too often for it to settle, so this pauses
    // it and reads until the reference has settled.
    uint8_t sampling = analog_enable(0);
    ADMUX = _BV(REFS1) | _BV(REFS0) | 0x08;
    ADCSRA = _BV(ADEN) | _BV(ADPS2) | _BV(ADPS0);
    uint16_t previous = 0;
    uint16_t value = 0;
    for (uint8_t i = 0; i < 100; i++) {
        ADCSRA |= _BV(ADSC);
        while (ADCSRA & _BV(ADSC)) {
        }
        value = ADC;
        if (i >= 8 && value <= previous + 1 && value + 1 >= previous) break;
        previous = value;
        clock_delay(1);
    }
    analog_enable(sampling);
    return value;
}

double nibo_getTemperature(double millivoltsAt25) {
    static uint16_t reading;
    static uint32_t readAt;
    static bool known;
    if (!known || clock_millis() - readAt >= TEMPERATURE_MAX_AGE) {
        reading = readTemperatureSensor();
        readAt = clock_millis();
        known = true;
    }
    double millivolts = reading * (BANDGAP_MV / 1024.0);
    return 25.0 + (millivolts - millivoltsAt25) / TEMPERATURE_MV_PER_DEGREE;
}

int nibo_getID() {
    // A closed pad pulls its pin low; ID_0 to ID_4 are PD2, PD4, PB3, PB4 and PB5.
    uint8_t d = ~PIND;
    uint8_t b = ~PINB;
    return ((d >> PD2) & 1) | (((d >> PD4) & 1) << 1) | (((b >> PB3) & 7) << 2);
}

int nibo_getMillivolt() {
    // The internal reference measured against Vcc.
    uint16_t reading = analog_getValueExt(ANALOG_VOLT, ANALOG_PASSIVE);
    return reading ? (int)(BANDGAP_MV * 1024 / reading) : 0;
}

unsigned long millis() {
    return clock_millis();
}

void delay(unsigned long ms) {
    clock_delay(ms);
}

// The last word of the EEPROM, stored inverted so that an erased EEPROM reads as 0.
#define REMEMBERED ((uint16_t *)(E2END - 1))

void remember(int value) {
    eeprom_update_word(REMEMBERED, ~(uint16_t)value);
}

int recall() {
    return (int)(uint16_t)~eeprom_read_word(REMEMBERED);
}

int randomNumber(int from, int to) {
    if (from > to) {
        int swap = from;
        from = to;
        to = swap;
    }
    return from + (int)((unsigned long)rand() % ((unsigned long)((long)to - from) + 1));
}
