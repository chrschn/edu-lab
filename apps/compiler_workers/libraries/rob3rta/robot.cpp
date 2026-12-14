// The ROB3RTA's eyes, belly LEDs, touch pads, sensors and IR messages, for the generated programs.
// Part of EDU Lab, Apache License 2.0.
#include "robot.h"

#include <avr/eeprom.h>
#include <avr/io.h>

#include "analog.h"
#include "clock.h"
#include "ircom.h"
#include "leds.h"

// The temperature sensor's voltage at 25 °C and its change per °C, in mV, measured on a ROB3RTA.
#define TEMPERATURE_MV_AT_25 312.0
#define TEMPERATURE_MV_PER_DEGREE 1.0
// How long a temperature reading stays current, in ms.
#define TEMPERATURE_MAX_AGE 1000
// The internal reference that the ADC measures the temperature against and Vcc with, in mV.
#define BANDGAP_MV 1100.0

// The colours of EYE_1 to LED_4.
static uint32_t colours[4];

Robot::Robot() {}

void Robot::setLed(uint8_t led, uint32_t colour) {
    if (led < EYE_1 || led > LED_4) return;
    colours[led - EYE_1] = colour;
    if (led == EYE_1 || led == EYE_2) {
        leds_set_eye(led - EYE_1, colour >> 16, colour >> 8, colour);
    } else {
        leds_set_belly(led - LED_3, colour != OFF);
    }
}

uint32_t Robot::getLed(uint8_t led) {
    return led >= EYE_1 && led <= LED_4 ? colours[led - EYE_1] : OFF;
}

bool Robot::getTouch(uint8_t pad) {
    // The ADC channel of each pad, from EAR_1 on.
    static const uint8_t channels[] = {ANALOG_R0, ANALOG_L0, ANALOG_L1,
                                       ANALOG_L3, ANALOG_R3, ANALOG_R1};
    if (pad < EAR_1 || pad > WHEEL_D) return false;
    // The sampling keeps each pad's debounced state in bit 7.
    return analog_getValueExt(channels[pad - EAR_1], ANALOG_PASSIVE) & 0x80;
}

int Robot::getIRSensor() {
    return analog_getValueExt(ANALOG_IR, ANALOG_DIFFERENTIAL);
}

int Robot::getIRLight() {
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

double Robot::getTemperature() {
    static uint16_t reading;
    static uint32_t readAt;
    static bool known;
    if (!known || clock_millis() - readAt >= TEMPERATURE_MAX_AGE) {
        reading = readTemperatureSensor();
        readAt = clock_millis();
        known = true;
    }
    double millivolts = reading * (BANDGAP_MV / 1024.0);
    return 25.0 + (millivolts - TEMPERATURE_MV_AT_25) / TEMPERATURE_MV_PER_DEGREE;
}

int Robot::getID() {
    // A closed pad pulls its pin low; ID_0 to ID_4 are PD2, PD4, PB3, PB4 and PB5.
    uint8_t d = ~PIND;
    uint8_t b = ~PINB;
    return ((d >> PD2) & 1) | (((d >> PD4) & 1) << 1) | (((b >> PB3) & 7) << 2);
}

int Robot::getMillivolt() {
    // The internal reference measured against Vcc.
    uint16_t reading = analog_getValueExt(ANALOG_VOLT, ANALOG_PASSIVE);
    return reading ? (int)(BANDGAP_MV * 1024 / reading) : 0;
}

void Robot::transmitIRCode(int code) {
    ircom_transmit(code);
}

int Robot::receiveIRCode(unsigned int timeout) {
    return ircom_receive(timeout);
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
