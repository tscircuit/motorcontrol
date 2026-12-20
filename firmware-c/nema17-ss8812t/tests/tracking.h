#define BEGIN_TRACK "{\"cmd\":\"start\",\"mode\":\"tracking\",\"target_full_steps\":0,\"kp\":16,\"ki\":0.3,\"kd\":0.08,\"speed_sps\":150,\"acceleration_sps2\":1200}"
#define UPDATE(x) "{\"cmd\":\"track\",\"target_full_steps\":" x "}"
static void advance_ms(unsigned ms) {
    for (unsigned i=0; i<ms*10; i++) {
        if (!(i%2000)) send_line(HEART);
        int before=position, velocity=tracking.rate;
        systick.CNT+=Ticks_from_Us(100);
        motion_tick(funSysTick32());
        assert(mode==TRACKING);
        assert(position-before<=1 && before-position<=1);
        assert(tracking.rate<=600000 && tracking.rate>=-600000);
        assert(tracking.rate-velocity<=4800 && velocity-tracking.rate<=4800);
    }
}
static void refused(const char *cmd) {
    send_line(cmd);
    assert(strstr(tx,"\"ok\":false"));
}
static void test_tracking(void) {
    struct tracker small = {.goal=1,.kp=100,.ki=300,.accel=4800,.max_rate=600000};
    for(int i=0;i<100;i++) feedback(&small,0);
    assert(small.integral==30000 && small.rate>100);
    struct tracker full = {.goal=400000,.kp=64000,.ki=64000,.kd=1000,.max_rate=800000,.accel=16000};
    for(int i=0;i<1000;i++) feedback(&full,-400000);
    assert(full.integral==0 && full.rate==800000);
    vm_mv=9000;
    temperature=2300;
    temperature_ok=true;
    pins[PA3]=1;
    position=0;
    lease_seen=false;
    refused(BEGIN_TRACK);
    systick.CNT=(UINT64_C(1)<<32)-Ticks_from_Us(90000);
    send_line(HEART);
    refused("{\"cmd\":\"start\",\"mode\":\"tracking\",\"target_full_steps\":1,\"kp\":-1}");
    refused("{\"cmd\":\"start\",\"mode\":\"tracking\",\"target_full_steps\":1,\"kd\":1.1}");
    refused("{\"cmd\":\"start\",\"mode\":\"tracking\",\"target_full_steps\":1,\"defer\":true}");
    refused(UPDATE("1"));
    off();
    send_line(BEGIN_TRACK);
    assert(mode==TRACKING && tracking_idle() && !pins[EN]);
    assert(tracking.kp==16000 && tracking.ki==300 && tracking.kd==80);
    send_line(UPDATE("50.25"));
    assert(tracking.goal==201 && pins[EN]);
    advance_ms(90);
    int v=tracking.rate;
    assert(v>0 && position>0);
    send_line(UPDATE("60"));
    assert(tracking.rate==v && tracking.goal==240);
    refused("{\"cmd\":\"track\",\"target_full_steps\":1,\"target_full_steps\":2}");
    refused(UPDATE("0.123"));
    refused(UPDATE("100000.25"));
    refused(UPDATE("\"1\""));
    refused(UPDATE("0.0001"));
    refused(JOG);
    assert(tracking.goal==240);
    // Stream 100 Hz setpoints. No intermediate stop or restart.
    for(int i=0;i<20;i++){
        char msg[100];
        snprintf(msg,sizeof msg,UPDATE("%d"),61+i);
        send_line(msg);
        advance_ms(10);
        assert(tracking.rate>0 && pins[EN]);
    }
    v=tracking.rate;
    send_line(UPDATE("-12.75"));
    assert(tracking.rate==v);
    advance_ms(1500);
    assert(position==-51 && tracking.rate==0 && pins[EN]);
    send_line("status");
    assert(strstr(tx,"\"motion_mode\":\"tracking\"") && strstr(tx,"\"target_full_steps\":-12.750"));
    assert(strstr(tx,"\"tracking_supported\":true"));
    advance_ms(2000);
    assert(tracking_idle() && !pins[EN]);
    send_line(UPDATE("-12.75"));
    assert(!pins[EN]);
    send_line(UPDATE("-12.5"));
    advance_ms(500);
    assert(position==-50 && pins[EN]);
    send_line("{\"cmd\":\"stop\"}");
    off();
    refused(UPDATE("123"));
    send_line(HEART);
    send_line(BEGIN_TRACK);
    systick.CNT+=Ticks_from_Us(1500001);
    motion_tick(funSysTick32());
    off();
    send_line(HEART);
    send_line(BEGIN_TRACK);
    vm_mv=0;
    motion_tick(funSysTick32());
    off();
    vm_mv=9000;
    send_line(BEGIN_TRACK);
    temperature=7500;
    motion_tick(funSysTick32());
    off();
    temperature=2300;
    send_line(BEGIN_TRACK);
    pins[PA3]=0;
    motion_tick(funSysTick32());
    off();
    pins[PA3]=1;
    position=0;
    puts("PASS tracking retarget, reversal, bounds, wrap, convergence, idle release, wake and trips");
}
