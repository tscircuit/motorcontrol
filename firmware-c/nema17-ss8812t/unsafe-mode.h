#pragma once

// This is a board-local permission, never a voltage, heartbeat or motion
// command. An erased, incomplete or foreign record is not an approval.

static void mode_record(uint32_t *record)
{
    for (unsigned i = 0; i < MODE_WORDS; i += 4) {
        record[i] = 0x53530100u | i; // SS, format 1, word offset
        record[i + 1] = ESIG->UID0;
        record[i + 2] = ESIG->UID1;
        record[i + 3] = ~record[i];
    }
}

static bool mode_matches(const uint32_t *record)
{
    const volatile uint32_t *page = board_mode_page();
    for (unsigned i = 0; i < MODE_WORDS; ++i)
        if (page[i] != (record ? record[i] : UINT32_MAX)) return false;
    return true;
}

static void load_unsafe_mode(void)
{
    uint32_t record[MODE_WORDS];
    mode_record(record);
    unsafe_mode = mode_matches(record);
}

static const char *set_unsafe_mode(const struct request *r)
{
    if (mode != IDLE) return "Stop the motor before changing unsafe mode";
    const struct field *enabled = find_field(r, "enabled");
    bool on = matches(enabled, "true", false);
    if (!on && !matches(enabled, "false", false)) return "Expected enabled true or false";
    if (on && !matches(find_field(r, "accept_risk"), "true", false))
        return "Explicit risk acceptance required to save unsafe mode";
    unsigned expected = 2 + (find_field(r, "id") != NULL) + on;
    if (r->count != expected || (find_field(r, "id") && number(r, "id", 1, -1) < 0))
        return "Unexpected or duplicate unsafe mode field";
    if (on && (!heartbeat_current(funSysTick32()) || !temperature_ok || temperature >= 6000 ||
               driver_fault || !bridge_healthy()))
        return "Check heartbeat, temperature and driver before enabling unsafe mode";
    if (!on) board_pd_cancel_high();
    uint32_t record[MODE_WORDS];
    mode_record(record);
    const uint32_t *target = on ? record : NULL;
    report_change = true;
    bool ok = mode_matches(target) || board_write_mode(target);
    unsafe_mode = mode_matches(record);
    if (!ok || !mode_matches(target)) return "Unable to verify unsafe mode in flash";
    return NULL;
}
