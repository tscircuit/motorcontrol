// AnasSarkiz/nema14-jst 0.1.31. Read-only USB serial diagnostics.
#include <stdio.h>
#include "pico/stdlib.h"
#include "hardware/adc.h"

enum { STEP = 6, DIR_PIN = 7, ENABLE_N = 8, SLEEP_PIN = 9, PD_GOOD_N = 10,
       BLUE = 11, DATA_PRESENT = 23 };

static void output(uint pin, bool high) {
    gpio_init(pin);
    gpio_put(pin, high);
    gpio_set_dir(pin, GPIO_OUT);
}

static unsigned sample(uint channel) {
    adc_select_input(channel);
    (void)adc_read();
    return adc_read();
}

int main(void) {
    output(SLEEP_PIN, false);
    output(ENABLE_N, true);
    output(STEP, false);
    output(DIR_PIN, false);
    output(BLUE, true);
    gpio_init(PD_GOOD_N);
    gpio_init(DATA_PRESENT);
    adc_init();
    for (uint pin = 26; pin <= 29; ++pin) adc_gpio_init(pin);
    stdio_init_all();
    for (unsigned seq = 0;; ++seq) {
        gpio_put(BLUE, seq & 1);
        unsigned ia = sample(0), ib = sample(1), vm = sample(2), ntc = sample(3);
        printf("rp2040_a4988_nema14_jst bench seq=%u data=%d pg=%d "
               "ia_raw=%u ib_raw=%u vm_raw=%u ntc_raw=%u\n",
               seq, gpio_get(DATA_PRESENT), !gpio_get(PD_GOOD_N), ia, ib, vm, ntc);
        sleep_ms(500);
    }
}
