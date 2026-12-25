// Shapes of the protocol-3 JSON lines documented in docs/protocol.md.
// Every field is optional: older firmware omits most of them.

export interface Capabilities {
  resolutions?: Record<string, number>;
  full_steps_per_revolution?: number;
  min_speed_sps?: number;
  max_speed_sps?: number | null;
  max_speed_rpm?: number;
  max_steps?: number;
  start_below_c?: number;
  shutdown_c?: number;
  fixed_ramp_ms?: number;
  acceleration_supported?: boolean;
  min_acceleration_sps2?: number;
  max_acceleration_sps2?: number;
  jog_update_supported?: boolean;
  deceleration_supported?: boolean;
  hold_position_supported?: boolean;
  current_control_supported?: boolean;
  max_peak_ma?: number;
  identify_led_supported?: boolean;
  buzzer_hz?: number;
  pd_voltages?: number[];
  pd_override_above_v?: number;
  persistent_unsafe_mode_supported?: boolean;
  pd_settle_ms?: number;
  power_arm_required?: boolean;
  fault_stop_mode_supported?: boolean;
  [key: string]: unknown;
}

export interface Telemetry {
  type: "telemetry";
  protocol: number | string;
  compact?: boolean;
  board?: string;
  board_id?: string;
  device_id?: string;
  device_name?: string;
  usb_name_supported?: boolean;
  firmware?: string;
  firmware_version?: string;
  firmware_build?: string;
  temperature_c?: number | null;
  /** Two instantaneous, uncalibrated winding samples in amps. */
  winding_current_a?: (number | null)[] | null;
  current_a?: number | null;
  current_available?: boolean;
  /** SS8812T reference settings. These are commands, independent of sensing. */
  run_current_percent?: number;
  hold_current_percent?: number;
  peak_setpoint_ma?: number;
  pd_contract_mw?: number;
  /** "off", a colour name, or "on" for a single-colour LED. */
  led_color?: string;
  buzzer_on?: boolean;
  sensor_error?: string | boolean | null;
  thermal_alert?: boolean;
  driver_fault_asserted?: boolean;
  stop_on_detected_fault?: boolean;
  reported_fault?: string | null;
  stall_suspected?: boolean;
  motor_enabled?: boolean;
  motor_holding?: boolean;
  motion_mode?: string;
  stop_reason?: string;
  position_full_steps?: number;
  profile_speed_sps?: number;
  step_resolution?: string;
  pd_voltage_requested?: number | null;
  unsafe_mode?: boolean;
  pwr_vbus_v?: number | null;
  pd_request_sent?: boolean;
  motor_power_ready?: boolean;
  power_state?: string;
  /** Not always a fault: several boards use it to say why the rail is still
   *  off ("Select motor voltage", "Waiting for PD settling"). */
  power_error?: string;
  /** Boards that measure the PD input say outright whether it has failed. */
  pd_fault_kind?: "none" | "disconnected" | "negotiation" | (string & {});
  power_rearm_remaining_ms?: number;
  restarting?: boolean;
  homing_active?: boolean;
  homing_required?: boolean;
  capabilities?: Capabilities;
  [key: string]: unknown;
}

export interface Ack {
  type: "ack";
  id: number;
  ok: boolean;
  error?: string;
  device_name?: string;
}

/** The part of Web Serial's SerialPort this app uses. The simulator and the
 *  desktop bridge provide the same surface. */
export interface PortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  setSignals?(signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
  /** Set by the desktop bridge; the native updater needs it. */
  path?: string;
  /** A motor made by the "Simulated Motor" button. No hardware behind it. */
  simulated?: boolean;
}

export interface SerialLike {
  requestPort(options?: { filters?: { usbVendorId: number; usbProductId?: number }[] }): Promise<PortLike>;
  getPorts?(): Promise<PortLike[]>;
  addEventListener?(type: "connect" | "disconnect", listener: (event: Event) => void): void;
}

// NEMA8 and NEMA17 share this USB identity. Telemetry identifies the board.
export const CH32_USB = { usbVendorId: 0x1209, usbProductId: 0xd035 };

export function isCh32Port(port: PortLike | null): boolean {
  const info = port?.getInfo?.();
  return info?.usbVendorId === CH32_USB.usbVendorId && info.usbProductId === CH32_USB.usbProductId;
}
