#pragma once

// Native NEMA17 sound policy. Use short elapsed intervals and latch expiry
// so the low 32 bits of SysTick wrapping cannot restart a notification.
enum pd_fault { PD_OK, PD_MISSING, PD_NEGOTIATION };
static enum pd_fault pd_fault;
static bool pd_waiting, pd_alarm_active, thermal_alarm, testing;
static uint32_t request_at, pd_alarm_at, thermal_at, beep_at;
static unsigned frequency, buzzer_levels;
static struct note { uint16_t hz, ms; } song[48];
static unsigned song_length, song_index;
static uint32_t note_at;

static void output(unsigned hz)
{
    if (hz == frequency) return;
    if (hz) buzzer_levels = 0;
    board_buzzer(hz);
    frequency = hz;
    report_change = true;
}

// Stop user playback only. Stop and loss of USB must not mute alarms.
static void silence(void)
{
    if (!testing && !song_length) return;
    testing = false;
    song_length = 0;
    output(0);
    report_change = true;
}

static void power_requested(uint32_t now)
{
    request_at = now;
    pd_waiting = true;
    // The CH board offers one motor voltage. Preserve the previous fault
    // across retries until we see actual recovery or a different failure.
}

static unsigned pd_tone(uint32_t now)
{
    uint32_t t = (now - pd_alarm_at) % Ticks_from_Us(2000000);
    if (pd_fault == PD_MISSING) {
        if (t < Ticks_from_Us(150000) ||
            (t >= Ticks_from_Us(230000) && t < Ticks_from_Us(380000))) return 220;
        if (t >= Ticks_from_Us(460000) && t < Ticks_from_Us(710000)) return 330;
    } else {
        if (t < Ticks_from_Us(220000)) return 440;
        if (t >= Ticks_from_Us(280000) && t < Ticks_from_Us(600000)) return 294;
    }
    return 0;
}

static void update_alarms(uint32_t now)
{
    bool hot = !temperature_ok || temperature >= (thermal_alarm ? 6300 : 6500);
    if (hot != thermal_alarm) {
        thermal_alarm = hot;
        thermal_at = now;
        report_change = true;
    }
    if (pd_waiting && now - request_at >= Ticks_from_Us(2700000)) pd_waiting = false;
    if (!board_pd_requested() || board_pd_ready(vm_mv)) {
        if (pd_fault != PD_OK) report_change = true;
        pd_fault = PD_OK;
        pd_alarm_active = false;
    } else if (!pd_waiting) {
        enum pd_fault kind = vm_mv >= 0 && vm_mv < 1000 && !board_pd_source_profiles()
                           ? PD_MISSING : PD_NEGOTIATION;
        if (kind != pd_fault) {
            pd_fault = kind;
            pd_alarm_at = now;
            pd_alarm_active = true;
            report_change = true;
        }
    }
    if (pd_alarm_active && now - pd_alarm_at >= Ticks_from_Us(4000000)) {
        pd_alarm_active = false;
        report_change = true;
    }
}

static void buzzer_tick(uint32_t now)
{
    if (frequency && buzzer_levels != 3)
        buzzer_levels |= board_buzzer_level() ? 2u : 1u;
    if (rebooting) { output(0); return; }
    update_alarms(now);
    if (thermal_alarm || pd_alarm_active) {
        silence();
        if (thermal_alarm) {
            if (now - thermal_at >= Ticks_from_Us(1000000)) thermal_at += Ticks_from_Us(1000000);
            output(now - thermal_at < Ticks_from_Us(180000) ? 2731 : 0);
        } else output(pd_tone(now));
        return;
    }
    if (testing && now - beep_at >= Ticks_from_Us(600000)) testing = false;
    while (song_length && now - note_at >= Ticks_from_Us(song[song_index].ms * 1000u)) {
        note_at += Ticks_from_Us(song[song_index].ms * 1000u);
        if (++song_index == song_length) song_length = 0;
        report_change = true;
    }
    output(song_length ? song[song_index].hz : testing ? BUZZER_HZ : 0);
}

static int digit16(char c)
{
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    return -1;
}

static const char *play_song(const char *hex, unsigned length)
{
    if (!length || length > 384 || length % 8) return "Use 1-48 four-byte notes";
    struct note next[48];
    unsigned total = 0;
    for (unsigned i = 0; i < length / 8; ++i) {
        unsigned data[4];
        for (unsigned j = 0; j < 4; ++j) {
            int hi = digit16(*hex++), lo = digit16(*hex++);
            if (hi < 0 || lo < 0) return "Invalid song hex";
            data[j] = hi * 16 + lo;
        }
        unsigned hz = data[0] + 256 * data[1], ms = data[2] + 256 * data[3];
        if ((hz && (hz < 100 || hz > 10000)) || ms < 20 || ms > 5000)
            return "Invalid note frequency or duration";
        total += ms;
        if (total > 60000) return "Song exceeds 60 seconds";
        next[i] = (struct note){hz, ms};
    }
    silence();
    song_length = length / 8;
    memcpy(song, next, song_length * sizeof(*song));
    song_index = 0;
    note_at = funSysTick32();
    output(song[0].hz);
    report_change = true;
    return NULL;
}
