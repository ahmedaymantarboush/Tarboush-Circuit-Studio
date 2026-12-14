export type ArchFamily =
  | 'avr8'
  | 'arm-cortex-m'
  | 'arm-cortex-a'
  | 'esp-xtensa'
  | 'esp-riscv'
  | 'riscv';

export type LanguageMode =
  | 'espidf'
  | 'arduino'
  | 'micropython'
  | 'stm32hal'
  | 'avrc'
  | 'hex';

export type PinType =
  | 'vcc'
  | 'gnd'
  | 'gpio'
  | 'adc'
  | 'pwm'
  | 'i2c_sda'
  | 'i2c_scl'
  | 'spi_mosi'
  | 'spi_miso'
  | 'spi_sck'
  | 'spi_cs'
  | 'uart_tx'
  | 'uart_rx'
  | 'onewire'
  | 'passive';

export type PinSide = 'left' | 'right' | 'top' | 'bottom';

export interface PinDef {
  id: string;
  label: string;
  side: PinSide;
  offset: number; // position along the side in pixels
  type: PinType;
  gpioNumber?: number;
  adcChannel?: number;
  avrPort?: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'J' | 'K' | 'L';
  avrBit?: number;
  stmPort?: string;
  stmPin?: number;
  fiveVoltTolerant?: boolean;
  strappingNote?: string;
  /** Name a sketch uses for this pin when it differs from the id (Nucleo: D13, A0). Defined as a constant equal to gpioNumber. */
  arduinoName?: string;
  inputOnly?: boolean;
  /** Nucleo: the ST morpho connector positions this net is on, e.g. ['CN7-28']. */
  morphoPos?: string[];
  /** Absolute position inside the part body (px). Overrides side/offset for interior pads (perfboard). */
  x?: number;
  y?: number;
}

export interface EspSdkConfig {
  target: string;
  cpuFreqMhz: number;
  flashSizeMb: number;
  freeRtosHz: number;
  logLevel: 'NONE' | 'ERROR' | 'WARN' | 'INFO' | 'DEBUG' | 'VERBOSE';
  wifiEnabled: boolean;
  bleEnabled: boolean;
  psramEnabled: boolean;
  stackSizeBytes: number;
}

export interface FirmwareBinaryBlock {
  address: number;
  data: number[];
}

export interface FirmwareBinaryInfo {
  format: 'ihex' | 'bin' | 'uf2' | 'elf';
  fileName: string;
  rawText?: string;
  bytes: number[];
  baseAddress: number;
  entryPoint: number;
  totalBytes: number;
  blocks: FirmwareBinaryBlock[];
  archHint?: string;
  checksumValid: boolean;
}

/** On-board camera (DVP sensor) wiring, as fixed by the board's PCB. -1 = not connected. */
export interface CameraSpec {
  sensor: 'OV2640' | 'OV3660' | 'OV5640';
  /** SCCB product id / version registers the sensor reports (OV2640: PID 0x26, VER 0x42). */
  pid: number;
  ver: number;
  pins: {
    pwdn: number; reset: number; xclk: number; siod: number; sioc: number;
    d0: number; d1: number; d2: number; d3: number; d4: number; d5: number; d6: number; d7: number;
    vsync: number; href: number; pclk: number;
  };
  /** Flash LED GPIO, when the board has one. */
  flashLedGpio?: number;
  /**
   * PSRAM on this board's module, in KB, when it has any (8192 for the S3-CAM N16R8's 8 MB). Undefined means none: the
   * esp32-camera driver allocates its frame buffers in PSRAM unless the sketch asks for DRAM, so on a module with no PSRAM
   * that allocation cannot succeed and init fails instead of falling back.
   */
  psramKb?: number;
}

/** What the simulated camera is looking at (preview + frame source). */
export interface BoardCameraConfig {
  source: 'pattern' | 'image' | 'webcam';
  imageDataUrl?: string;
}

export interface TcsBoard {
  id: string;
  boardKind: string;
  x: number;
  y: number;
  activeFileGroupId: string;
  languageMode: LanguageMode;
  serialBaudRate: number;
  libraries: string[];
  label?: string;
  /** Id of a BoardDefinition.revisions entry; absent = the first (default) revision. */
  revision?: string;
  sdkConfig?: EspSdkConfig;
  firmwareBinary?: FirmwareBinaryInfo;
  camera?: BoardCameraConfig;
  /** Set by the loader when `boardKind` is not a catalog kind and no custom board defines it: the board is kept (its
   *  wires and layout survive) but nothing may run it, and the run refuses it by name. */
  unresolvedBoardKind?: string;
}

export interface TcsFile {
  name: string;
  content: string;
}

export interface TcsComponent {
  id: string;
  kind: string;
  x: number;
  y: number;
  rotation?: number;
  label?: string;
  props?: Record<string, any>;
}

export interface TcsWireEndpoint {
  nodeId: string;
  pinId: string;
}

export type WireSignalType =
  | 'power'
  | 'ground'
  | 'digital'
  | 'analog'
  | 'i2c'
  | 'spi'
  | 'uart';

export interface TcsWire {
  id: string;
  from: TcsWireEndpoint;
  to: TcsWireEndpoint;
  color?: string;
  signalType?: WireSignalType;
  /** Bend points the user dragged into the wire, in canvas coordinates, in order from `from` to `to`. */
  waypoints?: { x: number; y: number }[];
}

export type ComponentCategory =
  | 'Passives & Power'
  | 'Semiconductors & Analog ICs'
  | 'LEDs & Lighting'
  | 'Displays'
  | 'Switches & Inputs'
  | 'Sensors'
  | 'Motors & Actuators'
  | 'Logic, Memory & Expanders'
  | 'Wireless, RFID & Comms'
  | 'Prototyping & Instruments'
  | 'Custom';

export type PackageStyle =
  | 'dip-ic'
  | 'qfp-ic'
  | 'pcb-module'
  | 'axial-passive'
  | 'three-pin'
  | 'led'
  | 'display'
  | 'sensor-module'
  | 'breadboard'
  | 'mcu-board'
  | 'power-source'
  | 'switch'
  | 'motor'
  | 'instrument'
  | 'perfboard'
  | 'nfc-card'
  | 'coin-motor';

export type BehaviorModelType =
  | 'none'
  | 'resistor'
  | 'capacitor'
  | 'inductor'
  | 'diode'
  | 'bridge-rectifier'
  | 'zener'
  | 'led'
  | 'rgb-led'
  | 'neopixel'
  | 'power-vcc'
  | 'power-gnd'
  | 'potentiometer'
  | 'analog-sensor'
  | 'pushbutton'
  | 'toggle-switch'
  | 'dip-switch'
  | 'keypad'
  | 'encoder'
  | 'joystick'
  | 'logic-gate'
  | 'shift-register'
  | 'i2c-device'
  | 'spi-device'
  | 'level-shifter'
  | 'uart-device'
  | 'lcd1602'
  | 'oled-ssd1306'
  | 'tft-ili9341'
  | 'seven-segment'
  | 'led-matrix'
  | 'servo'
  | 'dc-motor'
  | 'h-bridge'
  | 'stepper'
  | 'relay'
  | 'buzzer'
  | 'ultrasonic'
  | 'dht'
  | 'ne555'
  | 'opamp'
  | 'transistor-npn'
  | 'transistor-pnp'
  | 'optocoupler'
  | 'mosfet-n'
  | 'mosfet-p'
  | 'regulator'
  | 'breadboard'
  | 'perfboard'
  | 'i2s-mic'
  | 'i2s-amp'
  | 'vibration-motor'
  | 'nfc-tag'
  | 'custom-logic';

export interface InteractiveControlDef {
  key: string;
  label: string;
  kind: 'slider' | 'toggle' | 'button' | 'select' | 'text' | 'color' | 'number';
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: string[];
}

export interface ComponentDefinition {
  kind: string;
  name: string;
  partNumber: string;
  category: ComponentCategory;
  description: string;
  packageStyle: PackageStyle;
  width: number;
  height: number;
  bodyColor: string;
  accentColor?: string;
  pins: PinDef[];
  datasheetUrl: string;
  specs: Record<string, string>;
  behavior: BehaviorModelType;
  defaultProps: Record<string, any>;
  interactiveControls?: InteractiveControlDef[];
  logicExpression?: string;
  i2cAddress?: number;
  typicalCurrentMa?: number;
  isCustom?: boolean;
  isEdited?: boolean;
}

/** A vendor-documented hardware revision of a board. The first entry is the default. */
export interface BoardRevision {
  id: string;
  /** Shown in the board options: says which revision it is and what differs. */
  label: string;
  /** Arabic label for the Arabic interface. */
  labelAr: string;
  builtInLedGpio?: number;
  /** Replaces the board's pin list for this revision (header differences). */
  pins?: PinDef[];
}

export interface BoardDefinition {
  revisions?: BoardRevision[];
  kind: string;
  name: string;
  shortName: string;
  family: ArchFamily;
  familyLabel: string;
  cpu: string;
  clockMhz: number;
  flashKb: number;
  ramKb: number;
  /** PSRAM on this board's module, in KB, from its own spec card (2048 = 2 MB, 8192 = 8 MB). Undefined when the card does not state one: the engine kind's row is then the fallback. */
  psramKb?: number;
  /** PSRAM chip type on this board's module, only when its own card states it ('octal' for "8 MB Octal SPI"). Never inferred from the size: undefined means unspecified, and the engine then answers both quad and octal commands. */
  psramMode?: 'quad' | 'octal';
  operatingVoltage: number;
  fiveVoltTolerantDefault: boolean;
  width: number;
  height: number;
  bodyColor: string;
  accentColor: string;
  /** Set on the placeholder `unresolvedBoardDefinition` returns: the kind nothing defines. Such a board has no pins, is
   *  drawn as a note carrying its name, and may not run. */
  unresolved?: boolean;
  supportedLanguages: LanguageMode[];
  defaultLanguage: LanguageMode;
  datasheetUrl: string;
  specs: Record<string, string>;
  pins: PinDef[];
  /** An on-board resistor divider in front of the analog input (header pin -> rTop -> ADC node, rBottom to GND) and the ADC full scale at that node. NodeMCU v1.0: 220k / 100k, 1.0 V. */
  adcDivider?: { rTopOhm: number; rBottomOhm: number; fullScaleV: number };
  hasWifi?: boolean;
  hasBle?: boolean;
  hasUsb?: boolean;
  /**
   * What this board cannot do in the simulator, in the words docs/PLAN-RASPBERRY-PI.md uses for it, shown wherever the board is
   * offered (picker and boards page). It qualifies the hardware claim in `name`: the Pico W is a Wi-Fi board whose radio this
   * simulator does not model, so its card says "Wi-Fi not available yet." rather than leaving the name to promise Wi-Fi.
   */
  simNote?: string;
  isBareMcu?: boolean;
  builtInLedGpio?: number;
  /**
   * An on-board LED that is not on any header pin (the Pico's GPIO25, the Pico W's WL_GPIO0 on the wireless chip). `gpio` is a number the
   * simulator uses for it; `aliases` are the names MicroPython's Pin() accepts for it. Its state is shown on the canvas and never reaches a header pin.
   */
  internalLed?: { gpio: number; name: string; label: string; labelAr: string; aliases: string[] };
  /** Arduino digitalRead() of a pin the sketch set to OUTPUT: 'latch' when the core returns the written level (ArduinoCore-sam, Adafruit nRF52); absent means the pad is read. */
  digitalReadOfOutput?: 'latch';
  /** The on-board LED is wired from the supply to the pin, so it lights when the pin is LOW (Blue Pill PC13). */
  builtInLedActiveLow?: boolean;
  /** Pins the board's PCB ties together (for example 0 ohm links), so the solver treats each pair as one net. */
  internalLinks?: Array<[string, string]>;
  /** Names a sketch can use for a pin of this board (Energia: A0, RED_LED, PF_4), name -> pin id. Only the catalog sets it; the runtime ignores unknown pin ids. */
  sketchAliases?: Record<string, string>;
  camera?: CameraSpec;
  isCustom?: boolean;
  isEdited?: boolean;
}

export interface ElectricalFault {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  detail: string;
  nodeIds: string[];
}

export interface PinRuntimeState {
  voltage: number;
  digitalHigh: boolean;
  direction: 'input' | 'output' | 'analog' | 'pwm' | 'passive';
  pwmDuty: number;
  currentMa: number;
  pinModeLabel?: string;
}

export interface CircuitTelemetry {
  nodeVoltages: Record<string, number>;
  pinStates: Record<string, PinRuntimeState>; // key: `${nodeId}:${pinId}`
  componentStates: Record<string, Record<string, any>>;
  faults: ElectricalFault[];
  totalCurrentMa: number;
  totalPowerMw: number;
  /** Real current delivered by each independent voltage source (MNA branch current), key: source label. */
  sourceCurrentsMa?: Record<string, number>;
  /** Only in a PWM probe solve: forward current of each LED junction in mA, so the caller can average the on and off states. */
  junctionMa?: Record<string, number>;
  /** On-board LEDs without a header pin (see BoardDefinition.internalLed): is the LED of this board on? Key: board id. */
  boardLeds?: Record<string, boolean>;
}

export interface ProtocolEvent {
  id: string;
  timeMs: number;
  bus: 'UART' | 'I2C' | 'I2S' | 'SPI' | '1-Wire' | 'NFC' | 'WiFi' | 'PWM' | 'Sim';
  boardId: string;
  summary: string;
  detail: string;
}

export interface CpuDebugSnapshot {
  boardId: string;
  engine: string;
  pc: number;
  sp: number;
  cycles: number;
  halted: boolean;
  registers: Record<string, string | number>;
  /** Fields the engine cannot read. Their numeric value is a placeholder, not a measurement: show them as unavailable. */
  unavailable?: Array<'pc' | 'sp' | 'registers'>;
  /** Retired instruction count, when the engine reports one. */
  insns?: number;
  activeLine?: number;
  currentTask?: string;
}

export interface TcsProject {
  format: 'tarboush-project';
  version: number;
  exportedAt: string;
  name: string;
  boards: TcsBoard[];
  /** Single-file projects keep sources here. A folder project leaves it empty: its sources are real files, see `sourceDirs`. */
  fileGroups: Record<string, TcsFile[]>;
  /** Folder projects only: file group id -> folder (relative to the project root) that holds that group's source files. */
  sourceDirs?: Record<string, string>;
  components: TcsComponent[];
  wires: TcsWire[];
  activeBoardId: string;
  /** Per-project simulation options. */
  simulation?: { startFromDcOperatingPoint?: boolean; /** Realistic noise. Seeded and deterministic: resistor thermal noise, DHT22 repeatability, and a constant op-amp input offset (start-up kick, up to 2 mV). See docs/noise-model.md. */ noise?: { enabled: boolean; seed: number } };
  customComponents?: ComponentDefinition[];
  customBoards?: BoardDefinition[];
  notes?: string;
  /** Host camera, microphone and speaker the user chose for each board or part. Ids are browser-specific, so a missing one makes the app ask again. */
  hostDevices?: { camera?: Record<string, { id: string; label: string }>; mic?: Record<string, { id: string; label: string }>; speaker?: Record<string, { id: string; label: string }> };
}
