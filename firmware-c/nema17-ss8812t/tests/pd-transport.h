// Minimal stand-in for ch32fun. Exercise the same policy as the physical board.
enum { eSTATE_IDLE, eSTATE_CABLE_DETECT, eSTATE_SOURCE_CAP, eSTATE_WAIT_ACCEPT,
       eSTATE_WAIT_PS_RDY, eSTATE_PS_RDY, eUSBPD_PDO_FIXED = 0, eUSBPD_OK = 0,
       eUSBPD_CCNONE = 0, PD_TX_EN = 1 };
typedef struct {
    struct { unsigned PDOType; } Header;
    struct { unsigned VoltageIn50mV, MaxCurrentIn10mA; } FixedSupply;
} USBPD_SourcePDO_t;
typedef struct { USBPD_SourcePDO_t Source[7]; } USBPD_SPR_CapabilitiesMessage_t;
static USBPD_SPR_CapabilitiesMessage_t source;
static struct { unsigned state; } s_instance;
static struct { unsigned CONTROL; } controller;
#define USBPD (&controller)
static unsigned profiles, writes, selected;
static int cc_line;
static int GetActiveCCLine(void) { return cc_line; }
static unsigned USBPD_GetState(void) { return s_instance.state; }
static unsigned USBPD_GetCapabilities(USBPD_SPR_CapabilitiesMessage_t **caps) {
    if (caps) *caps = &source;
    return profiles;
}
static void USBPD_Reset(void) { profiles = 0; s_instance.state = eSTATE_IDLE; }
static int USBPD_SelectPDO(unsigned i, unsigned v) {
    assert(i < profiles && v == 0);
    ++writes;
    selected = source.Source[i].FixedSupply.VoltageIn50mV / 20;
    return eUSBPD_OK;
}
static int USBPD_SinkNegotiate(void) {
    if (s_instance.state == eSTATE_SOURCE_CAP) {
        USBPD_SelectPDO(0, 0);
        s_instance.state = eSTATE_WAIT_ACCEPT;
    }
    return s_instance.state == eSTATE_PS_RDY ? eUSBPD_OK : 1;
}
#include "../pd.h"
