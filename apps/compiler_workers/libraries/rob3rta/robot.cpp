// The ROB3RTA's eyes, belly LEDs, touch pads, sensors and IR messages, for the generated programs.
// Part of EDU Lab, Apache License 2.0.
#include "robot.h"

#include "analog.h"
#include "ircom.h"

// The temperature sensor's voltage at 25 °C in mV, measured on a ROB3RTA.
#define TEMPERATURE_MV_AT_25 312.0

// The touch pads are sampled one by one (single touch).
extern "C" {
uint8_t _arm_mode = 1;
}

Robot::Robot() {}

void Robot::setLed(uint8_t led, uint32_t colour) {
    if (led >= EYE_1) nibo_setLed(led - EYE_1, colour);
}

uint32_t Robot::getLed(uint8_t led) {
    return led >= EYE_1 ? nibo_getLed(led - EYE_1) : OFF;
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
    return nibo_getIRSensor();
}

int Robot::getIRLight() {
    return nibo_getIRLight();
}

double Robot::getTemperature() {
    return nibo_getTemperature(TEMPERATURE_MV_AT_25);
}

int Robot::getID() {
    return nibo_getID();
}

int Robot::getMillivolt() {
    return nibo_getMillivolt();
}

void Robot::transmitIRCode(int code) {
    ircom_transmit(code);
}

int Robot::receiveIRCode(unsigned int timeout) {
    return ircom_receive(timeout);
}
