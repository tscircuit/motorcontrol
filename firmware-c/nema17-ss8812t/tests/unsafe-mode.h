static uint32_t saved_page[MODE_WORDS];
static unsigned flash_writes;
static bool tear, write_protected;
const volatile uint32_t *board_mode_page(void) { return saved_page; }
bool board_write_mode(const uint32_t *record)
{
    off();
    ++flash_writes;
    if (write_protected) return false;
    memset(saved_page, 0xff, sizeof(saved_page));
    if (record) memcpy(saved_page, record, sizeof(saved_page) - (tear ? 4 : 0));
    return true; // Even a reported success needs read-back.
}

#define SAVE_ON "{\"cmd\":\"set_unsafe_mode\",\"enabled\":true,\"accept_risk\":true,\"id\":81}"
#define SAVE_OFF "{\"cmd\":\"set_unsafe_mode\",\"enabled\":false,\"id\":82}"
#define SAVED_REQUEST "{\"cmd\":\"OVERRIDE SAFETY CONTROLS\",\"voltage\":12,\"accept_risk\":true,\"use_saved_mode\":true}"

static void mode_tests(void)
{
    memset(saved_page, 0xff, sizeof(saved_page));
    load_unsafe_mode();
    assert(!unsafe_mode);
    mock_supply();
    unsigned before = writes;
    refused(SAVE_ON); // heartbeat required
    send_line(HEART);
    refused(SAVED_REQUEST);
    refused("{\"cmd\":\"set_unsafe_mode\",\"enabled\":true}");
    refused("{\"cmd\":\"set_unsafe_mode\",\"enabled\":true,\"accept_risk\":\"true\"}");
    refused("{\"cmd\":\"set_unsafe_mode\",\"enabled\":true,\"accept_risk\":false}");
    refused("{\"cmd\":\"set_unsafe_mode\",\"enabled\":true,\"enabled\":false,\"accept_risk\":true}");
    refused("{\"cmd\":\"set_unsafe_mode\",\"enabled\":false,\"voltage\":9}");
    refused("{\"cmd\":\"set_unsafe_mode\",\"enabled\":\"false\"}");
    for (int i = CONTINUOUS; i <= TRACKING; ++i) {
        mode = (enum motion_mode)i;
        refused(SAVE_ON);
        refused(SAVE_OFF);
    }
    mode = IDLE;
    temperature_ok = false; refused(SAVE_ON); temperature_ok = true;
    pins[PA3] = 0; refused(SAVE_ON); pins[PA3] = 1;
    assert(!flash_writes && !unsafe_mode);
    tear = true;
    refused(SAVE_ON);
    load_unsafe_mode();
    assert(!unsafe_mode);
    tear = false;
    USBPD_Reset();
    vm_mv = 0;
    send_line(SAVE_ON);
    assert(strstr(tx, "\"ok\":true") && unsafe_mode);
    send_line(SAVE_ON);
    assert(flash_writes == 2 && writes == before); // idempotent, no PD side effects
    // A cold start loads approval without requesting a voltage or energizing the bridge.
    unsafe_mode = lease_seen = false;
    load_unsafe_mode();
    send_line("status");
    assert(strstr(tx, "\"persistent_unsafe_mode_supported\":true") && strstr(tx, "\"unsafe_mode\":true"));
    assert(!board_pd_requested() && !board_pd_ready(vm_mv));
    off();
    chip_id.UID1++;
    load_unsafe_mode();
    assert(!unsafe_mode);
    chip_id.UID1--;
    load_unsafe_mode();
    mock_supply();
    refused(SAVED_REQUEST); // permission is not a heartbeat
    send_line(HEART);
    refused(SET("20"));
    refused("{\"cmd\":\"OVERRIDE SAFETY CONTROLS\",\"voltage\":12,\"use_saved_mode\":true}");
    refused("{\"cmd\":\"OVERRIDE SAFETY CONTROLS\",\"voltage\":12,\"accept_risk\":true,\"use_saved_mode\":false}");
    assert(writes == before && unsafe_mode);
    contract(SAVED_REQUEST, 12);
    systick.CNT += Ticks_from_Us(1500001);
    motion_tick(funSysTick32());
    board_pd_tick(vm_mv, heartbeat_current(funSysTick32()));
    assert(!board_pd_ready(vm_mv) && unsafe_mode && selected == 5);
    board_pd_tick(0, false);
    mock_supply();
    before = writes;
    board_pd_tick(5000, true);
    assert(writes == before && unsafe_mode && !board_pd_ready(5000));
    contract(SET("9"), 9);
    assert(unsafe_mode && flash_writes == 2);
    contract(SAVED_REQUEST, 12);
    write_protected = true;
    refused(SAVE_OFF);
    assert(unsafe_mode && !board_pd_ready(vm_mv));
    write_protected = false;
    send_line(SAVE_OFF);
    assert(strstr(tx, "\"ok\":true") && !unsafe_mode);
    send_line(SAVE_OFF);
    assert(flash_writes == 4);
    board_pd_tick(vm_mv, true);
    assert(selected == 5);
    unsafe_mode = true;
    load_unsafe_mode();
    assert(!unsafe_mode && !board_pd_ready(vm_mv));
    mock_supply();
    refused(SAVED_REQUEST);
    off();
    memset(&pd, 0, sizeof(pd));
    USBPD_Reset();
    vm_mv = 0;
    lease_seen = pd_waiting = false;
    puts("PASS board-local unsafe mode, reboot, stale heartbeat, failed writes and explicit revocation");
}
