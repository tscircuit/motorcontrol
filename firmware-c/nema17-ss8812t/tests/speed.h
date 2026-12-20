#define AT_SPEED(res, val, dir) "{\"cmd\":\"jog\",\"direction\":" dir ",\"resolution\":\"" res "\",\"speed_sps\":" val ",\"acceleration_sps2\":4000}"
#define FAST AT_SPEED("full", "2666.666666666667", "1")
#define STOP_NOW "{\"cmd\":\"stop\"}"

static void timer_irq(void) {
    systick.CNT += CLOCK_PERIOD;
    if (TIM2->CTLR1 & TIM_CEN) {
        TIM2->INTFR = TIM_UIF;
        TIM2_IRQHandler();
        assert(!TIM2->INTFR);
    }
}

static void test_probe(void) {
    assert(CLOCK_PERIOD == 1500);
    systick.CNT = (UINT64_C(1)<<32)-1000;
    unsigned old = gpio.BSHR;
    rate_x3 = MAX_RATE_X3;
    clock_start(CLOCK_PROBE);
    for (unsigned i=0;i<1000;i++) timer_irq();
    assert(clock_state == CLOCK_OFF && clock_probe_ok());
    assert(position==0 && gpio.BSHR==old && probe_cycles==1440000);
    off();
    probe_cycles+=Ticks_from_Us(400);
    assert(!clock_probe_ok());
    probe_cycles-=Ticks_from_Us(400);
    clock_ok=clock_probe_ok();
    USBFSCTX.USBFS_DevConfig = 1;
    puts("PASS timer probe with outputs inactive and SysTick wrap");
}

// Run the actual IRQ path. Foreground checks once per ms, including ramps.
static void run_ms(unsigned ms) {
    for (unsigned i=0;i<ms;i++) {
        if (!(i%400)) send_line(HEART);
        motion_tick(funSysTick32());
        for (int j=0;j<32;j++) timer_irq();
    }
    motion_tick(funSysTick32());
}

static void test_motion_reports(void) {
    unsigned trips=supervision_trips;
    send_line(HEART);
    send_line(FAST);
    run_ms(800);
    assert(clock_state==CLOCK_RUN && speed==MAX_RATE);
    int initial=position;
    for (int i=0;i<40;i++) {
        // Alternate periodic reports and dashboard polls with acknowledgements.
        formatted_bytes=0;
        if (i%2) send_line("{\"cmd\":\"status\",\"id\":1234}");
        else send_line("status");
        assert(formatted_bytes<128 && tx_length==strlen(tx));
        assert(strstr(tx,"\"motion_mode\":\"continuous\"") && strstr(tx,"\"motor_enabled\":true"));
        assert(strstr(tx,"\"max_speed_rpm\":800") && strstr(tx,"\"pd_voltages\":[9,12,15,20]"));
        const char *end=strchr(tx,'\n');
        assert(end && !memcmp(end+1-capabilities_len,capabilities,capabilities_len));
        if (i%2) assert(strstr(end+1,"\"type\":\"ack\",\"id\":1234,\"ok\":true"));
        else assert(!end[1]);
        // A transient setup/busy failure must not skip the refused packet.
        while (tx_offset<tx_length) {
            unsigned offset=tx_offset, count=tx_length-offset;
            if (count>63) count=63;
            endpoint_result=-2;
            transmit();
            assert(tx_offset==offset);
            endpoint_result=0;
            transmit();
            assert(tx_offset==offset+count && !memcmp(endpoint,tx+offset,count));
        }
        run_ms(25);
    }
    assert(position-initial>=10666 && position-initial<=10667);
    assert(supervision_trips==trips && max_service_ticks==Ticks_from_Us(1000));
    send_line("{\"cmd\":\"driver_status\",\"id\":1}");
    assert(strstr(tx,"\"max_motion_gap_us\":1000") && strstr(tx,"\"supervision_trips\":"));
    send_line(STOP_NOW);
    off();
    puts("PASS telemetry under motion, bounded formatter use and USB packet retry");
}

static void test_speed(void) {
    send_line(HEART);
    send_line("status");
    assert(strstr(tx,"\"max_speed_rpm\":800") && strstr(tx,"\"max_speed_sps\":10666.667"));
    clock_ok=false;
    refused(FAST);
    off();
    clock_ok=true;
    refused(AT_SPEED("full","2666.668","1"));
    refused(AT_SPEED("half","5333.334","1"));
    refused(AT_SPEED("quarter","10666.668","1"));
    refused(AT_SPEED("full","10666","1"));
    refused(AT_SPEED("full","50000000","1"));
    refused(AT_SPEED("full","-1","1"));
    const char *requests[]={FAST,AT_SPEED("half","5333.333333333334","1"),
        AT_SPEED("quarter","10666.666666666668","1")};
    for (unsigned i=0;i<3;i++) {
        position=0;
        systick.CNT=(UINT64_C(2)<<32)-Ticks_from_Us(100000);
        send_line(HEART);
        send_line(requests[i]);
        assert(mode==CONTINUOUS && speed==16000 && target==MAX_RATE);
        run_ms(100);
        assert(speed>16000 && speed<MAX_RATE);
        run_ms(2700);
        assert(speed==MAX_RATE && rate_x3==MAX_RATE_X3);
        int before=position;
        run_ms(3000);
        // 40 revolutions at 200 full steps and four phases per step.
        assert(position-before==32000);
        // A continuous move may not rely on foreground polling to end.
        send_line("{\"cmd\":\"decelerate\"}");
        run_ms(2800);
        off();
        assert(clock_state==CLOCK_OFF && !TIM2->CTLR1);
    }
    position=0;
    send_line(FAST);
    run_ms(800);
    int before=position;
    send_line(AT_SPEED("full","2666.667","-1"));
    run_ms(200);
    assert(direction==1 && position>before && speed<MAX_RATE);
    run_ms(600);
    assert(direction==-1 && speed<MAX_RATE);
    run_ms(800);
    before=position;
    run_ms(300);
    assert(before-position==3200);
    send_line(STOP_NOW);
    off();
    before=position;
    run_ms(100);
    assert(position==before);
    position=0;
    send_line("{\"cmd\":\"start\",\"mode\":\"steps\",\"resolution\":\"full\",\"direction\":-1,\"steps\":5000,\"speed_sps\":2666.667,\"acceleration_sps2\":4000,\"hold_position\":true}");
    assert(mode==FINITE);
    run_ms(1000);
    assert(speed==MAX_RATE && position<0 && position>-20000);
    run_ms(2300);
    assert(mode==HOLDING && position==-20000 && !TIM2->CTLR1 && pins[EN]);
    send_line(STOP_NOW);
    off();
    test_motion_reports();
    // Loss of supervision, USB or a healthy bridge stops output inside the IRQ.
    for (int i=0;i<5;i++) {
        position=0;
        send_line(HEART);
        send_line(FAST);
        run_ms(750);
        unsigned trips=supervision_trips;
        if (i==0) pins[PA3]=0;
        if (i==1) USBFSCTX.USBFS_DevConfig=0;
        if (i==2) lease_at=funSysTick32()-Ticks_from_Us(LEASE_US);
        if (i==3) service_at=funSysTick32()-Ticks_from_Us(5000);
        if (i==4) position=INT32_MAX;
        before=position;
        for (int j=0;j<8;j++) timer_irq();
        assert(supervision_trips==trips+(i>=1 && i<=3));
        assert(position==before && !pins[EN] && !pins[WAKE] && !TIM2->CTLR1);
        motion_tick(funSysTick32());
        off();
        pins[PA3]=1;
        USBFSCTX.USBFS_DevConfig=1;
    }
    position=0;
    puts("PASS 800 RPM at all resolutions, speed bounds, ramp, reversal, stop, finite hold and IRQ interlocks");
}
