// Character LCDs (HD44780, e.g. the LCD 1602) behind a PCF8574 I2C backpack.
// Part of EDU Lab, Apache License 2.0.
#include "lcd_i2c.h"

#include <Wire.h>

// The backpack's outputs: P0 RS, P1 RW, P2 E, P3 backlight, P4 to P7 the data lines D4 to D7.
static const uint8_t REGISTER_SELECT = 0x01;
static const uint8_t ENABLE = 0x04;
static const uint8_t BACKLIGHT = 0x08;

static const uint8_t CLEAR_DISPLAY = 0x01;
static const uint8_t RETURN_HOME = 0x02;
static const uint8_t ENTRY_LEFT = 0x06;
static const uint8_t DISPLAY_ON = 0x0C;
static const uint8_t DISPLAY_OFF = 0x08;
static const uint8_t FUNCTION_4BIT_2LINES = 0x28;
static const uint8_t FUNCTION_4BIT_1LINE = 0x20;
static const uint8_t SET_DDRAM_ADDRESS = 0x80;

LiquidCrystal_I2C::LiquidCrystal_I2C(uint8_t address, uint8_t cols, uint8_t rows)
    : _address(address), _cols(cols), _rows(rows), _backlight(BACKLIGHT) {}

void LiquidCrystal_I2C::begin() {
    Wire.begin();
    // The display needs more than 40 ms after power-up.
    delay(50);
    expanderWrite(0);
    delay(1);
    // Function set three times in 8-bit mode, then 4-bit mode, as the HD44780 datasheet resets it.
    write4bits(0x30);
    delayMicroseconds(4500);
    write4bits(0x30);
    delayMicroseconds(4500);
    write4bits(0x30);
    delayMicroseconds(150);
    write4bits(0x20);
    command(_rows > 1 ? FUNCTION_4BIT_2LINES : FUNCTION_4BIT_1LINE);
    command(DISPLAY_ON);
    clear();
    command(ENTRY_LEFT);
    home();
}

void LiquidCrystal_I2C::clear() {
    command(CLEAR_DISPLAY);
    delayMicroseconds(2000);
}

void LiquidCrystal_I2C::home() {
    command(RETURN_HOME);
    delayMicroseconds(2000);
}

void LiquidCrystal_I2C::setCursor(uint8_t col, uint8_t row) {
    static const uint8_t ROW_OFFSETS[] = {0x00, 0x40, 0x14, 0x54};
    if (row >= _rows) row = _rows - 1;
    if (row > 3) row = 3;
    command(SET_DDRAM_ADDRESS | (col + ROW_OFFSETS[row]));
}

void LiquidCrystal_I2C::display() {
    command(DISPLAY_ON);
}

void LiquidCrystal_I2C::noDisplay() {
    command(DISPLAY_OFF);
}

void LiquidCrystal_I2C::backlight() {
    _backlight = BACKLIGHT;
    expanderWrite(0);
}

void LiquidCrystal_I2C::noBacklight() {
    _backlight = 0;
    expanderWrite(0);
}

size_t LiquidCrystal_I2C::write(uint8_t value) {
    send(value, REGISTER_SELECT);
    return 1;
}

void LiquidCrystal_I2C::command(uint8_t value) {
    send(value, 0);
}

// Sends the byte as two halves, the high one first.
void LiquidCrystal_I2C::send(uint8_t value, uint8_t mode) {
    write4bits((value & 0xF0) | mode);
    write4bits(((value << 4) & 0xF0) | mode);
}

// Puts the half byte on D4 to D7 and latches it with a pulse on E.
void LiquidCrystal_I2C::write4bits(uint8_t value) {
    expanderWrite(value | ENABLE);
    delayMicroseconds(1);
    expanderWrite(value & ~ENABLE);
    delayMicroseconds(50);
}

void LiquidCrystal_I2C::expanderWrite(uint8_t data) {
    Wire.beginTransmission(_address);
    Wire.write(data | _backlight);
    Wire.endTransmission();
}
