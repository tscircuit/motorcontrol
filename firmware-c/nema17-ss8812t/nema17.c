#include "ch32fun.h"
#include "fsusb.h"
#include "board_io.h"
#include "ss8812.h"
#include <string.h>

#define HW_RESOLUTION 4
#define MAX_STEPS 100000
#define LEASE_US 1500000
#define RX_SIZE 512

enum motion_mode { IDLE, CONTINUOUS, FINITE, BRAKING, HOLDING, TRACKING };

#include "tracking.h"
static struct tracker tracking;
static enum motion_mode mode;
static bool tracking_idle(void) { return mode == TRACKING && tracking.released; }

static volatile int direction, position;
static int requested_direction, temperature, vm_mv;
static bool temperature_ok, hold_at_end, driver_fault;
static unsigned speed, target, acceleration, floor_speed;
static uint32_t run_at, ramp_at, boot_at, max_service_ticks;
static volatile uint32_t lease_at;
static uint32_t identify_until;
static const char *stop_reason = "";
static const char *led_color = "off";
static volatile bool lease_seen;
static bool rebooting;
static bool identifying, report_change;

static volatile uint16_t rx_head, rx_tail;
static volatile bool rx_overflow;
static uint8_t rx[RX_SIZE];
static char line[RX_SIZE + 1];
static unsigned used;
static bool discard;
static char tx[2560];
static unsigned tx_length, tx_offset;

static const char *boolean(bool value) { return value ? "true" : "false"; }

#include "sounds.h"

static void update_led(uint32_t now)
{
    if (identifying && (int32_t)(now - identify_until) >= 0) identifying = false;
    bool alarm = driver_fault || thermal_alarm || !temperature_ok || temperature >= 7500;
    bool blink = identifying && (now / Ticks_from_Us(125000)) % 2;
    bool moving = (mode == TRACKING && tracking.goal != position) || mode == FINITE || mode == CONTINUOUS || mode == BRAKING;
    bool waiting = !board_pd_ready(vm_mv);
    const char *color = alarm ? "red" : blink ? "white" : waiting ? "yellow" :
                        moving ? "blue" : "green";
    if (!strcmp(led_color, color)) return;
    led_color = color;
    board_led(alarm || blink || waiting ? 18 : 0,
              !alarm && (blink || waiting || !moving) ? 18 : 0,
              !alarm && (blink || (!waiting && moving)) ? 18 : 0);
    report_change = true;
}

// CNT is 64-bit, but the motion clock stores the low 32 bits. Subtract
// in that same width so a new heartbeat stays valid after ~89 s at 48 MHz.
static bool heartbeat_current(uint32_t now)
{
    return lease_seen && now - lease_at <= Ticks_from_Us(LEASE_US);
}

#include "phase-clock.h"

// Session settings, independent of the saved USB-PD permission.
#define DEFAULT_CURRENT 30u
static unsigned run_percent = DEFAULT_CURRENT, hold_percent = DEFAULT_CURRENT;

static void reset_current(void)
{
    if (run_percent != DEFAULT_CURRENT || hold_percent != DEFAULT_CURRENT) {
        run_percent = hold_percent = DEFAULT_CURRENT;
        report_change = true;
    }
}

static const char *current_error(void)
{
    if (run_percent <= DEFAULT_CURRENT) return NULL;
    if (temperature >= 6500) return "High current stopped at 65 C";
    if (driver_fault || !bridge_healthy()) return "Check driver before using higher current";
    // A 9 V / 500 mA contract can be below even the stationary winding
    // and bridge losses at full scale. Require headroom for the upper range.
    if (run_percent > 60 && board_pd_power_mw() < 9000)
        return "Above 60% current use a USB-PD profile rated at least 9 W";
    return NULL;
}

static void disable_driver(const char *reason)
{
    if (clock_state != CLOCK_OFF) clock_halt(CLOCK_OFF);
    silence();
    bridge_off();
    mode = IDLE;
    stop_reason = reason;
}

static void finish_move(const char *reason)
{
    clock_halt(CLOCK_OFF);
    if (hold_at_end) {
        bridge_current(hold_percent);
        mode = HOLDING;
        stop_reason = reason;
    } else {
        disable_driver(reason);
    }
}

static void motion_tick(uint32_t now)
{
    // Latch expiry even while idle so a stale heartbeat cannot revive on wrap.
    if (!heartbeat_current(now)) {
        lease_seen = false;
        if (mode != IDLE) disable_driver("Browser heartbeat lost");
        reset_current();
        return;
    }
    if (mode == IDLE) return;
    if (!board_pd_ready(vm_mv) || !temperature_ok || temperature >= 7500) {
        disable_driver(!temperature_ok ? "Temperature sensor fault" :
                       temperature >= 7500 ? "Thermal shutdown" : "Motor power lost");
        reset_current();
        return;
    }
    if (tracking_idle()) return;
    if (!bridge_healthy()) {
        driver_fault = true;
        disable_driver("SS8812T fault");
        reset_current();
        return;
    }
    const char *error = current_error();
    if (error) {
        disable_driver(error);
        reset_current();
        return;
    }
    if (mode == TRACKING) {
        int step = tracking_step(&tracking, position, now);
        if (step) {
            if ((position >= 400000 && step > 0) || (position <= -400000 && step < 0)) {
                disable_driver("Tracking range exceeded");
                return;
            }
            position += step;
            bridge_phase(position);
            if (position == tracking.goal) bridge_current(hold_percent);
        }
        if (position != tracking.goal || step) tracking.settled_at = now;
        else if (now - tracking.settled_at >= Ticks_from_Us(2000000)) {
            bridge_off();
            tracking.released = true;
            tracking.rate = tracking.phase = tracking.derivative = tracking.integral = 0;
            tracking.previous = position;
            report_change = true;
        }
        return;
    }
    if (mode == HOLDING) return;
    enum clock_state state = clock_state;
    if (state == CLOCK_FAULT || state == CLOCK_LIMIT || state == CLOCK_STALE) {
        if (state == CLOCK_FAULT) driver_fault = true;
        disable_driver(state == CLOCK_FAULT ? "SS8812T fault" :
                       state == CLOCK_LIMIT ? "Position counter limit" : "Motion supervision lost");
        return;
    }
    if (state == CLOCK_DONE) {
        if ((int32_t)(now - completed_at) >= (int32_t)Ticks_from_Us(20000))
            finish_move("Step move complete");
        return;
    }
    if (state == CLOCK_RUN && now - service_at > max_service_ticks)
        max_service_ticks = now - service_at;
    service_at = now;
    if (state == CLOCK_OFF && (int32_t)(now - run_at) < 0) return;

    uint32_t elapsed = (now - ramp_at) / Ticks_from_Us(1000);
    if (elapsed) {
        ramp_at += elapsed * Ticks_from_Us(1000);
        if (elapsed > 10) elapsed = 10;
        unsigned change = acceleration * elapsed;
        unsigned desired = direction == requested_direction ? target : 0;
        unsigned whole_speed = speed / 1000;
        if (mode == FINITE && whole_speed * whole_speed / (2 * acceleration) >= pulses_left)
            desired = 0;
        if (speed < desired) speed += change > desired - speed ? desired - speed : change;
        else speed -= change > speed - desired ? speed - desired : change;
        if (speed <= floor_speed) {
            if (mode == BRAKING) {
                finish_move("Jog release complete");
                return;
            }
            if (direction != requested_direction) {
                // Ramp down before reversing a live jog. Never invert a fast phase train.
                TIM2->DMAINTENR = 0;
                TIM2->INTFR = 0;
                if (clock_state != CLOCK_RUN && clock_state != CLOCK_OFF) return;
                clock_halt(CLOCK_OFF);
                direction = requested_direction;
                run_at = ramp_at = now + Ticks_from_Us(10000);
                speed = floor_speed;
                return;
            }
        }
    }
    unsigned rate = speed > floor_speed ? speed : floor_speed;
    rate_x3 = rate >= MAX_RATE ? MAX_RATE_X3 : rate * 3u;
    if (state == CLOCK_OFF) clock_start(CLOCK_RUN);
}

static void transmit(void)
{
    if (tx_offset == tx_length) return;
    uint8_t *buffer = USBFS_GetEPBufferIfAvailable(3);
    if (!buffer) return;
    unsigned count = tx_length - tx_offset;
    // Short packets keep CDC reads timely on hosts which request >64 bytes.
    if (count > 63) count = 63;
    memcpy(buffer, tx + tx_offset, count);
    // Setup traffic can temporarily refuse an otherwise available endpoint.
    // Retry the same packet instead of silently dropping part of a JSON line.
    if (USBFS_SendEndpoint(3, count) == 0) tx_offset += count;
}

static char *decimal(char *buffer, int value, unsigned scale)
{
    unsigned magnitude = value < 0 ? 0u - (unsigned)value : (unsigned)value;
    if (scale == 4)
        mini_snprintf(buffer, 24, "%s%u.%03u", value < 0 ? "-" : "", magnitude / 4, (magnitude % 4) * 250);
    else
        mini_snprintf(buffer, 24, "%s%u.%02u", value < 0 ? "-" : "", magnitude / 100, magnitude % 100);
    return buffer;
}

// mini_snprintf processes literal text through a callback for each byte.
// Build the invariant sections once, before enabling USB or motion. Copy
// whole fields into the transmit buffer on each report, including "status".
static char identity[256], capabilities[1024];
static unsigned identity_len, capabilities_len;
static uint32_t max_report_ticks;

static bool unsafe_mode;

static void telemetry_init(void)
{
    identity_len = mini_snprintf(identity, sizeof(identity),
        "{\"type\":\"telemetry\",\"protocol\":3,\"board_id\":\"ch32x035_ss8812t_nema17\","
        "\"board\":\"NEMA17\",\"device_name\":\"NEMA17\",\"device_id\":\"ch17-%08x%08x%08x\","
        "\"firmware\":\"native-c-ch32\",\"firmware_version\":\"0.6.0\",",
        (unsigned)ESIG->UID0, (unsigned)ESIG->UID1, (unsigned)ESIG->UID2);
    capabilities_len = mini_snprintf(capabilities, sizeof(capabilities),
        "\"capabilities\":{\"song_supported\":true,\"song_format\":\"u16le-hz-u16le-ms\",\"song_max_bytes\":192,"
        "\"buzzer_hz\":%u,\"resolutions\":{\"full\":1,\"half\":2,\"quarter\":4},"
        "\"full_steps_per_revolution\":%u,\"min_speed_sps\":1,\"max_speed_sps\":%u.%03u,\"max_speed_rpm\":%u,\"max_steps\":%u,"
        "\"start_below_c\":60,\"shutdown_c\":75,\"heartbeat_timeout_ms\":1500,"
        "\"pd_voltages\":[9,12,15,20],\"pd_override_above_v\":9,\"persistent_unsafe_mode_supported\":true,\"pd_settle_ms\":2200,\"protected_rail_voltage_supported\":false,"
        "\"current_measurement_supported\":false,\"bootloader_supported\":true,\"identify_led_supported\":true,"
        "\"current_control_supported\":true,\"max_peak_ma\":1320,"
        "\"acceleration_supported\":true,\"min_acceleration_sps2\":10,\"max_acceleration_sps2\":4000,"
        "\"tracking_supported\":true,\"jog_update_supported\":true,\"deceleration_supported\":true,\"hold_position_supported\":true}}\n",
        BUZZER_HZ, FULL_STEPS, MAX_RATE / 1000u, MAX_RATE % 1000u, MAX_RPM, MAX_STEPS);
}

static void append_bytes(const char *s, unsigned len)
{
    if (len >= sizeof(tx) - tx_length) return;
    memcpy(tx + tx_length, s, len);
    tx_length += len;
}

static void append_text(const char *s)
{
    append_bytes(s, (unsigned)strlen(s));
}

static void append_uint(unsigned n)
{
    char digits[10];
    unsigned i = sizeof(digits);
    do {
        digits[--i] = '0' + n % 10;
        n /= 10;
    } while (n);
    append_bytes(digits + i, sizeof(digits) - i);
}

static void telemetry(void)
{
    uint32_t began = funSysTick32();
    char number_buf[24];
    bool powered = board_pd_ready(vm_mv);
    const char *power_error = board_pd_error();
    int pos = position;
    tx_offset = tx_length = 0;
    // All text here is generated by the firmware, never taken from user input.
#define LIT(s) append_bytes(s, sizeof(s) - 1)
#define VALUE(key, value) do { LIT("\"" key "\":"); append_text(value); LIT(","); } while (0)
#define TEXT(key, value) do { LIT("\"" key "\":\""); append_text(value); LIT("\","); } while (0)
#define UINT_FIELD(key, value) do { LIT("\"" key "\":"); append_uint(value); LIT(","); } while (0)
    append_bytes(identity, identity_len);
    VALUE("temperature_c", temperature_ok ? decimal(number_buf, temperature, 100) : "null");
    VALUE("sensor_error", boolean(!temperature_ok));
    VALUE("driver_fault_asserted", boolean(driver_fault));
    TEXT("led_color", led_color);
    LIT("\"protected_rail_voltage_v\":null,");
    VALUE("pwr_vbus_v", vm_mv < 0 ? "null" : decimal(number_buf, vm_mv / 10, 100));
    VALUE("unsafe_mode", boolean(unsafe_mode));
    UINT_FIELD("pd_voltage_requested", board_pd_requested());
    UINT_FIELD("pd_contract_mw", powered ? board_pd_power_mw() : 0);
    VALUE("motor_power_ready", boolean(powered));
    UINT_FIELD("pd_state", board_pd_state());
    UINT_FIELD("pd_source_profiles", board_pd_source_profiles());
    TEXT("power_error", power_error ? power_error : powered ? "" : "Waiting for a verified USB-PD contract");
    VALUE("motor_enabled", boolean(mode != IDLE && !tracking_idle()));
    VALUE("motor_holding", boolean(mode == HOLDING || (mode == TRACKING && !tracking.released && pos == tracking.goal)));
    TEXT("motion_mode", mode == TRACKING ? "tracking" : mode == FINITE ? "steps" :
         mode == CONTINUOUS ? "continuous" : mode == BRAKING ? "braking" : "stopped");
    VALUE("position_full_steps", decimal(number_buf, pos, HW_RESOLUTION));
    VALUE("target_full_steps", mode == TRACKING ? decimal(number_buf, tracking.goal, HW_RESOLUTION) : "null");
    TEXT("stop_reason", stop_reason);
    UINT_FIELD("run_current_percent", run_percent);
    UINT_FIELD("hold_current_percent", hold_percent);
    UINT_FIELD("peak_setpoint_ma", bridge_peak_ma());
    LIT("\"current_a\":null,\"current_available\":false,\"usb_name_supported\":false,");
    VALUE("buzzer_on", boolean(frequency != 0));
    VALUE("buzzer_pin_toggled", boolean(buzzer_levels == 3));
    UINT_FIELD("buzzer_frequency_hz", frequency);
    VALUE("alarm_active", boolean(thermal_alarm));
    VALUE("pd_alarm_active", boolean(pd_alarm_active));
    TEXT("pd_fault_kind", (pd_waiting || pd_fault == PD_OK) ? "none" : pd_fault == PD_MISSING ? "disconnected" : "negotiation");
    VALUE("song_playing", boolean(song_length != 0));
    UINT_FIELD("song_note", song_length ? song_index + 1 : 0);
    append_bytes(capabilities, capabilities_len);
    tx[tx_length] = 0;
#undef UINT_FIELD
#undef TEXT
#undef VALUE
#undef LIT
    uint32_t elapsed = funSysTick32() - began;
    if (elapsed > max_report_ticks) max_report_ticks = elapsed;
}

static void ack(unsigned id, const char *error)
{
    unsigned available = sizeof(tx) - tx_length;
    tx_length += mini_snprintf(tx + tx_length, available,
        "{\"type\":\"ack\",\"id\":%u,\"ok\":%s,\"error\":\"%s\"}\n",
        id, boolean(!error), error ? error : "");
}

static void driver_status(unsigned id)
{
    tx_length += mini_snprintf(tx + tx_length, sizeof(tx) - tx_length,
        "{\"type\":\"ack\",\"id\":%u,\"ok\":true,\"gpio_b\":%u,\"fault_n\":%s,"
        "\"peak_setpoint_ma\":%u,\"phase_clock_ok\":%s,\"phase_probe_cycles\":%u,"
        "\"max_report_us\":%u,\"max_motion_gap_us\":%u,\"supervision_trips\":%u}\n",
        id, bridge_pins(), boolean(bridge_healthy()), bridge_peak_ma(),
        boolean(clock_ok), (unsigned)probe_cycles,
        (unsigned)(max_report_ticks / Ticks_from_Us(1)), (unsigned)(max_service_ticks / Ticks_from_Us(1)),
        (unsigned)supervision_trips);
}

struct field { const char *key, *value; unsigned key_len, value_len; bool quoted; };
struct request { struct field fields[12]; unsigned count; };

static const char *skip_space(const char *s)
{
    while (*s == ' ' || *s == '\t') ++s;
    return s;
}

static bool quoted_token(const char **cursor, const char **value, unsigned *length)
{
    const char *s = *cursor;
    if (*s++ != '"') return false;
    *value = s;
    while (*s && *s != '"' && *s != '\\') ++s;
    if (*s != '"') return false;
    *length = (unsigned)(s - *value);
    *cursor = s + 1;
    return true;
}

static bool parse_request(const char *s, struct request *request)
{
    s = skip_space(s);
    if (*s++ != '{') return false;
    for (;;) {
        s = skip_space(s);
        if (request->count == sizeof(request->fields) / sizeof(request->fields[0])) return false;
        struct field *field = &request->fields[request->count++];
        if (!quoted_token(&s, &field->key, &field->key_len)) return false;
        s = skip_space(s);
        if (*s++ != ':') return false;
        s = skip_space(s);
        field->quoted = *s == '"';
        if (field->quoted) {
            if (!quoted_token(&s, &field->value, &field->value_len)) return false;
        } else {
            field->value = s;
            while (*s && *s != ',' && *s != '}' && *s != ' ' && *s != '\t') ++s;
            field->value_len = (unsigned)(s - field->value);
            if (!field->value_len) return false;
        }
        s = skip_space(s);
        if (*s == '}') return !*skip_space(s + 1);
        if (*s++ != ',') return false;
    }
}

static const struct field *find_field(const struct request *request, const char *key)
{
    unsigned length = (unsigned)strlen(key);
    for (unsigned i = 0; i < request->count; ++i)
        if (request->fields[i].key_len == length && !memcmp(request->fields[i].key, key, length))
            return &request->fields[i];
    return NULL;
}

static bool matches(const struct field *field, const char *value, bool quoted)
{
    size_t length = strlen(value);
    return field && field->quoted == quoted && field->value_len == length && !memcmp(field->value, value, length);
}

static int number(const struct request *request, const char *key, int scale, int fallback)
{
    const struct field *field = find_field(request, key);
    if (!field || field->quoted) return fallback;
    const char *p = field->value, *end = p + field->value_len;
    bool negative = p < end && *p == '-';
    if (negative) ++p;
    if (p == end || *p < '0' || *p > '9') return fallback;
    int whole = 0, fraction = 0;
    while (p < end && *p >= '0' && *p <= '9') {
        if (whole > 100000000 / scale) return fallback;
        whole = whole * 10 + (*p++ - '0');
    }
    int place = scale;
    if (p < end && *p == '.' && scale > 1) {
        ++p;
        if (p == end) return fallback;
        while (p < end && *p >= '0' && *p <= '9') {
            place /= 10;
            fraction += (*p++ - '0') * place;
        }
    }
    if (p != end) return fallback;
    int value = whole * scale + fraction;
    return negative ? -value : value;
}

#include "tracking-command.h"

#include "unsafe-mode.h"

static unsigned current_percent(const struct request *r, const char *key)
{
    const struct field *f = find_field(r, key);
    if (!f || f->quoted || f->value_len > 3 || f->value[0] == '0') return 0;
    int value = number(r, key, 1, 0);
    return value >= 10 && value <= 100 && value % 5 == 0 ? (unsigned)value : 0;
}

static const char *set_motor_current(const struct request *r)
{
    if (mode != IDLE) return "Stop the motor and release hold before changing current";
    unsigned run = current_percent(r, "run_percent"), hold = current_percent(r, "hold_percent");
    if (!run || !hold || hold > run) return "Use 10 to 100 in steps of 5 with hold at or below run";
    bool high = run > DEFAULT_CURRENT;
    if (high && !matches(find_field(r, "accept_risk"), "true", false))
        return "Confirm higher current before applying";
    unsigned expected = 3 + (find_field(r, "id") != NULL) + high;
    if (r->count != expected || (find_field(r, "id") && number(r, "id", 1, -1) < 0))
        return "Unexpected or duplicate current field";
    if (!heartbeat_current(funSysTick32())) return "Heartbeat required for current control";
    if (high && (!temperature_ok || temperature >= 6000 || driver_fault || !bridge_healthy()))
        return "Check temperature and driver before increasing current";
    run_percent = run;
    hold_percent = hold;
    report_change = true;
    return NULL;
}

// A single voltage-specific command, never an arm bit for a later request.
// Accept only literal JSON integers, one command, and one true acknowledgement.
static const char *request_power(const struct request *r, bool override)
{
    if (mode != IDLE) return "Stop the motor before changing voltage";
    const struct field *v = find_field(r, "voltage");
    unsigned volts = matches(v, "9", false) ? 9 : matches(v, "12", false) ? 12 :
                     matches(v, "15", false) ? 15 : matches(v, "20", false) ? 20 : 0;
    if (!volts) return "Choose 9, 12, 15 or 20 V";
    if (volts > 9 && !override) return "Dangerous voltage requires OVERRIDE SAFETY CONTROLS";
    if (override) {
        if (volts == 9 || !matches(find_field(r, "accept_risk"), "true", false))
            return "Explicit risk acceptance required for 12, 15 or 20 V";
        const struct field *saved = find_field(r, "use_saved_mode");
        if (saved && (!matches(saved, "true", false) || !unsafe_mode))
            return "Unsafe mode is not enabled on this board";
        if (!heartbeat_current(funSysTick32())) return "Heartbeat required for unsafe mode";
        if (!temperature_ok || temperature >= 6000 || driver_fault || !bridge_healthy())
            return "Check temperature and driver fault before unsafe mode";
    }
    unsigned expected = 2 + (find_field(r, "id") != NULL) + override + (override && find_field(r, "use_saved_mode"));
    if (r->count != expected || (find_field(r, "id") && number(r, "id", 1, -1) < 0))
        return "Unexpected or duplicate power command field";
    const char *error = board_pd_request(volts, vm_mv);
    if (!error) {
        if (!override) driver_fault = false;
        power_requested(funSysTick32());
        report_change = true;
    }
    return error;
}

static const char *start_move(const struct request *request, bool jog)
{
    if (mode == TRACKING) return "Stop tracking first";
    const struct field *mode_field = find_field(request, "mode");
    bool finite = !jog && matches(mode_field, "steps", true);
    if (!jog && !finite && !matches(mode_field, "continuous", true)) return "Invalid motion mode";
    if (mode == FINITE || (mode != IDLE && mode != HOLDING && !jog)) return "Motor already moving";
    const struct field *resolution = find_field(request, "resolution");
    unsigned factor = matches(resolution, "full", true) ? 1 : matches(resolution, "half", true) ? 2 :
                      matches(resolution, "quarter", true) ? 4 : 0;
    int selected_speed = number(request, "speed_sps", 1000, 0);
    int selected_accel = number(request, "acceleration_sps2", 1000, 400000);
    int steps = finite ? number(request, "steps", 1, 0) : 1;
    int sign = number(request, "direction", 1, 0);
    // Protocol speed is in selected increments/s. Enforce the same shaft
    // limit at each resolution, rounding to the nearest 0.001 increment/s.
    int max_selected = (int)((MAX_RPM * FULL_STEPS * factor * 1000u + 30u) / 60u);
    if (!factor || (sign != 1 && sign != -1) || selected_speed < 1000 || selected_speed > max_selected ||
        selected_accel < 10000 || selected_accel > 4000000 || steps < 1 || steps > MAX_STEPS ||
        matches(find_field(request, "defer"), "true", false)) return "Invalid motion settings";
    if (!clock_ok) return "Motion timer self-test failed";
    if (!heartbeat_current(funSysTick32())) return "Browser heartbeat required";
    if (!board_pd_ready(vm_mv)) return "USB-PD motor supply is not ready";
    if (!temperature_ok || temperature >= 6000) return "Temperature is unavailable or too high to start";
    const char *current_fault = current_error();
    if (current_fault) return current_fault;
    bool starting = mode == IDLE || mode == HOLDING;
    if (mode == IDLE) {
        silence();
        driver_fault = !bridge_start(position, run_percent);
        if (driver_fault) {
            disable_driver("SS8812T fault on wake");
            return stop_reason;
        }
    } else if (mode == HOLDING) {
        bridge_current(run_percent);
    }
    unsigned multiplier = HW_RESOLUTION / factor;
    unsigned next_target = (unsigned)selected_speed * multiplier;
    // Normalize both rounded and truncated forms of the 800 RPM endpoint.
    if (next_target >= MAX_RATE - 3u) next_target = MAX_RATE;
    floor_speed = next_target < 16000 ? next_target : 16000;
    unsigned next_accel = (unsigned)selected_accel * multiplier / 1000;
    // A much lower slider value must not stretch braking to many seconds.
    if (starting || next_target >= speed || next_accel > acceleration) acceleration = next_accel;
    target = next_target;
    hold_at_end = matches(find_field(request, "hold_position"), "true", false);
    requested_direction = sign;
    if (starting) {
        max_service_ticks = 0;
        pulses_left = finite ? (unsigned)steps * multiplier : 0;
        direction = sign;
        speed = floor_speed;
        run_at = ramp_at = funSysTick32() + Ticks_from_Us(10000);
    }
    stop_reason = "";
    mode = finite ? FINITE : CONTINUOUS;
    update_led(funSysTick32());
    return NULL;
}

static void command(void)
{
    if (rebooting) return;
    if (!strcmp(line, "status")) { telemetry(); return; }
    struct request request = {0};
    if (!parse_request(line, &request)) return;
    const struct field *cmd = find_field(&request, "cmd");
    if (matches(cmd, "heartbeat", true)) {
        lease_at = funSysTick32();
        lease_seen = true;
        return;
    }
    unsigned id = (unsigned)number(&request, "id", 1, 0);
    const char *error = NULL;
    if (rebooting) error = "Firmware is restarting";
    else if (matches(cmd, "status", true)) telemetry();
    else if (matches(cmd, "stop", true)) disable_driver("Stopped by user");
    else if (matches(cmd, "start", true) && matches(find_field(&request, "mode"), "tracking", true))
        error = tracking_command(&request, true);
    else if (matches(cmd, "track", true)) error = tracking_command(&request, false);
    else if (matches(cmd, "start", true)) error = start_move(&request, false);
    else if (matches(cmd, "jog", true)) error = start_move(&request, true);
    else if (matches(cmd, "decelerate", true)) {
        if (mode == TRACKING) disable_driver("Stopped by user");
        else if (mode == CONTINUOUS) {
            mode = BRAKING;
            target = 0;
            hold_at_end = matches(find_field(&request, "hold_position"), "true", false);
        } else if (mode == FINITE) error = "Motor is running a finite move";
    } else if (matches(cmd, "set_motor_current", true)) {
        error = set_motor_current(&request);
    } else if (matches(cmd, "set_unsafe_mode", true)) {
        error = set_unsafe_mode(&request);
    } else if (matches(cmd, "set_pd_voltage", true)) {
        error = request_power(&request, false);
    } else if (matches(cmd, "OVERRIDE SAFETY CONTROLS", true)) {
        error = request_power(&request, true);
    } else if (matches(cmd, "stop_song", true)) {
        silence();
    } else if (matches(cmd, "play_song", true) || matches(cmd, "beep", true)) {
        if (mode != IDLE) error = "Stop the motor before using the buzzer";
        else if (thermal_alarm || pd_alarm_active) error = "Alarms take priority over playback";
        else if (matches(cmd, "play_song", true)) {
            const struct field *hex = find_field(&request, "hex");
            error = hex && hex->quoted ? play_song(hex->value, hex->value_len) : "Expected song hex";
        } else if (!testing) {
            silence();
            beep_at = funSysTick32();
            testing = true;
            output(BUZZER_HZ);
        }
    } else if (matches(cmd, "identify", true)) {
        identifying = true;
        identify_until = funSysTick32() + Ticks_from_Us(1000000);
    } else if (matches(cmd, "driver_status", true)) {
        driver_status(id);
        return;
    } else if (matches(cmd, "bootloader", true)) {
        disable_driver("Stopped by user");
        if (!board_power_detached(vm_mv)) error = "Disconnect PWR before flashing firmware";
        else {
            boot_at = funSysTick32() + Ticks_from_Us(250000);
            rebooting = true;
        }
    } else error = "Unsupported command";
    ack(id, error);
}

void HandleDataOut(struct _USBState *ctx, int endpoint, uint8_t *data, int length)
{
    if (endpoint == 0) {
        ctx->USBFS_SetupReqLen = 0;
        return;
    }
    if (endpoint != 2) return;
    for (int i = 0; i < length; ++i) {
        unsigned next = (rx_head + 1u) % RX_SIZE;
        if (next == rx_tail) { rx_overflow = true; return; }
        rx[rx_head] = data[i];
        rx_head = next;
    }
}

void HandleUSBInput(int count, uint8_t *data)
{
    (void)count;
    (void)data;
}

static void receive(void)
{
    if (rx_overflow) {
        NVIC_DisableIRQ(USB_IRQn);
        rx_tail = rx_head;
        rx_overflow = false;
        NVIC_EnableIRQ(USB_IRQn);
        discard = true;
        disable_driver("USB receive overrun");
    }
    for (unsigned consumed = 0; consumed < 128 && rx_tail != rx_head && !tx_length; ++consumed) {
        uint8_t c = rx[rx_tail];
        rx_tail = (rx_tail + 1u) % RX_SIZE;
        if (c == '\r' || c == '\n') {
            if (used && !discard) {
                line[used] = '\0';
                command();
            }
            used = 0;
            discard = false;
        } else if (!c || used == sizeof(line) - 1) discard = true;
        else if (!discard) line[used++] = (char)c;
    }
}

int main(void)
{
    SystemInit();
    funGpioInitAll();
    bridge_init();
    clock_init();
    load_unsafe_mode();
    telemetry_init();
    board_io_init();
    USBFSSetup();
    AFIO->CTLR = (AFIO->CTLR & ~(UDP_PUE_MASK | UDM_PUE_MASK)) |
                 USB_PHY_V33 | UDP_PUE_1K5 | USB_IOEN;

    uint32_t voltage_at = funSysTick32(), temperature_at = voltage_at, report_at = voltage_at;
    uint32_t led_at = voltage_at;
    vm_mv = board_vm_mv();
    temperature_ok = board_temperature(&temperature);
    for (;;) {
        uint32_t now = funSysTick32();
        buzzer_tick(now);
        if (now - voltage_at >= Ticks_from_Us(2000)) {
            voltage_at = now;
            vm_mv = board_vm_mv();
            bool allow_high = USBFSCTX.USBFS_DevConfig && heartbeat_current(now) &&
                              temperature_ok && temperature < 7500 && !driver_fault && bridge_healthy();
            board_pd_tick(vm_mv, allow_high);
        }
        if (now - temperature_at >= Ticks_from_Us(250000)) {
            temperature_at = now;
            temperature_ok = board_temperature(&temperature);
        }
        if (now - led_at >= Ticks_from_Us(20000)) {
            led_at = now;
            update_led(now);
        }
        if (rebooting && (int32_t)(now - boot_at) >= 0 &&
            (tx_offset == tx_length || now - boot_at >= Ticks_from_Us(1000000))) {
            if (!board_power_detached(vm_mv)) {
                rebooting = false;
                continue;
            }
            USBFS->BASE_CTRL = 0;
            AFIO->CTLR &= ~USB_IOEN;
            Delay_Ms(20);
            funRebootToBootloader();
        }
        if (!USBFSCTX.USBFS_DevConfig) {
            disable_driver("");
            reset_current();
            lease_seen = false;
            used = tx_offset = tx_length = 0;
            rx_tail = rx_head;
            discard = false;
            continue;
        }
        motion_tick(funSysTick32());
        transmit();
        if (tx_offset == tx_length) {
            tx_offset = tx_length = 0;
            receive();
            if (!tx_length && !rebooting && (report_change || now - report_at >= Ticks_from_Us(250000))) {
                report_at = now;
                report_change = false;
                telemetry();
            }
        }
    }
}
