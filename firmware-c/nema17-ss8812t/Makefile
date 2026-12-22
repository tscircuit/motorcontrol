.DEFAULT_GOAL := all
TARGET := nema17
TARGET_MCU := CH32X035
TARGET_MCU_PACKAGE := CH32X035G8R6
CH32FUN := ../nema8/vendor/ch32fun/ch32fun
ADDITIONAL_C_FILES := ss8812.c board_io.c mode-page.c ../nema8/vendor/ch32fun/extralibs/fsusb.c
EXTRA_ELF_DEPENDENCIES := phase-clock.h pd.h unsafe-mode.h mode-page.ld tracking.h tracking-command.h board_io.h sounds.h funconfig.h usb_config.h ss8812.h
include $(CH32FUN)/ch32fun.mk
LDFLAGS += -T mode-page.ld

.PHONY: all clean
all: $(TARGET).bin
clean: cv_clean
