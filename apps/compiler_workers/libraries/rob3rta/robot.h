// The ROB3RTA's eyes, belly LEDs, touch pads, sensors and IR messages, for the generated programs.
// Part of EDU Lab, Apache License 2.0.
#ifndef EDU_ROB3RTA_ROBOT_H
#define EDU_ROB3RTA_ROBOT_H

#include "nibo.h"

#ifndef _ROB3RTA_
#define _ROB3RTA_
#endif

// The eyes (head LEDs, RGB) and the belly LEDs.
enum {
    EYE_1 = 1,  // the robot's left, the viewer's right
    EYE_2 = 2,
    LED_3 = 3,  // belly, the robot's left
    LED_4 = 4,
};

// The touch pads.
enum {
    EAR_1 = 1,  // the robot's left, the viewer's right, as EYE_1
    EAR_2 = 2,
    WHEEL_A = 3,
    WHEEL_B = 4,
    WHEEL_C = 5,
    WHEEL_D = 6,
};

class Robot {
public:
    Robot();
    // Lights an eye in the colour, or a belly LED unless the colour is OFF.
    void setLed(uint8_t led, uint32_t colour);
    uint32_t getLed(uint8_t led);
    // Whether the touch pad is touched.
    bool getTouch(uint8_t pad);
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
