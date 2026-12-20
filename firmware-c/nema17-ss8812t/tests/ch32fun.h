// Host stand-in for the CH32X035. Keep CNT 64-bit, even on a 32-bit MCU.
#pragma once
#include <stdint.h>
#include <stdio.h>

static struct { uint64_t CNT; } systick;
static struct { uint32_t UID0, UID1, UID2; } chip_id;
static struct { uint32_t CTLR, PCFR1; } afio;
#define SysTick (&systick)
#define funSysTick32() ((uint32_t)SysTick->CNT)
#define Ticks_from_Us(us) ((us) * 48u)
#define ESIG (&chip_id)
#define AFIO (&afio)
// Count bytes processed by the slow per-character formatter. Simulated
// SysTick alone cannot reveal a long synchronous formatting operation.
static unsigned formatted_bytes;
static int count_formatted(int n) {
    if (n > 0) formatted_bytes += (unsigned)n;
    return n;
}
#define mini_snprintf(...) count_formatted(snprintf(__VA_ARGS__))

#define SystemInit() ((void)0)
#define funGpioInitAll() ((void)0)
#define funPinMode(pin, mode) ((void)0)
#define Delay_Us(us) ((void)0)
#define Delay_Ms(ms) ((void)0)
#define funRebootToBootloader() ((void)0)
#define NVIC_DisableIRQ(irq) ((void)0)
#define NVIC_EnableIRQ(irq) ((void)0)
#define NVIC_ClearPendingIRQ(irq) ((void)0)
enum { PA3, PB1, PB3, PB4, PB6, PB7, PB8, PB9, PB10, PB11, PB12, USB_IRQn };
static int pins[16];
#define funDigitalWrite(pin, high) (pins[pin]=(high))
#define funDigitalRead(pin) pins[pin]
static struct { unsigned INDR, BSHR; } gpio;
static struct { unsigned APB2PCENR, APB1PCENR; } rcc;
static struct { unsigned CH3CVR, CH4CVR, PSC, ATRLR, CHCTLR2, CCER, SWEVGR, BDTR, CTLR1; } tim;
#define GPIOB (&gpio)
#define RCC (&rcc)
#define TIM1 (&tim)
enum { RCC_AFIOEN, RCC_TIM1EN, AFIO_PCFR1_TIM1_REMAP, AFIO_PCFR1_TIM1_REMAP_1, TIM_CC3E, TIM_CC4E, TIM_UG, TIM_MOE, TIM_CEN };
static struct { unsigned CTLR1, DMAINTENR, INTFR, SWEVGR, PSC, ATRLR; } phase_timer;
#define TIM2 (&phase_timer)
enum { RCC_TIM2EN=1, TIM_UIF=1, TIM_UIE=1 };
