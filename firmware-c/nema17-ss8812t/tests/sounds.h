#define REQUEST "{\"cmd\":\"set_pd_voltage\",\"voltage\":9}"
#define SONG "{\"cmd\":\"play_song\",\"hex\":\"b80164000000140070036400\"}"
static void check_hz(uint32_t start, unsigned ms, unsigned hz)
{
    systick.CNT = start + Ticks_from_Us(ms * 1000u);
    buzzer_tick(funSysTick32());
    assert(pwm == hz && frequency == hz);
    off();
}
static void sound_tests(void)
{
    temperature_ok = true;
    temperature = 2200;
    uint32_t start = UINT32_MAX - Ticks_from_Us(3000000);
    check_hz(start, 0, 0);
    assert(!pd_alarm_active);
    send_line(REQUEST);
    check_hz(start, 2699, 0);
    start += Ticks_from_Us(2700000);
    for (unsigned i=0; i<4000; ++i) {
        unsigned t = i%2000;
        unsigned expected = (t<150 || (230<=t && t<380)) ? 220 : (460<=t && t<710) ? 330 : 0;
        check_hz(start,i,expected);
        assert(pd_alarm_active && pd_fault==PD_MISSING);
        if (i==250) {
            send_line(SONG);
            assert(!song_length && strstr(tx,"\"ok\":false"));
            send_line("{\"cmd\":\"stop\"}");
            assert(pwm==220);
        }
    }
    check_hz(start,4000,0);
    assert(!pd_alarm_active);
    send_line(REQUEST);
    check_hz(start,6700,0);
    assert(!pd_alarm_active);
    check_hz(start,7000,0);
    // Simulate several wraps. No periodic restart of an expired fault.
    for (unsigned i=0; i<200; ++i) check_hz(start,8000+1000*i,0);
    start=funSysTick32();
    vm_mv=5000;
    for (unsigned i=0; i<4000; ++i) {
        unsigned t=i%2000;
        check_hz(start,i,t<220 ? 440 : (t>=280 && t<600) ? 294 : 0);
        assert(pd_alarm_active && pd_fault==PD_NEGOTIATION);
    }
    check_hz(start,4000,0);
    assert(!pd_alarm_active);
    vm_mv=9000;
    pd.phase=PD_VERIFIED;
    s_instance.state=eSTATE_PS_RDY;
    check_hz(start,4010,0);
    assert(pd_fault==PD_OK);
    vm_mv=0;
    check_hz(start,4020,220);
    vm_mv=9000;
    check_hz(start,4021,0);
    vm_mv=0;
    check_hz(start,4030,220);
    temperature=6500;
    check_hz(start,4040,2731);
    check_hz(start,4220,0);
    check_hz(start,5040,2731);
    temperature=6300;
    check_hz(start,5050,2731);
    temperature=6299;
    vm_mv=9000;
    check_hz(start,5060,0);
    temperature_ok=false;
    check_hz(start,5070,2731);
    send_line("{\"cmd\":\"stop_song\"}");
    assert(pwm==2731);
    temperature_ok=true;
    check_hz(start,5080,0);
    start=UINT32_MAX-100;
    check_hz(start,0,0);
    send_line(SONG);
    assert(song_length==3 && pwm==440);
    send_line("{\"cmd\":\"play_song\",\"hex\":\"01000100\"}");
    assert(strstr(tx,"\"ok\":false") && song_length==3);
    check_hz(start,100,0);
    check_hz(start,120,880);
    check_hz(start,220,0);
    assert(!song_length);
    send_line(SONG);
    send_line("{\"cmd\":\"stop_song\"}");
    assert(!song_length && !pwm);
    send_line(SONG);
    temperature_ok=false;
    check_hz(start,225,2731);
    assert(!song_length);
    temperature_ok=true;
    check_hz(start,226,0);
    send_line(SONG);
    vm_mv=0;
    check_hz(start,230,220);
    assert(!song_length);
    memset(&pd, 0, sizeof(pd));
    USBPD_Reset();
    check_hz(start,235,0);
    assert(!pd_alarm_active);
    puts("PASS exact PD melody timing, timeout, retries, wrap, recovery, thermal priority and byte songs");
}
