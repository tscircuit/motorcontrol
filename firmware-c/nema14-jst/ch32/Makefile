.DEFAULT_GOAL := all
TARGET := nema14_probe
TARGET_MCU := CH32X035
TARGET_MCU_PACKAGE := CH32X035G8U6
CH32FUN := ../../nema8/vendor/ch32fun/ch32fun
include $(CH32FUN)/ch32fun.mk

.PHONY: all clean
all: $(TARGET).bin
clean: cv_clean
