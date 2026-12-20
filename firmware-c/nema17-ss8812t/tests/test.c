#include <assert.h>
#include "../ss8812.c"
#define main firmware_entry
#include "../nema17.c"
#undef main
static unsigned pwm, requested, profiles;
static bool level;
void board_buzzer(unsigned hz) { pwm = hz; }
bool board_buzzer_level(void) { return level; }
void board_io_init(void) {}
void board_led(uint8_t r, uint8_t g, uint8_t b) {}
int board_vm_mv(void) { return 0; }
bool board_power_detached(int mv) { return mv == 0; }
bool board_temperature(int *c) { *c=2200; return true; }
void board_pd_tick(int mv) {}
bool board_pd_request(unsigned v) { if (v!=9) return false; requested=v; return true; }
unsigned board_pd_requested(void) { return requested; }
bool board_pd_ready(int mv) { return mv == 9000; }
const char *board_pd_error(void) { return NULL; }
unsigned board_pd_state(void) { return 0; }
unsigned board_pd_source_profiles(void) { return profiles; }

static void send_line(const char *s) {
    tx_length = tx_offset = 0;
    tx[0] = 0;
    assert(strlen(s) < sizeof(line));
    strcpy(line, s);
    command();
    assert(tx_length < sizeof(tx));
}
static void off(void) {
    assert(mode==IDLE && !pins[EN] && !pins[WAKE] && !tim.CH3CVR && !tim.CH4CVR);
}
#define HEART "{\"cmd\":\"heartbeat\"}"
#define JOG "{\"cmd\":\"jog\",\"direction\":1,\"resolution\":\"full\",\"speed_sps\":20}"
#define BOOT "{\"cmd\":\"bootloader\"}"
#include "sounds.h"
#include "tracking.h"
int main(void) {
    temperature_ok = true;
    bridge_init();
    sound_tests();
    off();
    #define BEEP "{\"cmd\":\"beep\",\"id\":7}"
    systick.CNT = (UINT64_C(1)<<32) - 100;
    send_line(BEEP);
    assert(pwm && testing && !identifying && strstr(tx, "\"ok\":true"));
    off();
    buzzer_tick(funSysTick32());
    systick.CNT += Ticks_from_Us(599999);
    level = true;
    buzzer_tick(funSysTick32());
    send_line(BEEP); // duplicate cannot extend the six-tenths second test
    send_line("status");
    assert(pwm && strstr(tx,"\"buzzer_hz\":4000") && strstr(tx,"\"buzzer_on\":true") &&
           strstr(tx,"\"buzzer_pin_toggled\":true"));
    systick.CNT += Ticks_from_Us(1);
    buzzer_tick(funSysTick32());
    assert(!pwm && !testing);
    send_line(BEEP);
    send_line("{\"cmd\":\"stop\"}");
    assert(!pwm);
    send_line("{\"cmd\":\"identify\"}");
    assert(!pwm && identifying);
    off();
    // Independently decode all 16 GPIO patterns, including negative positions.
    int expected[] = {3,3,2,1,0,-1,-2,-3,-3,-3,-2,-1,0,1,2,3};
    for(int p=-32;p<32;p++) {
        bridge_phase(p);
        unsigned a = gpio.BSHR & 65535, z = gpio.BSHR >> 16;
        assert(!(a & z) && ((a | z)==0x2da));
        int ia=3-((a>>6)&1)-(a&2), ib=3-((a>>4)&1)-((a>>2)&2);
        assert(((a&512)?ia:-ia)==expected[(p+32)%16]);
        assert(((a&128)?ib:-ib)==expected[(p+44)%16]);
    }
    temperature_ok=board_temperature(&temperature);
    update_led(0);
    assert(!strcmp(led_color,"yellow"));
    send_line(HEART);
    send_line(JOG);
    assert(strstr(tx,"supply is not ready"));
    off();
    vm_mv=9000;
    send_line(BOOT);
    assert(!rebooting);
    temperature=6000;
    send_line(JOG);
    off();
    temperature=2400;
    pins[PA3]=0;
    send_line(JOG);
    off();
    assert(driver_fault);
    test_tracking();
    pins[PA3]=1;
    systick.CNT = (UINT64_C(6)<<32)-4;
    send_line(HEART);
    systick.CNT += 9;
    send_line(JOG);
    send_line(BEEP);
    assert(!pwm && strstr(tx,"\"ok\":false"));
    assert(mode==CONTINUOUS && pins[EN] && pins[WAKE] && tim.CH3CVR==144 && tim.CH4CVR==144);
    systick.CNT+=Ticks_from_Us(1500001);
    motion_tick(funSysTick32());
    off();
    send_line(HEART);
    send_line(JOG);
    pins[PA3]=0;
    motion_tick(funSysTick32());
    off();
    pins[PA3]=1;
    send_line("{\"cmd\":\"start\",\"id\":5,\"mode\":\"steps\",\"steps\":1,\"direction\":-1,\"resolution\":\"full\",\"speed_sps\":10}");
    assert(mode==FINITE);
    for(int i=0;i<5;i++) {
        systick.CNT+=(uint32_t)(next_step-funSysTick32());
        motion_tick(funSysTick32());
    }
    off();
    assert(position==-4);
    send_line("status");
    assert(strstr(tx,"-1.000"));
    send_line(JOG);
    vm_mv=0;
    motion_tick(funSysTick32());
    off();
    send_line(BOOT);
    assert(rebooting);
    puts("PASS buzzer, phases, power, fault, temperature, watchdog, timer wrap, finite move, bootloader");
}
