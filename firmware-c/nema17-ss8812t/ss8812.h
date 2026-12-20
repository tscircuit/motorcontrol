#pragma once
#include <stdbool.h>
#include <stdint.h>

void bridge_init(void);
void bridge_off(void);
bool bridge_start(int position);
bool bridge_healthy(void);
void bridge_phase(int position);
unsigned bridge_pins(void);
