#include "ch32fun.h"
#include "board_io.h"

#define USBPD_IMPLEMENTATION
#include "../nema8/vendor/ch32fun/examples_x035/usbpd_sink/usbpd.h"
#include "pd.h"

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
