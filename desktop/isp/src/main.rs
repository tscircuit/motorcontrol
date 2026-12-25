// SPDX-License-Identifier: GPL-2.0-only
//! Single-handle WCH ISP adapter. Discovery is read-only. A writer opens exactly one
//! USB endpoint, then checks its model and UID again without reopening by index.
use anyhow::{bail, ensure, Context, Result};
use rusb::{Device, DeviceHandle, GlobalContext};
use serde_json::json;
use std::{env, thread::sleep, time::Duration};
use wchisp::{Flashing, Transport};

const CHIP: &str = "CH32X035G8R6";
const IMAGE: &[u8] = include_bytes!("../../images/ss8812t-0.6.0.bin");
type UsbDevice = Device<GlobalContext>;

struct Usb(DeviceHandle<GlobalContext>);

impl Transport for Usb {
    fn send_raw(&mut self, bytes: &[u8]) -> Result<()> {
        let n = self.0.write_bulk(0x02, bytes, Duration::from_secs(2))?;
        ensure!(n == bytes.len(), "Short WCH USB write");
        Ok(())
    }
    fn recv_raw(&mut self, timeout: Duration) -> Result<Vec<u8>> {
        let mut buf = [0; 64];
        let n = self.0.read_bulk(0x82, &mut buf, timeout)?;
        ensure!(n >= 4, "Short WCH reply");
        Ok(buf[..n].to_vec())
    }
}

fn open(dev: &UsbDevice) -> Result<Flashing<'static>> {
    let handle = dev
        .open()
        .context("Can't open WCH USB. Check permissions or the Windows WinUSB driver")?;
    if handle.active_configuration()? != 1 {
        handle.set_active_configuration(1)?;
    }
    handle.claim_interface(0).context("WCH interface busy")?;
    Flashing::new_from_transport(Usb(handle))
}

fn uid(isp: &Flashing) -> String {
    isp.chip_uid().iter().map(|b| format!("{b:02X}")).collect()
}

fn check_target(chip: &str, actual: &str, expected: &str) -> Result<()> {
    ensure!(chip == CHIP, "Wrong microcontroller");
    ensure!(
        actual.len() == 16
            && actual != "0000000000000000"
            && actual != "FFFFFFFFFFFFFFFF"
            && actual == expected,
        "Chip UID changed"
    );
    Ok(())
}

fn flash(dev: &UsbDevice, expected: &str) -> Result<()> {
    let mut isp = open(dev)?;
    check_target(&isp.chip.name, &uid(&isp), expected)?;
    // Same sector padding and settling times as the wchisp CLI.
    let mut image = IMAGE.to_vec();
    let sectors = image.len().div_ceil(1024);
    image.resize(sectors * 1024, 0);
    ensure!(
        image.len() <= isp.chip.flash_size as usize && sectors <= 60,
        "Image too large for the firmware area"
    );
    isp.erase_code(sectors as u32 + 1)?;
    sleep(Duration::from_secs(1));
    isp.flash(&image)?;
    sleep(Duration::from_millis(500));
    isp.verify(&image)?;
    // A successful reset can drop USB before the response. The host always
    // requires a separate application-level check before recording a pass.
    let _ = isp.reset();
    println!("{}", json!({"verified": expected}));
    Ok(())
}

fn main() -> Result<()> {
    let args: Vec<_> = env::args().skip(1).collect();
    let scan = args == ["scan"];
    ensure!(
        scan || (args.len() == 3 && args[0] == "flash"),
        "Expected scan or flash SLOT UID"
    );
    let mut found = Vec::new();
    for dev in rusb::devices()?.iter() {
        let Ok(desc) = dev.device_descriptor() else {
            continue;
        };
        if !matches!(desc.vendor_id(), 0x1a86 | 0x4348) || desc.product_id() != 0x55e0 {
            continue;
        }
        let slot = format!("{}-{}", dev.bus_number(), dev.address());
        if !scan {
            if args[1] == slot {
                return flash(&dev, &args[2]);
            }
            continue;
        }
        let record = match open(&dev) {
            Ok(isp) => json!({"slot": slot, "uid": uid(&isp), "chip": isp.chip.name}),
            Err(e) => json!({"slot":slot, "error":format!("{e:#}")}),
        };
        found.push(record);
    }
    if !scan {
        bail!("WCH target disconnected. Scan again.")
    }
    println!("{}", json!(found));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn require_exact_model_and_identity() {
        let id = "ABCD1234ABCD5678";
        assert!(check_target(CHIP, id, id).is_ok());
        assert!(check_target("CH32X035F8U6", id, id).is_err());
        assert!(check_target(CHIP, id, "ABCD1234ABCD5679").is_err());
        assert!(check_target(CHIP, "", "").is_err());
        assert!(check_target(CHIP, "FFFFFFFFFFFFFFFF", "FFFFFFFFFFFFFFFF").is_err());
    }
}
