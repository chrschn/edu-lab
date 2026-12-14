// The ROB3RTA's eyes, belly LEDs, touch pads, sensors and IR messages, for the generated programs.
// Part of EDU Lab, Apache License 2.0.
#ifndef EDU_ROB3RTA_ROBOT_H
#define EDU_ROB3RTA_ROBOT_H

#include <stdint.h>
#include <stdlib.h>
#include <math.h>

// avr-libc's abs() is a macro for integers only; the overloads below also take doubles.
#undef abs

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

// A colour as 0xRRGGBB.
#define RGB(r, g, b) \
    ((((uint32_t)(uint8_t)(r)) << 16) | (((uint32_t)(uint8_t)(g)) << 8) | (uint32_t)(uint8_t)(b))

#define OFF 0x000000UL
#define ON 0xFFFFFFUL
#define WHITE 0xFFFFFFUL
#define RED 0xFF0000UL
#define GREEN 0x00FF00UL
#define BLUE 0x0000FFUL
#define YELLOW 0xFFFF00UL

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

unsigned long millis();
void delay(unsigned long ms);

// Remembers a number in the EEPROM, which keeps it without power.
void remember(int value);
// The remembered number; 0 if none was remembered.
int recall();

// A random integer from `from` to `to`, both included.
int randomNumber(int from, int to);

inline double _CLAMP(double value, double low, double high) {
    return value < low ? low : (value > high ? high : value);
}

inline long abs(long x) { return labs(x); }
inline double abs(double x) { return fabs(x); }

void setup();
void loop();

#endif
