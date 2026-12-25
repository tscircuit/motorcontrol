"""Compare bench wiring against a downloaded index.circuit.json before flashing."""

import argparse
import json
from pathlib import Path

# ADC channels on CH32X035 are not GPIO numbers. PB0 is ADC8.
PINS = {
    "ch32": {
        "PB10": "DRV_NSLEEP", "PB8": "DRV_ENBL", "PB11": "VREF_A_PWM",
        "PB12": "VREF_B_PWM", "PA2": "LED_B", "PA3": "DRV_NFAULT",
        "PC0": "DATA_PRESENT", "PA4": "I_A_ADC", "PA5": "I_B_ADC",
        "PA6": "TEMP_NTC", "PB0": "VM_SENSE",
    },
    "rp2040": {
        "GPIO6": "STEP", "GPIO7": "DIR", "GPIO8": "ENABLE_N",
        "GPIO9": "SLEEP", "GPIO10": "PD_GOOD", "GPIO11": "LED_B",
        "GPIO23": "DATA_PRESENT", "GPIO26": "I_A_ADC", "GPIO27": "I_B_ADC",
        "GPIO28": "VM_SENSE", "GPIO29": "TEMP_NTC",
    },
}


def check(board, records):
    nets = {r["source_net_id"]: r["name"] for r in records if r["type"] == "source_net"}
    mcu, = [r["source_component_id"] for r in records
            if r["type"] == "source_component" and r["name"] == "U_MCU"]
    for pin, expected in PINS[board].items():
        port, = [r["source_port_id"] for r in records if r["type"] == "source_port"
                 and r["source_component_id"] == mcu and r["name"] == pin]
        actual = {nets[n] for r in records if r["type"] == "source_trace"
                  and port in r["connected_source_port_ids"]
                  for n in r.get("connected_source_net_ids", [])}
        if actual != {expected}:
            raise ValueError(f"{pin}: expected {expected}, found {actual}")
    print(board, len(PINS[board]), "MCU connections match")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("board", choices=PINS)
    parser.add_argument("circuit", type=Path)
    args = parser.parse_args()
    check(args.board, json.loads(args.circuit.read_text()))
