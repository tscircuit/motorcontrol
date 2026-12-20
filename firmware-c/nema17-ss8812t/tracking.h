// Position feedback is the generated electrical phase count. There is no encoder.
// Positions in quarter steps, rates in milli-quarter-steps/s, gains in thousandths.
#pragma once
#include <stdint.h>

struct tracker {
    int goal, kp, ki, kd, max_rate, accel;
    int rate, derivative, phase, previous;
    int integral; // micro-quarter-steps/s to preserve small Ki contributions
    uint32_t sample_at, phase_at, settled_at;
    bool released;
};

static int limit(int n, int magnitude)
{
    return n > magnitude ? magnitude : n < -magnitude ? -magnitude : n;
}

static void retarget(struct tracker *t, int goal, int pos)
{
    // Don't reset the ramp, phase or velocity filter on a new sample.
    if ((goal <= pos && t->goal >= pos) || (goal >= pos && t->goal <= pos))
        t->integral = 0;
    t->goal = goal;
}

static void feedback(struct tracker *t, int pos)
{
    // One millisecond control period. Filter the derivative of emitted pulses
    // over ~25 ms so a setpoint change does not produce a derivative kick.
    int error = t->goal - pos;
    int delta = limit(pos - t->previous, 2);
    t->previous = pos;
    t->derivative += (delta * 1000000 - t->derivative) / 25;
    int e = limit(error, 20000);
    int p = e * t->kp;
    int d = (t->derivative / 1000) * t->kd;
    int demand = p + t->integral / 1000 - d;
    // Freeze integral while speed or acceleration is saturated. Bleed it
    // completely at rest so a stationary target cannot creep.
    if (!error) t->integral = 0;
    else if (demand == limit(demand, t->max_rate) &&
             limit(demand - t->rate, t->accel) == demand - t->rate)
        t->integral = limit(t->integral + e * t->ki, t->max_rate * 250);

    int desired = limit(demand, t->max_rate);
    if (!error || (error > 0 && desired < 0) || (error < 0 && desired > 0)) desired = 0;
    // Start braking early enough for the remaining distance. The limited
    // rate (<=800 quarter steps/s) keeps all intermediate products in range.
    int v = t->rate / 1000;
    int distance = error < 0 ? -error : error;
    if (((error > 0 && v > 0) || (error < 0 && v < 0)) &&
        v * v / (2 * t->accel) >= distance) desired = 0;
    t->rate += limit(desired - t->rate, t->accel);
}

// Poll from the motor loop. Never emit a burst to catch up after a delay.
static int tracking_step(struct tracker *t, int pos, uint32_t now)
{
    uint32_t elapsed = now - t->phase_at;
    if (elapsed < Ticks_from_Us(50)) return 0;
    t->phase_at = now;
    if (now - t->sample_at >= Ticks_from_Us(1000)) {
        t->sample_at = now;
        feedback(t, pos);
    }
    if (pos == t->goal) {
        t->phase = 0;
        return 0;
    }
    unsigned us = elapsed / Ticks_from_Us(1);
    if (us > 1000) us = 1000;
    t->phase += t->rate * (int)us / 1000;
    int pulse = t->phase >= 1000000 ? 1 : t->phase <= -1000000 ? -1 : 0;
    t->phase -= pulse * 1000000;
    return pulse;
}
