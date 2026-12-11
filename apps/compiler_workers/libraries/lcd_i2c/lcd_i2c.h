// Character LCDs (HD44780, e.g. the LCD 1602) behind a PCF8574 I2C backpack.
// Part of EDU Lab, Apache License 2.0.
#ifndef EDU_LCD_I2C_H
#define EDU_LCD_I2C_H

#include <Arduino.h>
#include <Print.h>

class LiquidCrystal_I2C : public Print {
public:
    LiquidCrystal_I2C(uint8_t address, uint8_t cols, uint8_t rows);
    // Starts the I2C bus and the display, cleared and with the backlight on.
    void begin();
    void clear();
    void home();
    // Moves the cursor to the column and row, from 0.
    void setCursor(uint8_t col, uint8_t row);
    // Turns the display on, as it is after begin(), or off; it keeps its text.
    void display();
    void noDisplay();
    void backlight();
    void noBacklight();
    size_t write(uint8_t value) override;
    using Print::write;

private:
    void command(uint8_t value);
    void send(uint8_t value, uint8_t mode);
    void write4bits(uint8_t value);
    void expanderWrite(uint8_t data);
    uint8_t _address;
    uint8_t _cols;
    uint8_t _rows;
    uint8_t _backlight;
};

#endif
