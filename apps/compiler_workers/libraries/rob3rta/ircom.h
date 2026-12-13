// IR messages between robots: one code from 0 to 255 per message.
// Part of EDU Lab, Apache License 2.0.
#ifndef EDU_ROB3RTA_IRCOM_H
#define EDU_ROB3RTA_IRCOM_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

void ircom_transmit(uint8_t code);
// The next code received within the timeout in ms; -1 if none arrives.
int16_t ircom_receive(uint16_t timeout);

#ifdef __cplusplus
}
#endif

#endif
