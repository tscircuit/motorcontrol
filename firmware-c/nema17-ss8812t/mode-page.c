#include "ch32fun.h"
#include "board_io.h"

// CH32X035G8R6 has 62 KiB of user code flash. Use only the final fast
// page, never the option bytes. See WCH CH32X035 EVT FLASH_ROM_WRITE.
#define PAGE_ADDRESS (FLASH_BASE + 62u * 1024u - MODE_WORDS * sizeof(uint32_t))
_Static_assert(MODE_WORDS * sizeof(uint32_t) == 256, "X035 fast page size");

const volatile uint32_t *board_mode_page(void)
{
    return (const volatile uint32_t *)PAGE_ADDRESS;
}

static bool flash_ready(void)
{
    uint32_t started = funSysTick32();
    while (FLASH->STATR & FLASH_STATR_BSY)
        if (funSysTick32() - started > Ticks_from_Us(50000)) return false;
    return !(FLASH->STATR & FLASH_STATR_WRPRTERR);
}

// Called only with the bridge idle. An erased page means off.
bool board_write_mode(const uint32_t *record)
{
    volatile uint32_t *page = (volatile uint32_t *)PAGE_ADDRESS;
    if (FLASH->STATR & FLASH_STATR_BSY) return false;
    FLASH->KEYR = FLASH_KEY1;
    FLASH->KEYR = FLASH_KEY2;
    FLASH->MODEKEYR = FLASH_MODEKEYR_MODEKEYR1;
    FLASH->MODEKEYR = FLASH_MODEKEYR_MODEKEYR2;
    if (FLASH->CTLR & (FLASH_CTLR_LOCK | FLASH_CTLR_FLOCK)) goto fail;
    FLASH->STATR = FLASH_STATR_WRPRTERR | FLASH_STATR_EOP;
    FLASH->CTLR = FLASH_CTLR_FTER;
    FLASH->ADDR = PAGE_ADDRESS;
    FLASH->CTLR |= FLASH_CTLR_STRT;
    if (!flash_ready()) goto fail;
    FLASH->CTLR = 0;
    for (unsigned i = 0; i < MODE_WORDS; i++)
        if (page[i] != UINT32_MAX) goto fail;
    if (record) {
        FLASH->CTLR = FLASH_CTLR_FTPG;
        FLASH->CTLR |= FLASH_CTLR_BUFRST;
        if (!flash_ready()) goto fail;
        for (unsigned i = 0; i < MODE_WORDS; ++i) {
            page[i] = record[i];
            FLASH->CTLR |= FLASH_CTLR_BUFLOAD;
            if (!flash_ready()) goto fail;
        }
        FLASH->ADDR = PAGE_ADDRESS;
        FLASH->CTLR |= FLASH_CTLR_STRT;
        if (!flash_ready()) goto fail;
    }
    FLASH->CTLR = FLASH_CTLR_FLOCK | FLASH_CTLR_LOCK;
    return true;
fail:
    FLASH->CTLR = FLASH_CTLR_FLOCK | FLASH_CTLR_LOCK;
    return false;
}
