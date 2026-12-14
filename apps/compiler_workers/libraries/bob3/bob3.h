// The BOB3's eyes, belly LEDs, arms, sensors and IR messages, for the generated programs.
// Part of EDU Lab, Apache License 2.0.
//
// The sides follow the ROB3RTA's, whose pins the BOB3 shares; untested on a BOB3.
#ifndef EDU_BOB3_H
#define EDU_BOB3_H

#include "nibo.h"

#ifndef _BOB3_
#define _BOB3_
#endif

// The eyes (RGB) and the white belly LEDs.
enum {
    EYE_1 = 1,  // the robot's left, the viewer's right
    EYE_2 = 2,
    LED_3 = 3,  // belly, the robot's left
    LED_4 = 4,
};

// The arms, each with three touch zones.
enum {
    ARM_1 = 1,  // the robot's left, the viewer's right, as EYE_1
    ARM_2 = 2,
};

// The zone of an arm that getArm() reports.
enum {
    ARM_NONE = 0,
    ARM_TOP = 1,
    ARM_MIDDLE = 2,
    ARM_BOTTOM = 3,
};

class Bob3 {
public:
    Bob3();
    // Lights an eye in the colour, or a belly LED unless the colour is OFF.
    void setLed(uint8_t led, uint32_t colour);
    uint32_t getLed(uint8_t led);
    // The touched zone of the arm, ARM_NONE if it isn't touched.
    uint8_t getArm(uint8_t arm);
    // The IR light reflected by something in front of the robot, from 0.
    int getIRSensor();
    // The IR part of the ambient light, from 0.
    int getIRLight();
    // The chip's temperature in °C.
    double getTemperature();
    // The number set on the code pad, 0 to 31.
    int getID();
    // The supply voltage in millivolts.
    int getMillivolt();
    // Sends a code from 0 to 255 to other robots.
    void transmitIRCode(int code);
    // The next code another robot sends, within the timeout in ms; -1 if none arrives.
    int receiveIRCode(unsigned int timeout);
};

#endif
