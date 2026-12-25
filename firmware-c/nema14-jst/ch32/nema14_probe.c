// AnasSarkiz/nema14-ch32x035 0.9.8. Inspect via WCH-Link, no USB commands.
#include "ch32fun.h"

enum { DRV_EN = PB8, NSLEEP = PB10, VREF_A = PB11, VREF_B = PB12,
       FAULT_N = PA3, BLUE = PA2, DATA_PRESENT = PC0 };

volatile struct {
    unsigned sequence;
    int ia_raw, ib_raw, vm_raw, ntc_raw, fault, data;
} probe;

static void low(int pin) {
    funDigitalWrite(pin, 0);
    funPinMode(pin, GPIO_CFGLR_OUT_10Mhz_PP);
}

static int sample(unsigned channel) {
    ADC1->RSQR3 = channel;
    int result = -1;
    for (int i = 0; i < 2; ++i) {
        ADC1->CTLR2 |= ADC_SWSTART;
        uint32_t start = funSysTick32();
        while (!(ADC1->STATR & ADC_EOC))
            if (funSysTick32() - start > Ticks_from_Us(100)) return -1;
        result = ADC1->RDATAR & 4095u;
    }
    return result;
}

int main(void) {
    SystemInit();
    funGpioInitAll();
    low(NSLEEP);
    low(DRV_EN);
    low(VREF_A);
    low(VREF_B);
    low(BLUE);
    funPinMode(DATA_PRESENT, GPIO_CFGLR_IN_FLOAT);
    funPinMode(FAULT_N, GPIO_CFGLR_IN_PUPD);
    funDigitalWrite(FAULT_N, 1);
    funPinMode(PA4, GPIO_CFGLR_IN_ANALOG);
    funPinMode(PA5, GPIO_CFGLR_IN_ANALOG);
    funPinMode(PA6, GPIO_CFGLR_IN_ANALOG);
    funPinMode(PB0, GPIO_CFGLR_IN_ANALOG);
    RCC->APB2PCENR |= RCC_ADC1EN;
    ADC1->CTLR3 = (ADC1->CTLR3 & ~ADC_CTLR3_CLK_DIV) | ADC_CTLR3_CLK_DIV_3;
    ADC1->SAMPTR2 = (7u << 12) | (7u << 15) | (7u << 18) | (7u << 24);
    ADC1->CTLR2 = ADC_ADON | ADC_EXTSEL;
    for (;;) {
        ++probe.sequence;
        probe.ia_raw = sample(4);
        probe.ib_raw = sample(5);
        probe.vm_raw = sample(8);
        probe.ntc_raw = sample(6);
        probe.fault = !funDigitalRead(FAULT_N);
        probe.data = !!funDigitalRead(DATA_PRESENT);
        ++probe.sequence;
        funDigitalWrite(BLUE, (probe.sequence >> 1) & 1);
        Delay_Ms(500);
    }
}
