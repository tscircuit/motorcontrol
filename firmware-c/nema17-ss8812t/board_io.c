#include "ch32fun.h"
#include "board_io.h"

#define USBPD_IMPLEMENTATION
#include "../nema8/vendor/ch32fun/examples_x035/usbpd_sink/usbpd.h"
static unsigned requested;
static bool sent;
static bool accepted;
static const char *pd_error;
static uint32_t requested_at;
static uint32_t last_pd_tick;

void board_led(uint8_t r, uint8_t g, uint8_t b)
{
    funDigitalWrite(PA0, !r);
    funDigitalWrite(PA1, !g);
    funDigitalWrite(PA2, !b);
}

// PA7 is TIM3_CH2 with the default remap. TIM1 remains dedicated to VREF.
void board_buzzer(unsigned hz)
{
    if (!hz) {
        funDigitalWrite(PA7, 0);
        funPinMode(PA7, GPIO_CFGLR_OUT_10Mhz_PP);
        TIM3->CCER = 0;
        TIM3->CTLR1 = 0;
        return;
    }
    // A 6 MHz timer tick fits the full 100–10000 Hz range in 16 bits.
    const unsigned period = (6000000u + hz / 2) / hz;
    TIM3->CTLR1 = 0;
    TIM3->PSC = 7;
    TIM3->ATRLR = period - 1;
    TIM3->CH2CVR = period / 2;
    TIM3->CHCTLR1 = TIM_OC2M_2 | TIM_OC2M_1 | TIM_OC2PE; // PWM mode 1
    TIM3->SWEVGR = TIM_UG;
    TIM3->CCER = TIM_CC2E;
    funPinMode(PA7, GPIO_CFGLR_OUT_10Mhz_AF_PP);
    TIM3->CTLR1 = TIM_CEN;
}

bool board_buzzer_level(void) { return funDigitalRead(PA7) != 0; }

void board_io_init(void)
{
    board_led(0, 0, 0);
    funPinMode(PA0, GPIO_CFGLR_OUT_10Mhz_PP);
    funPinMode(PA1, GPIO_CFGLR_OUT_10Mhz_PP);
    funPinMode(PA2, GPIO_CFGLR_OUT_10Mhz_PP);
    RCC->APB1PCENR |= RCC_TIM3EN;
    AFIO->PCFR1 &= ~AFIO_PCFR1_TIM3_REMAP;
    board_buzzer(0);
    funPinMode(PA4, GPIO_CFGLR_IN_ANALOG);
    funPinMode(PA5, GPIO_CFGLR_IN_ANALOG);
    funPinMode(PA6, GPIO_CFGLR_IN_ANALOG);
    funPinMode(PB0, GPIO_CFGLR_IN_ANALOG);
    RCC->APB2PCENR |= RCC_ADC1EN;
    ADC1->CTLR3 = (ADC1->CTLR3 & ~ADC_CTLR3_CLK_DIV) | ADC_CTLR3_CLK_DIV_3;
    ADC1->SAMPTR2 = (7u << 18) | (7u << 24);
    ADC1->CTLR2 = ADC_ADON | ADC_EXTSEL;
    USBPD_Init(eUSBPD_VCC_3V3);
    // This board provides its own Rd resistors. Match WCH's floating GPIO
    // configuration and low attach comparator threshold for sink detection.
    funPinMode(PC14, GPIO_CFGLR_IN_FLOAT);
    funPinMode(PC15, GPIO_CFGLR_IN_FLOAT);
    USBPD->PORT_CC1 = (USBPD->PORT_CC1 & ~CC_CMP_MASK) | CC_CMP_22;
    USBPD->PORT_CC2 = (USBPD->PORT_CC2 & ~CC_CMP_MASK) | CC_CMP_22;
}


static int sample_adc(unsigned channel)
{
    ADC1->RSQR3 = channel;
    int total = 0;
    for (int i = 0; i < 5; ++i) {
        ADC1->CTLR2 |= ADC_SWSTART;
        uint32_t start = funSysTick32();
        while (!(ADC1->STATR & ADC_EOC))
            if (funSysTick32() - start > Ticks_from_Us(100)) return -1;
        int value = ADC1->RDATAR & 4095u;
        if (i) total += value;
    }
    return (total + 2) / 4;
}

int board_vm_mv(void)
{
    // Pre-fuse PWR VBUS through 100k/10k divider. This cannot detect an open fuse.
    int raw = sample_adc(8);
    return raw < 0 ? -1 : (raw * 36300 + 2047) / 4095;
}

bool board_temperature(int *centic)
{
    // NTC 10k B3950 to ground with 10k pull-up, from -40 to 125 C every 5 C.
    static const int lut[] = {3996, 3955, 3900, 3830, 3740, 3629, 3495, 3337, 3156, 2955, 2738, 2510, 2278, 2048, 1825, 1614, 1419, 1241, 1081, 940, 815, 707, 613, 532, 462, 401, 350, 305, 267, 234, 206, 181, 160, 142};
    int raw = sample_adc(6);
    if (raw > lut[0]) return false;
    for (unsigned i = 1; i < sizeof(lut)/sizeof(lut[0]); ++i) {
        if (raw >= lut[i]) {
            *centic = -4000 + ((int)i-1)*500 + (lut[i-1]-raw)*500/(lut[i-1]-lut[i]);
            return true;
        }
    }
    return false;
}

bool board_pd_request(unsigned volts)
{
    if (volts != 9) return false;
    requested = volts;
    sent = accepted = false;
    pd_error = NULL;
    requested_at = SysTick->CNT;
    return true;
}

unsigned board_pd_requested(void) { return requested; }
const char *board_pd_error(void) { return pd_error; }
unsigned board_pd_state(void) { return USBPD_GetState(); }
unsigned board_pd_source_profiles(void) { return USBPD_GetCapabilities(NULL); }

bool board_power_detached(int vm_mv)
{
    // Check both CC lines as well as the
    // divider and negotiation state before entering the ROM bootloader.
    return vm_mv >= 0 && vm_mv < 1000 && !accepted && USBPD_GetState() == eSTATE_IDLE &&
           !board_pd_source_profiles() && GetActiveCCLine() == eUSBPD_CCNONE;
}

bool board_pd_ready(int vm_mv)
{
    // Measure the upstream supply before the series diode.
    return accepted && vm_mv >= (int)requested * 1000 - 300 &&
           vm_mv <= (int)requested * 1000 + 500;
}

void board_pd_tick(int vm_mv)
{
    uint32_t now = SysTick->CNT;
    if ((uint32_t)(now - last_pd_tick) < Ticks_from_Us(2000)) return;
    last_pd_tick = now;
    if (vm_mv < 3500 && (sent || accepted)) {
        USBPD_Reset();
        sent = accepted = false;
        pd_error = "PWR disconnected";
    }
    // Listen for a source even if the ADC sees no power. Keep a higher-voltage
    // request gated on a healthy default VBUS path at the PWR connector.
    if (USBPD_SinkNegotiate() == eUSBPD_OK && vm_mv >= 3500 && requested && !pd_error) {
        if (sent) {
            accepted = true;
        } else if (!(USBPD->CONTROL & PD_TX_EN)) {
            USBPD_SPR_CapabilitiesMessage_t *caps;
            size_t count = USBPD_GetCapabilities(&caps);
            pd_error = "PWR supply does not offer the selected USB-PD voltage";
            for (unsigned index = 0; index < count; ++index) {
                const USBPD_SourcePDO_t *pdo = &caps->Source[index];
                if (pdo->Header.PDOType != eUSBPD_PDO_FIXED ||
                    pdo->FixedSupply.VoltageIn50mV != requested * 20 ||
                    pdo->FixedSupply.MaxCurrentIn10mA < 50) continue;
                // Wait for a new Accept/PS_RDY rather than accepting the initial 5 V contract.
                s_instance.state = eSTATE_WAIT_ACCEPT;
                if (USBPD_SelectPDO(index, 0) == eUSBPD_OK) {
                    sent = true;
                    pd_error = NULL;
                }
                break;
            }
        }
    }
    if (requested && !pd_error && !board_pd_ready(vm_mv) &&
        (uint32_t)(now - requested_at) > Ticks_from_Us(4500000)) {
        pd_error = vm_mv >= 3500 ? "USB-PD contract or motor rail voltage could not be verified" :
                   board_pd_source_profiles() ? "USB-PD source detected but PWR voltage is missing on the motor rail" :
                   "No USB-PD source or motor voltage detected on PWR";
    }
}
