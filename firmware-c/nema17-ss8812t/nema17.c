#include "ch32fun.h"
#include "fsusb.h"
#include "board_io.h"
#include "ss8812.h"
#include <string.h>

#define HW_RESOLUTION 4
#define MAX_STEPS 100000
#define LEASE_US 1500000
#define MAX_SPEED 200
#define RX_SIZE 512

enum motion_mode { IDLE, CONTINUOUS, FINITE, BRAKING, HOLDING, TRACKING };

#include "tracking.h"
static struct tracker tracking;
static enum motion_mode mode;
static bool tracking_idle(void) { return mode == TRACKING && tracking.released; }

static int direction, position, temperature, vm_mv;
static bool temperature_ok, hold_at_end, driver_fault;
static unsigned pulses_left, speed, target, acceleration, floor_speed;
static uint32_t next_step, ramp_at, lease_at, boot_at;
static uint32_t identify_until;
static bool settling;
static const char *stop_reason = "";
static const char *led_color = "off";
static bool lease_seen, rebooting;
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

static void disable_driver(const char *reason)
{
    silence();
    bridge_off();
    settling = false;
    mode = IDLE;
    stop_reason = reason;
}

static void finish_move(const char *reason)
{
    if (hold_at_end) {
        mode = HOLDING;
        stop_reason = reason;
    } else {
        disable_driver(reason);
    }
}

// CNT is 64-bit, but the motion clock stores the low 32 bits. Subtract
// in that same width so a new heartbeat stays valid after ~89 s at 48 MHz.
static bool heartbeat_current(uint32_t now)
{
    return lease_seen && now - lease_at <= Ticks_from_Us(LEASE_US);
}

static void motion_tick(uint32_t now)
{
    // Latch expiry even while idle so a stale heartbeat cannot revive on wrap.
    if (!heartbeat_current(now)) {
        lease_seen = false;
        if (mode != IDLE) disable_driver("Browser heartbeat lost");
        return;
    }
    if (mode == IDLE) return;
    if (!board_pd_ready(vm_mv) || !temperature_ok || temperature >= 7500) {
        disable_driver(!temperature_ok ? "Temperature sensor fault" :
                       temperature >= 7500 ? "Thermal shutdown" : "Motor power lost");
        return;
    }
    if (tracking_idle()) return;
    if (!bridge_healthy()) {
        driver_fault = true;
        disable_driver("SS8812T fault");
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
    if (settling) {
        if ((int32_t)(now - next_step) >= 0) {
            settling = false;
            finish_move("Step move complete");
        }
        return;
    }

    uint32_t elapsed = (now - ramp_at) / Ticks_from_Us(1000);
    if (elapsed) {
        ramp_at = now;
        if (elapsed > 10) elapsed = 10;
        unsigned change = acceleration * elapsed;
        unsigned desired = target;
        unsigned whole_speed = speed / 1000;
        if (mode == FINITE && whole_speed * whole_speed / (2 * acceleration) >= pulses_left)
            desired = 0;
        if (speed < desired) speed += change > desired - speed ? desired - speed : change;
        else speed -= change > speed - desired ? speed - desired : change;
        if (mode == BRAKING && speed <= floor_speed) {
            finish_move("Jog release complete");
            return;
        }
    }
    if ((int32_t)(now - next_step) < 0) return;
    if ((direction > 0 && position == INT32_MAX) || (direction < 0 && position == INT32_MIN)) {
        disable_driver("Position counter limit");
        return;
    }
    position += direction;
    bridge_phase(position);
    unsigned rate = speed > floor_speed ? speed : floor_speed;
    next_step = now + Ticks_from_Us(1000000000u / rate);
    if (mode == FINITE && !--pulses_left) {
        settling = true;
        next_step = now + Ticks_from_Us(20000);
    }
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
    USBFS_SendEndpoint(3, count);
    tx_offset += count;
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

static void telemetry(void)
{
    char temp[24], rail[24], steps[24], goal[24];
    bool powered = board_pd_ready(vm_mv);
    const char *power_error = board_pd_error();
    tx_length = mini_snprintf(tx, sizeof(tx),
        "{\"type\":\"telemetry\",\"protocol\":3,\"board_id\":\"ch32x035_ss8812t_nema17\","
        "\"board\":\"NEMA17\",\"device_name\":\"NEMA17\",\"device_id\":\"ch17-%08x%08x%08x\","
        "\"firmware\":\"native-c-ch32\",\"firmware_version\":\"0.3.0\","
        "\"temperature_c\":%s,\"sensor_error\":%s,\"driver_fault_asserted\":%s,\"led_color\":\"%s\","
        "\"protected_rail_voltage_v\":null,\"pwr_vbus_v\":%s,\"pd_voltage_requested\":%u,\"motor_power_ready\":%s,"
        "\"pd_state\":%u,\"pd_source_profiles\":%u,"
        "\"power_error\":\"%s\",\"motor_enabled\":%s,\"motor_holding\":%s,\"motion_mode\":\"%s\","
        "\"position_full_steps\":%s,\"target_full_steps\":%s,\"stop_reason\":\"%s\","
        "\"current_a\":null,\"current_available\":false,\"usb_name_supported\":false,"
        "\"buzzer_on\":%s,\"buzzer_pin_toggled\":%s,"
        "\"buzzer_frequency_hz\":%u,\"alarm_active\":%s,\"pd_alarm_active\":%s,\"pd_fault_kind\":\"%s\","
        "\"song_playing\":%s,\"song_note\":%u,"
        "\"capabilities\":{\"song_supported\":true,\"song_format\":\"u16le-hz-u16le-ms\",\"song_max_bytes\":192,"
        "\"buzzer_hz\":%u,\"resolutions\":{\"full\":1,\"half\":2,\"quarter\":4},"
        "\"full_steps_per_revolution\":200,\"min_speed_sps\":1,\"max_speed_sps\":%u,\"max_steps\":%u,"
        "\"start_below_c\":60,\"shutdown_c\":75,\"heartbeat_timeout_ms\":1500,"
        "\"pd_voltages\":[9,12,15,20],\"pd_override_above_v\":9,\"pd_settle_ms\":2200,\"protected_rail_voltage_supported\":false,"
        "\"current_measurement_supported\":false,\"bootloader_supported\":true,\"identify_led_supported\":true,"
        "\"acceleration_supported\":true,\"min_acceleration_sps2\":10,\"max_acceleration_sps2\":4000,"
        "\"tracking_supported\":true,\"jog_update_supported\":true,\"deceleration_supported\":true,\"hold_position_supported\":true}}\n",
        (unsigned)ESIG->UID0, (unsigned)ESIG->UID1, (unsigned)ESIG->UID2,
        temperature_ok ? decimal(temp, temperature, 100) : "null",
        boolean(!temperature_ok), boolean(driver_fault), led_color,
        vm_mv < 0 ? "null" : decimal(rail, vm_mv / 10, 100), board_pd_requested(), boolean(powered),
        board_pd_state(), board_pd_source_profiles(),
        power_error ? power_error : powered ? "" : "Waiting for a verified USB-PD contract",
        boolean(mode != IDLE && !tracking_idle()),
        boolean(mode == HOLDING || (mode == TRACKING && !tracking.released && position == tracking.goal)),
        mode == TRACKING ? "tracking" : mode == FINITE ? "steps" :
        mode == CONTINUOUS ? "continuous" : mode == BRAKING ? "braking" : "stopped",
        decimal(steps, position, HW_RESOLUTION),
        mode == TRACKING ? decimal(goal, tracking.goal, HW_RESOLUTION) : "null", stop_reason,
        boolean(frequency != 0), boolean(buzzer_levels == 3), frequency, boolean(thermal_alarm),
        boolean(pd_alarm_active), (pd_waiting || pd_fault == PD_OK) ? "none" : pd_fault == PD_MISSING ? "disconnected" : "negotiation",
        boolean(song_length != 0), song_length ? song_index + 1 : 0, BUZZER_HZ, MAX_SPEED, MAX_STEPS);
    tx_offset = 0;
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
        "\"peak_setpoint_ma\":%u}\n",
        id, bridge_pins(), boolean(bridge_healthy()), mode == IDLE || tracking_idle() ? 0u : 396u);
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
        if (!heartbeat_current(funSysTick32())) return "Heartbeat required for unsafe mode";
        if (!temperature_ok || temperature >= 6000 || driver_fault || !bridge_healthy())
            return "Check temperature and driver fault before unsafe mode";
    }
    unsigned expected = 2 + (find_field(r, "id") != NULL) + override;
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
    if (!factor || (sign != 1 && sign != -1) || selected_speed < 1000 || selected_speed > MAX_SPEED * 1000 ||
        selected_accel < 10000 || selected_accel > 4000000 || steps < 1 || steps > MAX_STEPS ||
        matches(find_field(request, "defer"), "true", false)) return "Invalid motion settings";
    if (!heartbeat_current(funSysTick32())) return "Browser heartbeat required";
    if (!board_pd_ready(vm_mv)) return "USB-PD motor supply is not ready";
    if (!temperature_ok || temperature >= 6000) return "Temperature is unavailable or too high to start";
    bool starting = mode == IDLE || mode == HOLDING;
    if (mode == IDLE) {
        silence();
        driver_fault = !bridge_start(position);
        if (driver_fault) {
            disable_driver("SS8812T fault on wake");
            return stop_reason;
        }
    }
    unsigned multiplier = HW_RESOLUTION / factor;
    target = selected_speed * multiplier;
    floor_speed = target < 16000 ? target : 16000;
    acceleration = (unsigned)selected_accel * multiplier / 1000;
    hold_at_end = matches(find_field(request, "hold_position"), "true", false);
    pulses_left = (unsigned)steps * multiplier;
    if (starting || direction != sign) {
        speed = floor_speed;
        next_step = funSysTick32() + Ticks_from_Us(10000);
    }
    direction = sign;
    ramp_at = funSysTick32();
    stop_reason = "";
    mode = finite ? FINITE : CONTINUOUS;
    update_led(ramp_at);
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
            lease_seen = false;
            used = tx_offset = tx_length = 0;
            rx_tail = rx_head;
            discard = false;
            continue;
        }
        motion_tick(now);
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
