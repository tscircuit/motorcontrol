// The tracking protocol accepts exact quarter steps and up to three decimal
// places for the gains. Reject invalid fields before touching a live target.
static int fixed(const struct request *r, const char *key, int fallback)
{
    const struct field *f = find_field(r, key);
    if (!f) return fallback;
    if (f->quoted) return INT32_MIN;
    const char *p = f->value, *end = p + f->value_len;
    if (*p == '-') ++p;
    if (p == end || *p < '0' || *p > '9') return INT32_MIN;
    if (*p == '0' && p+1 < end && p[1] != '.') return INT32_MIN;
    while (p < end && *p >= '0' && *p <= '9') ++p;
    if (p != end && (*p != '.' || end-p < 2 || end-p > 4)) return INT32_MIN;
    return number(r, key, 1000, INT32_MIN);
}

static const char *tracking_command(const struct request *r, bool start)
{
    for (unsigned i = 0; i < r->count; i++) {
        const struct field *f = &r->fields[i];
        for (unsigned j = 0; j < i; j++)
            if (f->key_len == r->fields[j].key_len && !memcmp(f->key, r->fields[j].key, f->key_len))
                return "Duplicate tracking field";
    }
    if (find_field(r, "defer") || find_field(r, "resolution") || find_field(r, "direction") ||
        find_field(r, "steps") || find_field(r, "hold_position")) return "Unsupported tracking option";
    if (start ? mode != IDLE : mode != TRACKING)
        return start ? "Stop before tracking" : "Tracking is not active";
    if (!heartbeat_current(funSysTick32())) return "Heartbeat required";
    if (!board_pd_ready(vm_mv)) return "Motor power is not ready";
    if (!temperature_ok || temperature >= 6000) return "Temperature unavailable or too high";
    const char *current_fault = current_error();
    if (current_fault) return current_fault;
    int value = fixed(r, "target_full_steps", INT32_MIN);
    if (value < -100000000 || value > 100000000 || value % 250 ||
        position < -400000 || position > 400000) return "Invalid tracking position";
    int goal = value / 250;
    struct tracker config = {0};
    if (start) {
        config.kp = fixed(r,"kp",16000);
        config.ki = fixed(r,"ki",0);
        config.kd = fixed(r,"kd",80);
        int speed_limit = fixed(r,"speed_sps",150000);
        int accel_limit = fixed(r,"acceleration_sps2",1200000);
        if (config.kp < 100 || config.kp > 64000 || config.ki < 0 || config.ki > 64000 ||
            config.kd < 0 || config.kd > 1000 || speed_limit < 1000 || speed_limit > 200000 ||
            accel_limit < 10000 || accel_limit > 4000000 || accel_limit % 1000)
            return "Invalid PID or motion limits";
        config.max_rate = speed_limit * HW_RESOLUTION;
        config.accel = accel_limit / 1000 * HW_RESOLUTION;
        config.previous = position;
        config.released = true;
    } else if (find_field(r,"kp") || find_field(r,"ki") || find_field(r,"kd") ||
               find_field(r,"speed_sps") || find_field(r,"acceleration_sps2")) {
        return "Set gains and limits at start";
    }
    if (start) {
        silence();
        tracking = config;
        mode = TRACKING;
        stop_reason = "";
        report_change = true;
    }
    if (tracking.released && goal != position) {
        driver_fault = !bridge_start(position, run_percent);
        if (driver_fault) {
            disable_driver("SS8812T fault on wake");
            return stop_reason;
        }
        tracking.released = false;
        tracking.sample_at = tracking.phase_at = tracking.settled_at = funSysTick32();
    } else if (!tracking.released) {
        bridge_current(goal == position ? hold_percent : run_percent);
    }
    retarget(&tracking, goal, position);
    return NULL;
}
