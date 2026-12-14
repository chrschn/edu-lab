// The BOB3's eyes, belly LEDs, arms, sensors and IR messages, for the generated programs.
// Part of EDU Lab, Apache License 2.0.
#include "bob3.h"

#include "analog.h"
#include "ircom.h"

// The temperature sensor's voltage at 25 °C in mV, typical for the ATmega88; not measured.
#define TEMPERATURE_MV_AT_25 314.0

// What analog.c samples: the arms of the current board revision, by touch.
extern "C" {
uint8_t _bob3_revision = 103;
// The SMD edition, which the vendor built its library for; the THT edition reads IR differently.
uint8_t _bob3_edition = 1;
uint8_t _arm_mode = 1;
}

Bob3::Bob3() {}

void Bob3::setLed(uint8_t led, uint32_t colour) {
    if (led >= EYE_1) nibo_setLed(led - EYE_1, colour);
}

uint32_t Bob3::getLed(uint8_t led) {
    return led >= EYE_1 ? nibo_getLed(led - EYE_1) : OFF;
}

uint8_t Bob3::getArm(uint8_t arm) {
    // The first of the arm's four channels; the sampling drives one zone per channel, the middle
    // zone twice, and keeps the debounced state of each in bit 0.
    uint8_t first;
    if (arm == ARM_1) {
        first = ANALOG_R0;
    } else if (arm == ARM_2) {
        first = ANALOG_L0;
    } else {
        return ARM_NONE;
    }
    static const uint8_t zones[] = {ARM_TOP, ARM_MIDDLE, ARM_MIDDLE, ARM_BOTTOM};
    for (uint8_t i = 0; i < 4; i++) {
        if (analog_getValueExt(first + i, ANALOG_PASSIVE) & 0x01) return zones[i];
    }
    return ARM_NONE;
}

int Bob3::getIRSensor() {
    return nibo_getIRSensor();
}

int Bob3::getIRLight() {
    return nibo_getIRLight();
}

double Bob3::getTemperature() {
    return nibo_getTemperature(TEMPERATURE_MV_AT_25);
}

int Bob3::getID() {
    return nibo_getID();
}

int Bob3::getMillivolt() {
    return nibo_getMillivolt();
}

void Bob3::transmitIRCode(int code) {
    ircom_transmit(code);
}

int Bob3::receiveIRCode(unsigned int timeout) {
    return ircom_receive(timeout);
}
