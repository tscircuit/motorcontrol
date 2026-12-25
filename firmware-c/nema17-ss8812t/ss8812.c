#include "ch32fun.h"
#include "ss8812.h"

#define EN PB8
#define WAKE PB10
#define FAULT_N PA3
#define PWM_PERIOD 480u
#define PHASE_MASK ((1u<<9)|(1u<<7)|(1u<<6)|(1u<<1)|(1u<<4)|(1u<<3))

// Signed magnitudes 0..3 select off, 38%, 71%, 100%. One electrical
// revolution is four full steps. Switch both phase commands atomically.
static unsigned phase_bits(unsigned index)
{
    static const int8_t wave[16] = {3,3,2,1,0,-1,-2,-3,-3,-3,-2,-1,0,1,2,3};
    int a = wave[index & 15], b = wave[(index + 12) & 15];
    unsigned ai = 3 - (a < 0 ? -a : a), bi = 3 - (b < 0 ? -b : b);
    return ((a > 0) << 9) | ((b > 0) << 7) |
           ((ai & 1) << 6) | (ai & 2) | ((bi & 1) << 4) | ((bi & 2) << 2);
}

void bridge_phase(int position)
{
    unsigned bits = phase_bits((unsigned)position);
    GPIOB->BSHR = bits | ((PHASE_MASK ^ bits) << 16);
}

unsigned bridge_pins(void) { return GPIOB->INDR & (PHASE_MASK | (1u<<8) | (1u<<10)); }

// 100 kHz VREF PWM. Each 5% step is exactly 24 timer ticks. CCR = ARR+1
// holds the reference high. Both channels latch at the next timer update.
void bridge_current(unsigned percent)
{
    unsigned ticks = percent <= 100 ? PWM_PERIOD * percent / 100u : 0;
    TIM1->CH3CVR = TIM1->CH4CVR = ticks;
}

unsigned bridge_peak_ma(void)
{
    // Nominal full-scale trip level, before the phase table. VREF at
    // 100% is 3.3 V / 2, giving 1.65 V / (5 * 0.25 ohm) = 1.32 A.
    return TIM1->CH3CVR * 1320u / PWM_PERIOD;
}

void bridge_off(void)
{
    funDigitalWrite(EN, 0);
    funDigitalWrite(WAKE, 0);
    TIM1->CH3CVR = TIM1->CH4CVR = 0;
    GPIOB->BSHR = (1u<<6)|(1u<<1)|(1u<<4)|(1u<<3);
}

void bridge_init(void)
{
    RCC->APB2PCENR |= RCC_AFIOEN | RCC_TIM1EN;
    bridge_off();
    funPinMode(EN, GPIO_CFGLR_OUT_10Mhz_PP);
    funPinMode(WAKE, GPIO_CFGLR_OUT_10Mhz_PP);
    funPinMode(PB9, GPIO_CFGLR_OUT_10Mhz_PP);
    funPinMode(PB7, GPIO_CFGLR_OUT_10Mhz_PP);
    funPinMode(PB6, GPIO_CFGLR_OUT_10Mhz_PP);
    funPinMode(PB1, GPIO_CFGLR_OUT_10Mhz_PP);
    funPinMode(PB4, GPIO_CFGLR_OUT_10Mhz_PP);
    funPinMode(PB3, GPIO_CFGLR_OUT_10Mhz_PP);
    funDigitalWrite(FAULT_N, 1);
    funPinMode(FAULT_N, GPIO_CFGLR_IN_PUPD);
    // TIM1 remap 2 places CH3, CH4 on PB11, PB12.
    AFIO->PCFR1 = (AFIO->PCFR1 & ~AFIO_PCFR1_TIM1_REMAP) | AFIO_PCFR1_TIM1_REMAP_1;
    TIM1->PSC = 0;
    TIM1->ATRLR = PWM_PERIOD - 1;
    TIM1->CHCTLR2 = 0x6868; // PWM1, preload
    TIM1->CCER = TIM_CC3E | TIM_CC4E;
    TIM1->SWEVGR = TIM_UG;
    TIM1->BDTR = TIM_MOE;
    TIM1->CTLR1 = TIM_CEN;
    funPinMode(PB11, GPIO_CFGLR_OUT_10Mhz_AF_PP);
    funPinMode(PB12, GPIO_CFGLR_OUT_10Mhz_AF_PP);
}

bool bridge_healthy(void) { return funDigitalRead(FAULT_N) != 0; }

bool bridge_start(int position, unsigned percent)
{
    bridge_phase(position);
    bridge_current(percent);
    funDigitalWrite(WAKE, 1);
    Delay_Ms(4); // wake driver and allow RC current references to settle
    if (!bridge_healthy()) { bridge_off(); return false; }
    funDigitalWrite(EN, 1);
    return true;
}
