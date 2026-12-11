#ifndef DRV8825_SILENT_TIMING_H
#define DRV8825_SILENT_TIMING_H
#include <stdbool.h>
#include <stdint.h>

#define SILENT_MIN_PULSE_HZ 3200u
#define SILENT_MAX_PULSE_HZ 16000u
typedef struct {
    uint32_t random, remaining, delay;
    int32_t previous_phase;
} silent_timing_t;

/* Shift each interior microstep slightly about its ideal deadline. End every
   original planner segment at its exact deadline. The ordinary PIO incurs
   four extra FIFO-load clocks when a segment is split into single pulses. */
static inline uint32_t silent_next_delay(silent_timing_t *s) {
    int32_t phase = 0;
    if (--s->remaining) {
        uint32_t x = s->random;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        s->random = x;
        int32_t sample = (int32_t)(x >> 24) - 128;
        phase = (int32_t)((int64_t)(s->delay + 34) * sample * 7 / 2048);
    }
    uint32_t result = (uint32_t)((int64_t)s->delay + phase - s->previous_phase -
                                 (s->remaining ? 4 : 0));
    s->previous_phase = phase;
    return result;
}
#endif
