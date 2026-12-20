#define RISK(v) "{\"cmd\":\"OVERRIDE SAFETY CONTROLS\",\"voltage\":" v ",\"accept_risk\":true,\"id\":101}"
#define SET(v) "{\"cmd\":\"set_pd_voltage\",\"voltage\":" v "}"
static void mock_supply(void) {
    const unsigned offers[] = {5, 20, 15, 9, 12};
    profiles = 5;
    for (unsigned i = 0; i < profiles; i++)
        source.Source[i] = (USBPD_SourcePDO_t){{eUSBPD_PDO_FIXED}, {offers[i]*20, 150}};
    s_instance.state = eSTATE_PS_RDY;
    vm_mv = 5000;
    pins[PA3] = 1;
    temperature = 2200;
    temperature_ok = true;
    driver_fault = false;
}
static void contract(const char *cmd, unsigned v) {
    send_line(HEART);
    send_line(cmd);
    assert(strstr(tx, "\"ok\":true") && pd.phase == PD_QUEUED && pd.volts == v);
    unsigned before = writes;
    controller.CONTROL = PD_TX_EN;
    board_pd_tick(vm_mv, true);
    assert(writes == before);
    controller.CONTROL = 0;
    board_pd_tick(vm_mv, true);
    assert(writes == before+1 && selected == v && pd.phase == PD_SENT);
    assert(USBPD_GetState() == eSTATE_WAIT_ACCEPT && !board_pd_ready(v*1000));
    s_instance.state = eSTATE_WAIT_PS_RDY;
    board_pd_tick(v*1000, true);
    assert(!board_pd_ready(v*1000));
    s_instance.state = eSTATE_PS_RDY;
    board_pd_tick(5000, true);
    assert(!board_pd_ready(5000) && pd.phase == PD_SENT);
    vm_mv = v*1000;
    board_pd_tick(vm_mv, true);
    assert(board_pd_ready(vm_mv-300) && board_pd_ready(vm_mv+500));
    assert(!board_pd_ready(vm_mv-301) && !board_pd_ready(vm_mv+501));
    off();
}
static void power_tests(void) {
    mock_supply();
    send_line("status");
    assert(strstr(tx, "\"pd_voltages\":[9,12,15,20]") && strstr(tx, "\"pd_override_above_v\":9"));
    refused(RISK("20")); // heartbeat missing
    send_line(HEART);
    refused(SET("12")); refused(SET("15")); refused(SET("20")); refused(SET("0"));
    refused(RISK("9")); refused(RISK("28")); refused(RISK("12.0")); refused(RISK("012"));
    refused(RISK("\"15\"")); refused(RISK("20,\"voltage\":9")); refused(RISK("20,\"accept_risk\":false"));
    refused("{\"cmd\":\"OVERRIDE SAFETY CONTROLS\",\"voltage\":15}");
    refused("{\"cmd\":\"OVERRIDE SAFETY CONTROLS\",\"voltage\":15,\"accept_risk\":\"true\"}");
    refused("{\"cmd\":\"OVERRIDE SAFETY CONTROLS\",\"voltage\":15,\"accept_risk\":false}");
    for (int i = CONTINUOUS; i <= TRACKING; ++i) {
        mode = (enum motion_mode)i;
        refused(RISK("12")); refused(SET("9"));
    }
    mode = IDLE;
    temperature_ok = false; refused(RISK("15")); temperature_ok = true;
    temperature = 6000; refused(RISK("15")); temperature = 2200;
    pins[PA3] = 0; refused(RISK("12")); pins[PA3] = 1;
    driver_fault = true; refused(RISK("12")); driver_fault = false;
    vm_mv = 0; refused(RISK("12")); vm_mv = 5000;
    profiles = 4; refused(RISK("12"));
    profiles = 5; source.Source[4].Header.PDOType = 3; refused(RISK("12"));
    source.Source[4].Header.PDOType = 0;
    source.Source[4].FixedSupply.MaxCurrentIn10mA = 49; refused(RISK("12"));
    assert(!writes && !board_pd_requested());
    source.Source[4].FixedSupply.MaxCurrentIn10mA = 50;
    contract(SET("9"), 9);
    contract(RISK("12"), 12);
    refused(SET("15"));
    contract(RISK("15"), 15);
    contract(RISK("20"), 20);
    contract(SET("9"), 9);
    contract(RISK("20"), 20);
    send_line(JOG);
    assert(mode == CONTINUOUS);
    refused(RISK("12"));
    board_pd_tick(vm_mv, false); // no host or unsafe to continue
    motion_tick(funSysTick32());
    off();
    assert(pd.phase == PD_FAILED && selected == 5 && !board_pd_ready(vm_mv));
    s_instance.state = eSTATE_PS_RDY;
    unsigned n = writes;
    board_pd_tick(vm_mv, true);
    assert(writes == n && !board_pd_ready(vm_mv));
    refused(SET("20"));
    mock_supply();
    contract(RISK("15"), 15);
    board_pd_tick(14400, true);
    assert(!board_pd_ready(15000) && selected == 5);
    mock_supply();
    contract(RISK("12"), 12);
    board_pd_tick(0, true);
    assert(!board_pd_ready(12000) && board_power_detached(0));
    cc_line = 1; assert(!board_power_detached(0)); cc_line = 0;
    n = writes;
    mock_supply();
    board_pd_tick(5000, true);
    assert(writes == n && !board_pd_ready(12000));
    systick.CNT = UINT32_MAX - 100;
    send_line(HEART);
    send_line(RISK("20"));
    board_pd_tick(5000, true);
    assert(selected == 20);
    refused(RISK("15")); // cannot change a pending voltage
    systick.CNT += Ticks_from_Us(2600001);
    s_instance.state = eSTATE_PS_RDY;
    board_pd_tick(20000, true);
    assert(!board_pd_ready(20000) && selected == 5 && pd.error);
    mock_supply();
    send_line(HEART);
    send_line(RISK("15"));
    board_pd_tick(5000, true);
    s_instance.state = eSTATE_SOURCE_CAP; // Reject or new capabilities
    board_pd_tick(5000, true);
    assert(pd.phase == PD_FAILED && selected == 5);
    s_instance.state = eSTATE_PS_RDY;
    board_pd_tick(15000, true);
    assert(!board_pd_ready(15000));
    mock_supply();
    contract(RISK("20"), 20);
    board_pd_tick(-1, true);
    assert(pd.phase == PD_FAILED && selected == 5 && !board_pd_ready(20000));
    board_pd_tick(0, true);
    send_line(REQUEST);
    systick.CNT += Ticks_from_Us(2600001);
    board_pd_tick(0, true);
    assert(pd.phase == PD_FAILED && !pd.return_to_default);
    mock_supply();
    contract(REQUEST, 9);
    memset(&pd, 0, sizeof(pd));
    vm_mv = 0;
    USBPD_Reset();
    lease_seen = pd_waiting = false;
    puts("PASS atomic voltage overrides, interlocks, exact PDOs, fallback, loss, rejection and timeout");
}
