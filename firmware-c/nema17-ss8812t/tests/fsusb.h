#pragma once
#include <stdint.h>

static struct _USBState { unsigned USBFS_SetupReqLen, USBFS_DevConfig; } USBFSCTX;
static struct { uint32_t BASE_CTRL; } usbfs;
static uint8_t endpoint[64];
#define USBFS (&usbfs)
enum { UDP_PUE_MASK, UDM_PUE_MASK, USB_PHY_V33, UDP_PUE_1K5, USB_IOEN };
#define USBFSSetup() ((void)0)
#define USBFS_GetEPBufferIfAvailable(ep) endpoint
static int endpoint_result;
static int USBFS_SendEndpoint(int ep, unsigned count) { return endpoint_result; }
