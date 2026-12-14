// What the robot libraries of BOB3 and ROB3RTA share: colours, time, the remembered number and
// the sensors that are wired alike on both.
// Part of EDU Lab, Apache License 2.0.
#ifndef EDU_NIBO_H
#define EDU_NIBO_H

#include <stdint.h>
#include <stdlib.h>
#include <math.h>

// avr-libc's abs() is a macro for integers only; the overloads below also take doubles.
#undef abs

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

// Lights eye 0 or 1 in the colour, or turns belly LED 2 or 3 on unless the colour is OFF.
void nibo_setLed(uint8_t led, uint32_t colour);
uint32_t nibo_getLed(uint8_t led);
// The IR light reflected by something in front of the robot, from 0.
int nibo_getIRSensor();
// The IR part of the ambient light, from 0.
int nibo_getIRLight();
// The chip's temperature in °C, from its sensor's voltage in mV at 25 °C.
double nibo_getTemperature(double millivoltsAt25);
// The number set on the code pad, 0 to 31.
int nibo_getID();
// The supply voltage in millivolts.
int nibo_getMillivolt();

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
