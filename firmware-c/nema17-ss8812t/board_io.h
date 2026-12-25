#pragma once

#include <stdbool.h>
#include <stdint.h>

#define BUZZER_HZ 4000u
void board_buzzer(unsigned hz);
bool board_buzzer_level(void);
void board_io_init(void);
void board_led(uint8_t red, uint8_t green, uint8_t blue);
int board_vm_mv(void);
bool board_temperature(int *centic);
bool board_power_detached(int vm_mv);
void board_pd_tick(int vm_mv, bool allow_high);
const char *board_pd_request(unsigned volts, int vm_mv);
unsigned board_pd_requested(void);
unsigned board_pd_power_mw(void);
bool board_pd_ready(int vm_mv);
const char *board_pd_error(void);
unsigned board_pd_state(void);
unsigned board_pd_source_profiles(void);
void board_pd_cancel_high(void);
#define MODE_WORDS 64u
const volatile uint32_t *board_mode_page(void);
bool board_write_mode(const uint32_t *record);
