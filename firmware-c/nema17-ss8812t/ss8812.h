#pragma once
#include <stdbool.h>
#include <stdint.h>

void bridge_init(void);
void bridge_off(void);
bool bridge_start(int position, unsigned percent);
void bridge_current(unsigned percent);
unsigned bridge_peak_ma(void);
bool bridge_healthy(void);
void bridge_phase(int position);
unsigned bridge_pins(void);
