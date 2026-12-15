"""Driver for the Sensirion SHT31 temperature and humidity sensor on I2C (EDU Lab, Apache-2.0)."""

from calliopemini import i2c, sleep

_MEASURE = b'\x24\x00'  # Single shot, high repeatability, no clock stretching.
_MEASURE_MS = 16  # The measurement takes up to 15 ms.
_ATTEMPTS = 3


def _crc8(data):
    crc = 0xFF
    for byte in data:
        crc ^= byte
        for _ in range(8):
            crc = ((crc << 1) ^ 0x31 if crc & 0x80 else crc << 1) & 0xFF
    return crc


class SHT31:
    def __init__(self, address=0x44):
        self._address = address

    def _measure(self):
        """Returns the raw temperature and humidity, measuring again if a checksum is wrong."""
        for _ in range(_ATTEMPTS):
            i2c.write(self._address, _MEASURE)
            sleep(_MEASURE_MS)
            data = i2c.read(self._address, 6)
            if _crc8(data[0:2]) == data[2] and _crc8(data[3:5]) == data[5]:
                return (data[0] << 8) | data[1], (data[3] << 8) | data[4]
        raise OSError('SHT31: checksum error')

    def temperature(self):
        """Returns the temperature in degrees Celsius."""
        return -45 + 175 * self._measure()[0] / 65535

    def humidity(self):
        """Returns the relative humidity in percent."""
        return 100 * self._measure()[1] / 65535
