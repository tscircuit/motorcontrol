#pragma once

// Included after the pinned ch32fun USB-PD sink, or its host-test transport.
// Only a fresh, explicit request can leave the default 5 V contract.
enum pd_phase { PD_OFF, PD_QUEUED, PD_SENT, PD_VERIFIED, PD_FAILED };
static struct {
    enum pd_phase phase;
    unsigned volts;
    unsigned power_mw;
    uint32_t since;
    const char *error;
    bool return_to_default;
} pd;

unsigned board_pd_requested(void) { return pd.volts; }
unsigned board_pd_power_mw(void) { return pd.phase == PD_VERIFIED ? pd.power_mw : 0; }
const char *board_pd_error(void) { return pd.error; }
unsigned board_pd_state(void) { return USBPD_GetState(); }
unsigned board_pd_source_profiles(void) { return USBPD_GetCapabilities(NULL); }

bool board_power_detached(int mv)
{
    return mv >= 0 && mv < 1000 && USBPD_GetState() == eSTATE_IDLE &&
           !board_pd_source_profiles() && GetActiveCCLine() == eUSBPD_CCNONE;
}

// USB-PD source position is not a voltage. Never substitute a nearby PDO,
// a variable supply or a PPS range that happens to include the target.
static int fixed_pdo(unsigned volts)
{
    USBPD_SPR_CapabilitiesMessage_t *caps;
    size_t count = USBPD_GetCapabilities(&caps);
    for (size_t i = 0; i < count; ++i) {
        const USBPD_SourcePDO_t *p = &caps->Source[i];
        if (p->Header.PDOType == eUSBPD_PDO_FIXED &&
            p->FixedSupply.VoltageIn50mV == volts * 20 &&
            p->FixedSupply.MaxCurrentIn10mA >= 50) return (int)i;
    }
    return -1;
}

static const char no_pdo[] = "PWR supply lacks the requested fixed USB-PD profile (500 mA minimum)";

const char *board_pd_request(unsigned volts, int mv)
{
    if (volts != 9 && volts != 12 && volts != 15 && volts != 20) return "Choose 9, 12, 15 or 20 V";
    if (pd.phase == PD_SENT || pd.phase == PD_QUEUED || pd.return_to_default)
        return "Wait for the current USB-PD request to finish";
    // Never queue an override for a charger someone might plug in later.
    if (volts > 9) {
        if (mv < 3500 || mv > 20500 || USBPD_GetState() != eSTATE_PS_RDY)
            return "Connect a USB-PD supply to PWR and wait for negotiation";
        if (fixed_pdo(volts) < 0) return no_pdo;
    }
    pd.volts = volts;
    pd.since = funSysTick32();
    pd.phase = PD_QUEUED;
    pd.error = NULL;
    return NULL;
}

static bool in_window(int mv)
{
    // Existing pre-fuse VBUS tolerance. This does not measure downstream VM.
    int nominal = (int)pd.volts * 1000;
    return mv >= nominal - 300 && mv <= nominal + 500;
}

bool board_pd_ready(int mv)
{
    return pd.phase == PD_VERIFIED && USBPD_GetState() == eSTATE_PS_RDY && in_window(mv);
}

static void pd_fail(const char *reason)
{
    pd.error = reason;
    pd.phase = PD_FAILED;
    pd.return_to_default = true;
}

void board_pd_cancel_high(void)
{
    if (pd.volts > 9 && pd.phase != PD_FAILED)
        pd_fail("Unsafe mode disabled. Select 9 V to resume");
}

// Keep source capabilities and PDO position consistent across the write.
// Do not wait on an in-progress GoodCRC with interrupts masked.
static void send_voltage(unsigned volts)
{
    NVIC_DisableIRQ(USBPD_IRQn);
    if (USBPD_GetState() == eSTATE_PS_RDY && !(USBPD->CONTROL & PD_TX_EN)) {
        int index = fixed_pdo(volts);
        if (volts == 5) pd.return_to_default = false;
        if (index < 0) {
            if (volts != 5) pd_fail(no_pdo);
        } else {
            s_instance.state = eSTATE_WAIT_ACCEPT;
            USBPD_SPR_CapabilitiesMessage_t *caps;
            USBPD_GetCapabilities(&caps);
            // The pinned sink requests the advertised current of this fixed PDO.
            unsigned mw = volts * caps->Source[index].FixedSupply.MaxCurrentIn10mA * 10u;
            if (USBPD_SelectPDO(index, 0) == eUSBPD_OK) {
                if (volts != 5) {
                    pd.power_mw = mw;
                    pd.phase = PD_SENT;
                }
            } else {
                s_instance.state = eSTATE_PS_RDY;
                if (volts != 5) pd_fail("USB-PD request failed");
            }
        }
    }
    NVIC_EnableIRQ(USBPD_IRQn);
}

void board_pd_tick(int mv, bool allow_high)
{
    if (mv < 0 && pd.phase != PD_OFF && pd.phase != PD_FAILED)
        pd_fail("PWR voltage sensor fault");
    if (mv >= 0 && mv < 3500) {
        if (USBPD_GetState() != eSTATE_IDLE || board_pd_source_profiles()) USBPD_Reset();
        if (pd.phase == PD_SENT || pd.phase == PD_VERIFIED ||
            (pd.phase == PD_QUEUED && pd.volts > 9))
            pd_fail("PWR disconnected");
    }
    if (pd.volts > 9 && pd.phase != PD_FAILED && !allow_high)
        pd_fail("High voltage stopped. Check heartbeat, temperature and driver status");
    if (pd.phase == PD_VERIFIED && !board_pd_ready(mv))
        pd_fail("USB-PD contract or measured PWR voltage lost");
    if ((pd.phase == PD_SENT || (pd.phase == PD_QUEUED && pd.volts > 9)) &&
        (USBPD_GetState() == eSTATE_SOURCE_CAP || USBPD_GetState() == eSTATE_CABLE_DETECT))
        pd_fail("USB-PD request rejected or source changed");
    if ((pd.phase == PD_QUEUED || pd.phase == PD_SENT) &&
        funSysTick32() - pd.since >= Ticks_from_Us(2600000))
        pd_fail(mv < 3500 ? "No USB-PD source on PWR" : "USB-PD voltage verification timed out");

    if (mv >= 0 && mv < 3500) {
        pd.return_to_default = false;
        return;
    }
    if (mv < 0 && !pd.return_to_default) return;
    // The library automatically requests position 1 on Source_Capabilities.
    if (USBPD_GetState() == eSTATE_SOURCE_CAP) {
        if ((USBPD->CONTROL & PD_TX_EN) || fixed_pdo(5) != 0) return;
        pd.return_to_default = false;
    }
    if (USBPD_SinkNegotiate() != eUSBPD_OK) return;
    if (pd.return_to_default) {
        // Best effort only. A charger may keep VBUS high. Motion stays inhibited.
        send_voltage(5);
    } else if (pd.phase == PD_QUEUED) {
        send_voltage(pd.volts);
    } else if (pd.phase == PD_SENT && in_window(mv)) {
        pd.phase = PD_VERIFIED;
    }
}
