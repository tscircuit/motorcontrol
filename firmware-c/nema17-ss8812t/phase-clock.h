#pragma once

// TIM2 owns the commutation clock for jog, spin and finite moves. TIM1
// generates the current references and TIM3 drives the buzzer. One full
// step always requires four bridge updates, regardless of command units.
#define FULL_STEPS 200u
#define MAX_RPM 800u
#define CLOCK_HZ 32000u
#define CLOCK_PERIOD (Ticks_from_Us(1000) / (CLOCK_HZ / 1000u))
#define MAX_RATE_X3 (MAX_RPM * FULL_STEPS * HW_RESOLUTION * 1000u / 20u)
#define MAX_RATE ((MAX_RATE_X3 + 1u) / 3u)
#define PHASE_ONE (3000u * CLOCK_HZ)
_Static_assert(CLOCK_PERIOD * CLOCK_HZ == Ticks_from_Us(1000000), "Inexact phase clock");
_Static_assert(PHASE_ONE == 3u * MAX_RATE_X3, "Expected three ticks per phase at 800 RPM");

// The timer alone advances position during motion. The foreground publishes
// the new rate with a single aligned write and stops TIM2 before changing
// direction or taking over position for tracking.
enum clock_state { CLOCK_OFF, CLOCK_PROBE, CLOCK_RUN, CLOCK_DONE,
                   CLOCK_FAULT, CLOCK_STALE, CLOCK_LIMIT };
static volatile enum clock_state clock_state;
static volatile uint32_t rate_x3, phase_acc, service_at, completed_at;
static volatile unsigned pulses_left;
static volatile unsigned probe_steps, supervision_trips;
static volatile uint32_t probe_at, probe_cycles;
static bool clock_ok;

static void clock_halt(enum clock_state state)
{
    TIM2->CTLR1 = 0;
    TIM2->DMAINTENR = 0;
    TIM2->INTFR = 0;
    clock_state = state;
}

static void clock_start(enum clock_state state)
{
    TIM2->SWEVGR = TIM_UG;
    TIM2->INTFR = 0;
    NVIC_ClearPendingIRQ(TIM2_IRQn);
    phase_acc = 0;
    clock_state = state;
    TIM2->DMAINTENR = TIM_UIE;
    TIM2->CTLR1 = TIM_CEN;
}

#ifdef __riscv
void TIM2_IRQHandler(void) __attribute__((interrupt, used));
#endif
void TIM2_IRQHandler(void)
{
    if (!(TIM2->INTFR & TIM_UIF)) return;
    TIM2->INTFR = 0;
    uint32_t now = funSysTick32();
    enum clock_state state = clock_state;
    if (state == CLOCK_RUN) {
        // Never keep stepping on a stalled main loop, expired lease or fault.
        if (!USBFSCTX.USBFS_DevConfig || now - service_at > Ticks_from_Us(5000) ||
            !heartbeat_current(now)) {
            ++supervision_trips;
            clock_halt(CLOCK_STALE);
            bridge_off();
            return;
        }
        if (!bridge_healthy()) {
            clock_halt(CLOCK_FAULT);
            bridge_off();
            return;
        }
    } else if (state != CLOCK_PROBE) return;

    // Integrate once per interrupt. Late service never emits a catch-up burst.
    // Thirds of a milli-quarter-step/s represent 800 RPM exactly.
    uint32_t phase = phase_acc + rate_x3;
    if (phase < PHASE_ONE) { phase_acc = phase; return; }
    phase_acc = phase - PHASE_ONE;
    if (state == CLOCK_PROBE) {
        // Time 320 intervals (30 ms) without touching any bridge pin.
        if (!probe_steps) probe_at = now;
        if (++probe_steps == 321) {
            probe_cycles = now - probe_at;
            clock_halt(CLOCK_OFF);
        }
        return;
    }

    int step = direction, pos = position;
    if ((step > 0 && pos == INT32_MAX) || (step < 0 && pos == INT32_MIN)) {
        clock_halt(CLOCK_LIMIT);
        bridge_off();
        return;
    }
    position = pos + step;
    bridge_phase(pos + step);
    // Zero on entry means continuous. Stop exactly on the last finite phase.
    if (pulses_left && !--pulses_left) {
        completed_at = now;
        clock_halt(CLOCK_DONE);
    }
}

static bool clock_probe_ok(void)
{
    return probe_steps == 321 && probe_cycles >= Ticks_from_Us(29700) &&
           probe_cycles <= Ticks_from_Us(30300);
}

static void clock_init(void)
{
    RCC->APB1PCENR |= RCC_TIM2EN;
    clock_halt(CLOCK_OFF);
    TIM2->PSC = 0;
    TIM2->ATRLR = CLOCK_PERIOD - 1;
    NVIC_EnableIRQ(TIM2_IRQn);
    rate_x3 = MAX_RATE_X3;
    uint32_t began = funSysTick32();
    clock_start(CLOCK_PROBE);
    while (clock_state == CLOCK_PROBE && funSysTick32() - began < Ticks_from_Us(50000)) {}
    clock_halt(CLOCK_OFF);
    clock_ok = clock_probe_ok();
}
