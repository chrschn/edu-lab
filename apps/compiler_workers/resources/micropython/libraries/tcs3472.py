'''
Color sensor (tcs3472) library  in microPython for the microcontrollers like micro:bit
Author: Pimoroni Ltd
GitHub: @pimoroni
https://github.com/pimoroni/micropython-envirobit

MIT License

Copyright (c) 2018 Pimoroni Ltd.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
'''

from calliopemini import i2c, sleep, pin8
import struct

ADDR = 0x29

LEVEL = 65.535

class tcs3472:
    def __init__(self):
        i2c.write(ADDR, b'\x80\x03')
        i2c.write(ADDR, b'\x81\x2b')

    def scaled(self):
        crgb = self.raw()
        if crgb[0] > 0:
            return tuple(float(x) / crgb[0] for x in crgb[1:])

        return (0,0,0)

    def rgb(self):
        return tuple(int(x * 255) for x in self.scaled())

    def light(self):
        return self.raw()[0]
    
    def brightness(self, level=LEVEL):
        return int((self.light() / level))

    def valid(self):
        i2c.write(ADDR, b'\x93')
        return i2c.read(ADDR, 1)[0] & 1

    def raw(self):
        i2c.write(ADDR, b'\xb4')
        return struct.unpack("<HHHH", i2c.read(ADDR, 8))
        
    def set_leds(self, state):
        pin8.write_digital(state)
