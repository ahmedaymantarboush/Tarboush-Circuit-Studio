// Ready-to-run ESP32 & IoT projects. Each one wires real catalog parts and runs real firmware in the simulator.
// Titles and descriptions say what the project does; they are what a new user reads first.
import type { TcsProject, TcsWire } from '../types/circuit';
import type { DemoProjectEntry } from './demoProjects';

type End = [string, string];
const COLORS: Record<string, string> = { power: '#ef4444', ground: '#334155', digital: '#22c55e', i2c: '#eab308', i2s: '#38bdf8', analog: '#f59e0b' };
let seq = 0;
const wire = (type: keyof typeof COLORS, a: End, b: End): TcsWire => ({
  id: `w${++seq}`, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] }, color: COLORS[type],
  signalType: type === 'i2s' ? 'digital' : (type as TcsWire['signalType']),
});

function project(o: { name: string; boardId: string; boardKind: string; group: string; file: string; code: string; libraries: string[]; camera?: boolean; components: TcsProject['components']; wires: TcsWire[] }): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '2026-11-26T00:00:00Z', name: o.name, activeBoardId: o.boardId,
    boards: [{ id: o.boardId, boardKind: o.boardKind, x: 80, y: 70, activeFileGroupId: o.group, languageMode: 'arduino', serialBaudRate: 115200, libraries: o.libraries, ...(o.camera ? { camera: { source: 'webcam' as const } } : {}) }],
    fileGroups: { [o.group]: [{ name: o.file, content: o.code }] },
    components: o.components,
    wires: o.wires,
  };
}

/** LED with a series resistor from a GPIO to ground. */
const led = (id: string, rid: string, kind: string, board: string, gpio: string, x: number, y: number) => ({
  comps: [
    { id: rid, kind: 'resistor', x, y, label: `R${id.slice(-1)}`, props: { resistance: 330 } },
    { id, kind, x: x + 130, y: y - 6, label: `D${id.slice(-1)}`, props: {} },
  ],
  wires: [wire('digital', [board, gpio], [rid, 'A']), wire('digital', [rid, 'B'], [id, 'A']), wire('ground', [id, 'K'], [board, 'GND'])],
});

// ───────────────────────────── 1. ESP32-S3 camera viewer ─────────────────────────────
const CAMERA_CODE = `// ESP32-S3 Camera Viewer
// Reads frames from the on-board OV2640 and reports how bright the scene is.
// In Board settings -> Camera, choose "Your webcam" to use your real camera as the sensor image.
// The sensor limits still apply: raw frames up to VGA, and the frame rate follows the frame size.
#include "esp_camera.h"
#include "camera_pins.h"

camera_config_t config;
const int LED_PIN = 2;
const int BRIGHT_LEVEL = 110;

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);

  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer   = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk  = XCLK_GPIO_NUM;
  config.pin_pclk  = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href  = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn  = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_GRAYSCALE;
  config.frame_size   = FRAMESIZE_QVGA;
  config.fb_count     = 1;

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("Camera init error 0x%x\\n", err);
    return;
  }
  Serial.println("OV2640 ready: 320x240 grayscale");
}

void loop() {
  camera_fb_t * fb = esp_camera_fb_get();
  if (!fb) {
    Serial.println("Waiting for the next camera frame");
    delay(100);
    return;
  }
  // Look at every 64th pixel to keep the loop fast.
  long sum = 0;
  int count = 0;
  for (int i = 0; i < fb->len; i += 64) {
    sum += fb->buf[i];
    count++;
  }
  int brightness = sum / count;
  Serial.printf("Frame %dx%d, brightness %d of 255\\n", fb->width, fb->height, brightness);
  digitalWrite(LED_PIN, brightness > BRIGHT_LEVEL ? HIGH : LOW);
  esp_camera_fb_return(fb);
  delay(500);
}
`;
const cam = led('led1', 'r1', 'led-green', 'cam', 'GPIO2', 420, 120);
const cameraViewer: DemoProjectEntry = {
  id: 'esp32-s3-camera-viewer',
  title: 'ESP32-S3 Camera Viewer',
  badge: 'Camera',
  category: 'ESP32 & IoT',
  difficulty: 'Intermediate',
  boardFamily: 'ESP32-S3',
  description: 'ESP32-S3-CAM with its OV2640 sensor reading grayscale frames and lighting an LED when the scene is bright. Switch the camera source to your webcam in Board settings to feed it real frames, limited to what the OV2640 can output.',
  project: project({
    name: 'ESP32-S3 Camera Viewer', boardId: 'cam', boardKind: 'esp32-s3-cam-n16r8', group: 'grp-cam', file: 'camera_viewer.ino', code: CAMERA_CODE,
    libraries: ['esp32-camera'], camera: true, components: cam.comps, wires: cam.wires,
  }),
};

// ───────────────────────────── 2. I2S microphone level meter ─────────────────────────────
const MIC_WIRES = (b: string): TcsWire[] => [
  wire('i2s', [b, 'GPIO26'], ['mic', 'SCK']), wire('i2s', [b, 'GPIO25'], ['mic', 'WS']), wire('i2s', [b, 'GPIO33'], ['mic', 'SD']),
  wire('ground', ['mic', 'L/R'], [b, 'GND']), wire('power', [b, '3V3'], ['mic', 'VDD']), wire('ground', [b, 'GND'], ['mic', 'GND']),
];
const MIC_SETUP = `  i2s_config_t cfg = {
    .mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX),
    .sample_rate = 16000,
    .bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT,
    .channel_format = I2S_CHANNEL_FMT_ONLY_LEFT,
    .communication_format = I2S_COMM_FORMAT_STAND_I2S
  };
  i2s_pin_config_t pins = { .bck_io_num = 26, .ws_io_num = 25, .data_out_num = I2S_PIN_NO_CHANGE, .data_in_num = 33 };
  i2s_driver_install(I2S_NUM_0, &cfg, 0, NULL);
  i2s_set_pin(I2S_NUM_0, &pins);`;
const READ_PEAK = `// Loudest sample in one 256-sample block, in parts per thousand of full scale (24-bit).
int readLevelPermille() {
  int32_t buf[256];
  size_t got = 0;
  i2s_read(I2S_NUM_0, buf, 1024, &got, portMAX_DELAY);
  long peak = 0;
  for (int i = 0; i < 256; i++) {
    long v = buf[i] >> 8;
    if (v < 0) v = -v;
    if (v > peak) peak = v;
  }
  return peak * 1000 / 8388607;
}`;
const METER_CODE = `// I2S Microphone Level Meter
// INMP441 MEMS microphone on I2S port 0 (16 kHz, 24-bit samples, left slot).
// Three LEDs show the sound level. Change "Sound level" on the microphone to see the bar move.
#include <driver/i2s.h>

const int LED_PINS[3] = {16, 17, 18};
const int THRESHOLDS[3] = {5, 20, 80};   // parts per thousand of full scale

${READ_PEAK}

void setup() {
  Serial.begin(115200);
  for (int i = 0; i < 3; i++) pinMode(LED_PINS[i], OUTPUT);
${MIC_SETUP}
  Serial.println("Microphone ready");
}

void loop() {
  int level = readLevelPermille();
  int lit = 0;
  for (int i = 0; i < 3; i++) {
    bool on = level >= THRESHOLDS[i];
    digitalWrite(LED_PINS[i], on ? HIGH : LOW);
    if (on) lit++;
  }
  Serial.printf("Level %d per mille of full scale, %d of 3 LEDs lit\\n", level, lit);
  delay(200);
}
`;
const meterLeds = [led('led1', 'r1', 'led-green', 'esp', 'GPIO16', 420, 70), led('led2', 'r2', 'led-yellow', 'esp', 'GPIO17', 420, 130), led('led3', 'r3', 'led-red', 'esp', 'GPIO18', 420, 190)];
const micMeter: DemoProjectEntry = {
  id: 'i2s-microphone-level-meter',
  title: 'I2S Microphone Level Meter',
  badge: 'I2S',
  category: 'ESP32 & IoT',
  difficulty: 'Intermediate',
  boardFamily: 'ESP32',
  description: 'ESP32 reading an INMP441 I2S MEMS microphone and showing the sound level on a three-LED bar. Use your own microphone on the part or move the sound level slider.',
  project: project({
    name: 'I2S Microphone Level Meter', boardId: 'esp', boardKind: 'esp32-devkit-v1', group: 'grp-meter', file: 'mic_level_meter.ino', code: METER_CODE, libraries: ['ESP-IDF I2S'],
    components: [{ id: 'mic', kind: 'inmp441', x: 330, y: 330, label: 'MIC1', props: { toneHz: 440, soundLevelDbSpl: 90 } }, ...meterLeds.flatMap((l) => l.comps)],
    wires: [...MIC_WIRES('esp'), ...meterLeds.flatMap((l) => l.wires)],
  }),
};

// ───────────────────────────── 3. I2S speaker tone player ─────────────────────────────
const TONE_CODE = `// I2S Speaker Tone Player
// MAX98357A amplifier on I2S port 0 (16 kHz, 16-bit, stereo). Plays a C major arpeggio in a loop.
// Press "Use my speaker" on the amplifier to hear it. Host volume is capped and fades in.
#include <driver/i2s.h>

const int NOTES[4] = {262, 330, 392, 523};   // C4 E4 G4 C5 in Hz
const int AMPLITUDE = 8000;                  // of 32767

void setup() {
  Serial.begin(115200);
  i2s_config_t cfg = {
    .mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_TX),
    .sample_rate = 16000,
    .bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT,
    .channel_format = I2S_CHANNEL_FMT_RIGHT_LEFT,
    .communication_format = I2S_COMM_FORMAT_STAND_I2S
  };
  i2s_pin_config_t pins = { .bck_io_num = 26, .ws_io_num = 25, .data_out_num = 22, .data_in_num = I2S_PIN_NO_CHANGE };
  i2s_driver_install(I2S_NUM_0, &cfg, 0, NULL);
  i2s_set_pin(I2S_NUM_0, &pins);
  Serial.println("Amplifier ready");
}

void loop() {
  for (int n = 0; n < 4; n++) {
    int hz = NOTES[n];
    Serial.printf("Playing %d Hz\\n", hz);
    for (int block = 0; block < 4; block++) {
      int16_t buf[512];
      for (int i = 0; i < 256; i++) {
        int s = AMPLITUDE * sin(2.0 * 3.14159265 * hz * (block * 256 + i) / 16000.0);
        buf[2 * i] = s;
        buf[2 * i + 1] = s;
      }
      size_t wrote = 0;
      i2s_write(I2S_NUM_0, buf, 1024, &wrote, portMAX_DELAY);
    }
  }
}
`;
const tonePlayer: DemoProjectEntry = {
  id: 'i2s-speaker-tone-player',
  title: 'I2S Speaker Tone Player',
  badge: 'I2S',
  category: 'ESP32 & IoT',
  difficulty: 'Intermediate',
  boardFamily: 'ESP32',
  description: 'ESP32 driving a MAX98357A I2S class-D amplifier with a looping C major arpeggio. The amplifier panel shows the level and frequency, and can play through your real speaker with a volume cap, fade-in and mute.',
  project: project({
    name: 'I2S Speaker Tone Player', boardId: 'esp', boardKind: 'esp32-devkit-v1', group: 'grp-tone', file: 'speaker_tone_player.ino', code: TONE_CODE, libraries: ['ESP-IDF I2S'],
    components: [{ id: 'amp', kind: 'max98357a', x: 330, y: 120, label: 'AMP1', props: { speakerOhms: 4 } }, { id: 'spk', kind: 'speaker-8ohm', x: 560, y: 150, label: 'SPK1', props: {} }],
    wires: [
      wire('i2s', ['esp', 'GPIO26'], ['amp', 'BCLK']), wire('i2s', ['esp', 'GPIO25'], ['amp', 'LRC']), wire('i2s', ['esp', 'GPIO22'], ['amp', 'DIN']),
      wire('power', ['esp', 'VIN'], ['amp', 'VIN']), wire('ground', ['esp', 'GND'], ['amp', 'GND']),
      wire('analog', ['amp', 'SPK+'], ['spk', 'A']), wire('analog', ['amp', 'SPK-'], ['spk', 'B']),
    ],
  }),
};

// ───────────────────────────── 4. Voice-activated LED ─────────────────────────────
const VOICE_CODE = `// Voice-Activated LED
// The INMP441 microphone listens; when the sound is louder than the threshold the LED turns on
// and stays on for one second after the last loud block.
#include <driver/i2s.h>

const int LED_PIN = 2;
const int VOICE_LEVEL = 15;      // parts per thousand of full scale
const int HOLD_MS = 1000;

${READ_PEAK}

long lastLoud = -100000;
bool ledOn = false;

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
${MIC_SETUP}
  Serial.println("Listening");
}

void loop() {
  int level = readLevelPermille();
  if (level >= VOICE_LEVEL) lastLoud = millis();
  bool shouldBeOn = (millis() - lastLoud) < HOLD_MS;
  if (shouldBeOn != ledOn) {
    ledOn = shouldBeOn;
    digitalWrite(LED_PIN, ledOn ? HIGH : LOW);
    Serial.println(ledOn ? "Voice detected: LED on" : "Quiet: LED off");
  }
  delay(50);
}
`;
const voiceLed = led('led1', 'r1', 'led-green', 'esp', 'GPIO2', 420, 120);
const voiceActivated: DemoProjectEntry = {
  id: 'voice-activated-led',
  title: 'Voice-Activated LED',
  badge: 'I2S',
  category: 'ESP32 & IoT',
  difficulty: 'Beginner',
  boardFamily: 'ESP32',
  description: 'An INMP441 microphone listens through I2S and an LED lights while sound is above a threshold, holding for one second. Speak into your real microphone (when you allow it on the part) or change the sound level slider.',
  project: project({
    name: 'Voice-Activated LED', boardId: 'esp', boardKind: 'esp32-devkit-v1', group: 'grp-voice', file: 'voice_activated_led.ino', code: VOICE_CODE, libraries: ['ESP-IDF I2S'],
    components: [{ id: 'mic', kind: 'inmp441', x: 330, y: 300, label: 'MIC1', props: { toneHz: 440, soundLevelDbSpl: 92 } }, ...voiceLed.comps],
    wires: [...MIC_WIRES('esp'), ...voiceLed.wires],
  }),
};


// ───────────────────────────── 5. NFC card reader ─────────────────────────────
const NFC_CODE = `// NFC Card Reader
// PN532 on I2C (SDA 21, SCL 22). Tap a card: the green LED lights and the read is logged.
// Set "Card present" and the card UID on the PN532 to simulate a tap.
#include <Wire.h>
#include <Adafruit_PN532.h>

Adafruit_PN532 nfc(-1, -1);
const int LED_PIN = 2;
int reads = 0;
bool wasPresent = false;

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  Wire.begin(21, 22);
  nfc.begin();
  long version = nfc.getFirmwareVersion();
  if (!version) {
    Serial.println("PN532 not found, check wiring");
    return;
  }
  nfc.SAMConfig();
  Serial.println("PN532 ready, waiting for a card");
}

void loop() {
  uint8_t uid[7];
  uint8_t uidLength = 0;
  bool present = nfc.readPassiveTargetID(0, uid, &uidLength);
  digitalWrite(LED_PIN, present ? HIGH : LOW);
  if (present && !wasPresent) {
    reads++;
    Serial.printf("Card detected, read number %d\\n", reads);
  }
  if (!present && wasPresent) Serial.println("Card removed");
  wasPresent = present;
  delay(100);
}
`;
const nfcLed = led('led1', 'r1', 'led-green', 'esp', 'GPIO2', 420, 250);
const nfcReader: DemoProjectEntry = {
  id: 'nfc-card-reader',
  title: 'NFC Card Reader',
  badge: 'NFC',
  category: 'ESP32 & IoT',
  difficulty: 'Intermediate',
  boardFamily: 'ESP32',
  description: 'ESP32 reading ISO14443A cards with a PN532 module over I2C. A green LED lights while a card is in range and every tap is counted in the serial monitor. Set the card UID on the PN532 to try different cards.',
  project: project({
    name: 'NFC Card Reader', boardId: 'esp', boardKind: 'esp32-devkit-v1', group: 'grp-nfc', file: 'nfc_card_reader.ino', code: NFC_CODE, libraries: ['Adafruit PN532'],
    components: [{ id: 'nfc', kind: 'pn532-nfc', x: 340, y: 60, label: 'NFC1', props: { cardPresent: true, cardUid: '04:5B:2C:6A:91:4E:80' } }, ...nfcLed.comps],
    wires: [
      wire('power', ['esp', '3V3'], ['nfc', 'VCC']), wire('ground', ['esp', 'GND'], ['nfc', 'GND']),
      wire('i2c', ['esp', 'GPIO21'], ['nfc', 'SDA']), wire('i2c', ['esp', 'GPIO22'], ['nfc', 'SCL']), ...nfcLed.wires,
    ],
  }),
};

// ───────────────────────────── 6. Motion-triggered vibration alert ─────────────────────────────
const MOTION_CODE = `// Motion-Triggered Vibration Alert
// An HC-SR501 PIR sensor on GPIO27 starts a vibration motor for two seconds.
// The motor is switched by a 2N2222 transistor with a flyback diode, so the GPIO never drives it directly.
const int PIR_PIN = 27;
const int MOTOR_PIN = 26;
const int BUZZ_MS = 2000;

long buzzUntil = 0;
bool buzzing = false;
int alerts = 0;

void setup() {
  Serial.begin(115200);
  pinMode(PIR_PIN, INPUT);
  pinMode(MOTOR_PIN, OUTPUT);
  Serial.println("PIR warming up, alert ready");
}

void loop() {
  if (digitalRead(PIR_PIN) == HIGH) {
    if (!buzzing) {
      alerts++;
      Serial.printf("Motion detected, alert number %d\\n", alerts);
    }
    buzzing = true;
    buzzUntil = millis() + BUZZ_MS;
  }
  if (buzzing && millis() > buzzUntil) {
    buzzing = false;
    Serial.println("Alert finished");
  }
  digitalWrite(MOTOR_PIN, buzzing ? HIGH : LOW);
  delay(20);
}
`;
const motionAlert: DemoProjectEntry = {
  id: 'motion-triggered-vibration-alert',
  title: 'Motion-Triggered Vibration Alert',
  badge: 'Sensor',
  category: 'ESP32 & IoT',
  difficulty: 'Beginner',
  boardFamily: 'ESP32',
  description: 'A PIR motion sensor wakes a vibration motor for two seconds. The motor runs from a 2N2222 transistor with a 1N4007 flyback diode and a base resistor, the standard way to drive a small motor from a GPIO pin.',
  project: project({
    name: 'Motion-Triggered Vibration Alert', boardId: 'esp', boardKind: 'esp32-devkit-v1', group: 'grp-motion', file: 'motion_alert.ino', code: MOTION_CODE, libraries: [],
    components: [
      { id: 'pir', kind: 'pir-hcsr501', x: 330, y: 60, label: 'PIR1', props: { motion: true } },
      { id: 'rb', kind: 'resistor', x: 330, y: 230, label: 'R1', props: { resistance: 1000 } },
      { id: 'q1', kind: 'bjt-2n2222', x: 470, y: 230, label: 'Q1', props: {} },
      { id: 'd1', kind: 'diode-1n4007', x: 600, y: 160, label: 'D1', props: {} },
      { id: 'vib', kind: 'vibration-motor-rcd1027', x: 600, y: 260, label: 'M1', props: {} },
    ],
    wires: [
      wire('power', ['esp', 'VIN'], ['pir', 'VCC']), wire('ground', ['esp', 'GND'], ['pir', 'GND']), wire('digital', ['pir', 'OUT'], ['esp', 'GPIO27']),
      wire('digital', ['esp', 'GPIO26'], ['rb', 'A']), wire('digital', ['rb', 'B'], ['q1', 'B']), wire('ground', ['q1', 'E'], ['esp', 'GND']),
      wire('power', ['esp', 'VIN'], ['vib', 'A']), wire('digital', ['vib', 'B'], ['q1', 'C']),
      wire('digital', ['d1', 'A'], ['q1', 'C']), wire('power', ['d1', 'B'], ['esp', 'VIN']),
    ],
  }),
};

// ───────────────────────────── 7. OLED clock with RTC ─────────────────────────────
const CLOCK_CODE = `// OLED Clock with RTC
// DS3231 real-time clock and SSD1306 OLED share the I2C bus (SDA 21, SCL 22).
// The RTC is set once if it lost power; the time is shown on the OLED and in the serial monitor each second.
#include <Wire.h>
#include <RTClib.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

RTC_DS3231 rtc;
Adafruit_SSD1306 display(128, 64, &Wire, -1);

void print2(int v) {
  if (v < 10) display.print("0");
  display.print(v);
}

void setup() {
  Serial.begin(115200);
  Wire.begin(21, 22);
  if (!rtc.begin()) {
    Serial.println("RTC not found, check wiring");
    return;
  }
  if (rtc.lostPower()) {
    rtc.adjust(DateTime(2026, 11, 26, 8, 30, 0));
    Serial.println("RTC was reset, time set to 08:30:00");
  }
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println("OLED not found, check wiring");
    return;
  }
  Serial.println("Clock ready");
}

void loop() {
  DateTime now = rtc.now();
  display.clearDisplay();
  display.setTextSize(2);
  display.setTextColor(1);
  display.setCursor(8, 10);
  print2(now.hour());
  display.print(":");
  print2(now.minute());
  display.print(":");
  print2(now.second());
  display.setTextSize(1);
  display.setCursor(8, 44);
  display.print(now.year());
  display.print("-");
  print2(now.month());
  display.print("-");
  print2(now.day());
  display.display();
  Serial.printf("%04d-%02d-%02d %02d:%02d:%02d\\n", now.year(), now.month(), now.day(), now.hour(), now.minute(), now.second());
  delay(1000);
}
`;
const oledClock: DemoProjectEntry = {
  id: 'oled-clock-with-rtc',
  title: 'OLED Clock with RTC',
  badge: 'I2C',
  category: 'ESP32 & IoT',
  difficulty: 'Intermediate',
  boardFamily: 'ESP32',
  description: 'A DS3231 battery-backed clock and a 128x64 SSD1306 OLED on one shared I2C bus. The time and date are drawn on the screen and logged to serial every second. The RTC keeps time when the board is off.',
  project: project({
    name: 'OLED Clock with RTC', boardId: 'esp', boardKind: 'esp32-devkit-v1', group: 'grp-clock', file: 'oled_clock.ino', code: CLOCK_CODE, libraries: ['Adafruit SSD1306', 'Adafruit GFX Library', 'RTClib'],
    components: [
      { id: 'oled', kind: 'oled-ssd1306-i2c', x: 340, y: 40, label: 'OLED1', props: {} },
      { id: 'rtc', kind: 'ds3231-rtc', x: 340, y: 260, label: 'RTC1', props: { temperatureC: 24 } },
    ],
    wires: [
      wire('power', ['esp', '3V3'], ['oled', 'VCC']), wire('ground', ['esp', 'GND'], ['oled', 'GND']),
      wire('i2c', ['esp', 'GPIO21'], ['oled', 'SDA']), wire('i2c', ['esp', 'GPIO22'], ['oled', 'SCL']),
      wire('power', ['esp', '3V3'], ['rtc', 'VCC']), wire('ground', ['esp', 'GND'], ['rtc', 'GND']),
      wire('i2c', ['esp', 'GPIO21'], ['rtc', 'SDA']), wire('i2c', ['esp', 'GPIO22'], ['rtc', 'SCL']),
    ],
  }),
};

// ───────────────────────────── 8. LED strip controller ─────────────────────────────
const STRIP_CODE = `// LED Strip Controller
// 8-pixel NeoPixel strip on GPIO5. The button on GPIO4 cycles the colour,
// the potentiometer on GPIO34 sets the brightness.
#include <Adafruit_NeoPixel.h>

const int STRIP_PIN = 5;
const int BUTTON_PIN = 4;
const int POT_PIN = 34;
const int NUM_PIXELS = 8;

Adafruit_NeoPixel strip(NUM_PIXELS, STRIP_PIN, NEO_GRB + NEO_KHZ800);

const int COLORS[4][3] = {{255, 0, 0}, {0, 255, 0}, {0, 0, 255}, {255, 160, 0}};
const char* NAMES[4] = {"red", "green", "blue", "amber"};
int mode = 0;
bool lastPressed = false;
int lastBrightness = -1;

void draw() {
  int b = map(analogRead(POT_PIN), 0, 4095, 0, 255);
  for (int i = 0; i < NUM_PIXELS; i++) {
    strip.setPixelColor(i, COLORS[mode][0] * b / 255, COLORS[mode][1] * b / 255, COLORS[mode][2] * b / 255);
  }
  strip.show();
  if (b / 8 != lastBrightness) {
    lastBrightness = b / 8;
    Serial.printf("Colour %s, brightness %d of 255\\n", NAMES[mode], b);
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  strip.begin();
  Serial.println("Strip ready");
  draw();
}

void loop() {
  bool pressed = digitalRead(BUTTON_PIN) == LOW;
  if (pressed && !lastPressed) {
    mode = (mode + 1) % 4;
    lastBrightness = -1;
  }
  lastPressed = pressed;
  draw();
  delay(30);
}
`;
const ledStrip: DemoProjectEntry = {
  id: 'led-strip-controller',
  title: 'LED Strip Controller',
  badge: 'NeoPixel',
  category: 'ESP32 & IoT',
  difficulty: 'Beginner',
  boardFamily: 'ESP32',
  description: 'An 8-pixel WS2812 strip driven from one GPIO. A pushbutton steps through four colours and a potentiometer sets the brightness, with the current choice logged to serial.',
  project: project({
    name: 'LED Strip Controller', boardId: 'esp', boardKind: 'esp32-devkit-v1', group: 'grp-strip', file: 'led_strip_controller.ino', code: STRIP_CODE, libraries: ['Adafruit NeoPixel'],
    components: [
      { id: 'strip', kind: 'neopixel-strip-8', x: 340, y: 40, label: 'LEDS1', props: {} },
      { id: 'btn', kind: 'pushbutton', x: 340, y: 200, label: 'SW1', props: {} },
      { id: 'pot', kind: 'potentiometer', x: 340, y: 320, label: 'RV1', props: {} },
    ],
    wires: [
      wire('power', ['esp', 'VIN'], ['strip', 'VCC']), wire('ground', ['esp', 'GND'], ['strip', 'GND']), wire('digital', ['esp', 'GPIO5'], ['strip', 'DIN']),
      wire('digital', ['esp', 'GPIO4'], ['btn', 'A']), wire('ground', ['btn', 'B'], ['esp', 'GND']),
      wire('power', ['esp', '3V3'], ['pot', 'VCC']), wire('ground', ['esp', 'GND'], ['pot', 'GND']), wire('analog', ['pot', 'SIG'], ['esp', 'GPIO34']),
    ],
  }),
};

// ───────────────────────────── 9. Data logger to SD card ─────────────────────────────
const LOGGER_CODE = `// Data Logger to SD Card
// Every second the potentiometer on GPIO34 (a stand-in for any analog sensor) is read and one CSV line
// "seconds,raw,millivolts" is appended to /DATA.CSV on the microSD card (VSPI: SCK 18, MISO 19, MOSI 23, CS 5).
// File names use the 8.3 format. The LED on GPIO2 flashes on every write.
#include <SPI.h>
#include <SD.h>

const int CS_PIN = 5;
const int SENSOR_PIN = 34;
const int LED_PIN = 2;
int lines = 0;

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  if (!SD.begin(CS_PIN)) {
    Serial.println("SD card not found, check wiring and power");
    return;
  }
  File f = SD.open("/DATA.CSV", FILE_WRITE);
  if (f) {
    f.println("seconds,raw,millivolts");
    f.close();
  }
  Serial.println("SD card ready, logging to /DATA.CSV");
}

void loop() {
  int raw = analogRead(SENSOR_PIN);
  int mv = raw * 3300 / 4095;
  File f = SD.open("/DATA.CSV", FILE_WRITE);
  if (!f) {
    Serial.println("Could not open /DATA.CSV");
    delay(1000);
    return;
  }
  f.print(millis() / 1000);
  f.print(",");
  f.print(raw);
  f.print(",");
  f.println(mv);
  f.close();
  lines++;
  digitalWrite(LED_PIN, HIGH);
  Serial.printf("Logged line %d: raw %d, %d mV\\n", lines, raw, mv);
  delay(100);
  digitalWrite(LED_PIN, LOW);
  delay(900);
}
`;
const loggerLed = led('led1', 'r1', 'led-green', 'esp', 'GPIO2', 560, 40);
const dataLogger: DemoProjectEntry = {
  id: 'data-logger-to-sd-card',
  title: 'Data Logger to SD Card',
  badge: 'Storage',
  category: 'ESP32 & IoT',
  difficulty: 'Intermediate',
  boardFamily: 'ESP32',
  description: 'ESP32 logging an analog reading to a CSV file on a microSD card over SPI once a second, with an LED that flashes on every write. The card only mounts when CS, SCK, MOSI, MISO and power are wired correctly, like the real module.',
  project: project({
    name: 'Data Logger to SD Card', boardId: 'esp', boardKind: 'esp32-devkit-v1', group: 'grp-logger', file: 'data_logger.ino', code: LOGGER_CODE, libraries: ['SD', 'SPI'],
    components: [
      { id: 'sd', kind: 'microsd-module', x: 340, y: 40, label: 'SD1', props: {} },
      { id: 'pot', kind: 'potentiometer', x: 340, y: 300, label: 'RV1', props: {} },
      ...loggerLed.comps,
    ],
    wires: [
      wire('digital', ['esp', 'GPIO5'], ['sd', 'CS']), wire('digital', ['esp', 'GPIO18'], ['sd', 'SCK']),
      wire('digital', ['esp', 'GPIO23'], ['sd', 'MOSI']), wire('digital', ['esp', 'GPIO19'], ['sd', 'MISO']),
      wire('power', ['esp', '3V3'], ['sd', 'VCC']), wire('ground', ['esp', 'GND'], ['sd', 'GND']),
      wire('power', ['esp', '3V3'], ['pot', 'VCC']), wire('ground', ['esp', 'GND'], ['pot', 'GND']), wire('analog', ['pot', 'SIG'], ['esp', 'GPIO34']),
      ...loggerLed.wires,
    ],
  }),
};


// ───────────────────────────── 10. SH1106 analog gauge ─────────────────────────────
const GAUGE_CODE = `// SH1106 Analog Gauge
// SH1106 1.3" OLED on I2C (SDA 21, SCL 22) shows a potentiometer reading as a number
// and a bar graph, refreshed four times a second.
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SH110X.h>

Adafruit_SH1106G display(128, 64, &Wire, -1);
const int POT_PIN = 34;

void setup() {
  Serial.begin(115200);
  Wire.begin(21, 22);
  if (!display.begin(0x3C, true)) {
    Serial.println("SH1106 not found, check wiring");
    return;
  }
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SH110X_WHITE);
  display.setCursor(18, 4);
  display.println("SH1106 Analog Gauge");
  display.display();
  Serial.println("SH1106 gauge ready");
}

void loop() {
  int raw = analogRead(POT_PIN);
  int pct = raw * 100 / 4095;
  display.fillRect(0, 16, 128, 48, SH110X_BLACK);
  display.setTextSize(2);
  display.setCursor(8, 22);
  display.print(pct);
  display.print("%");
  display.drawRect(0, 46, 128, 12, SH110X_WHITE);
  display.fillRect(2, 48, pct * 124 / 100, 8, SH110X_WHITE);
  display.display();
  Serial.printf("pot=%d pct=%d\n", raw, pct);
  delay(250);
}
`;
const sh1106Gauge: DemoProjectEntry = {
  id: 'sh1106-analog-gauge',
  title: 'SH1106 Analog Gauge',
  badge: 'Display',
  category: 'ESP32 & IoT',
  difficulty: 'Beginner',
  boardFamily: 'ESP32',
  description: 'ESP32 reading a potentiometer and drawing the value as a number and bar graph on a 1.3-inch SH1106 OLED over I2C. The display stays blank until VCC, GND, SDA and SCL are wired, like the real 4-pin module.',
  project: project({
    name: 'SH1106 Analog Gauge', boardId: 'esp', boardKind: 'esp32-devkit-v1', group: 'grp-gauge', file: 'sh1106_gauge.ino', code: GAUGE_CODE, libraries: ['Wire', 'Adafruit_GFX', 'Adafruit_SH110X'],
    components: [
      { id: 'oled', kind: 'oled-sh1106-i2c', x: 340, y: 40, label: 'OLED1', props: {} },
      { id: 'pot', kind: 'potentiometer', x: 340, y: 300, label: 'RV1', props: {} },
    ],
    wires: [
      wire('i2c', ['esp', 'GPIO22'], ['oled', 'SCL']), wire('i2c', ['esp', 'GPIO21'], ['oled', 'SDA']),
      wire('power', ['esp', '3V3'], ['oled', 'VCC']), wire('ground', ['esp', 'GND'], ['oled', 'GND']),
      wire('power', ['esp', '3V3'], ['pot', 'VCC']), wire('ground', ['esp', 'GND'], ['pot', 'GND']), wire('analog', ['pot', 'SIG'], ['esp', 'GPIO34']),
    ],
  }),
};

// ───────────────────────────── 11. NTAG215 access badge ─────────────────────────────
const BADGE_CODE = `// NTAG215 Access Badge
// PN532 on I2C (SDA 21, SCL 22) polls for a badge. The real NTAG215 card part on the
// canvas acts as the badge: move it within 3 cm of the reader antenna to tap.
// The authorized UID grants access (green LED), anything else is denied.
#include <Wire.h>
#include <Adafruit_PN532.h>

Adafruit_PN532 nfc(-1, -1);
const int LED_OK = 2;
const int LED_NO = 4;
const uint8_t BADGE_UID[7] = { 0x04, 0x5B, 0x2C, 0x6A, 0x91, 0x4E, 0x80 };

void setup() {
  Serial.begin(115200);
  pinMode(LED_OK, OUTPUT);
  pinMode(LED_NO, OUTPUT);
  Wire.begin(21, 22);
  nfc.begin();
  long version = nfc.getFirmwareVersion();
  if (!version) {
    Serial.println("PN532 not found, check wiring");
    return;
  }
  nfc.SAMConfig();
  Serial.println("Access reader ready, tap the NTAG215 badge");
}

void loop() {
  uint8_t uid[7];
  uint8_t uidLength = 0;
  if (nfc.readPassiveTargetID(0, uid, &uidLength)) {
    // Byte loop, not memcmp: the interpreter's C library has no memcmp.
    bool granted = uidLength == 7;
    for (int i = 0; i < 7 && granted; i++) if (uid[i] != BADGE_UID[i]) granted = false;
    digitalWrite(LED_OK, granted ? HIGH : LOW);
    digitalWrite(LED_NO, granted ? LOW : HIGH);
    Serial.print("Badge UID");
    for (int i = 0; i < uidLength; i++) Serial.printf(" %02X", uid[i]);
    Serial.println(granted ? " -> access granted" : " -> access denied");
    delay(1000);
    digitalWrite(LED_OK, LOW);
    digitalWrite(LED_NO, LOW);
  }
  delay(100);
}
`;
const badgeOkLed = led('led1', 'r1', 'led-green', 'esp', 'GPIO2', 560, 40);
const badgeNoLed = led('led2', 'r2', 'led-red', 'esp', 'GPIO4', 560, 140);
const ntagBadge: DemoProjectEntry = {
  id: 'ntag215-access-badge',
  title: 'NTAG215 Access Badge',
  badge: 'NFC',
  category: 'ESP32 & IoT',
  difficulty: 'Intermediate',
  boardFamily: 'ESP32',
  description: 'ESP32 access reader built on a PN532: drag the real NTAG215 card part next to the reader antenna and the firmware compares its UID against the authorized badge, lighting the green LED for a match or red otherwise.',
  project: project({
    name: 'NTAG215 Access Badge', boardId: 'esp', boardKind: 'esp32-devkit-v1', group: 'grp-badge', file: 'ntag215_badge.ino', code: BADGE_CODE, libraries: ['Wire', 'Adafruit_PN532'],
    components: [
      { id: 'nfc', kind: 'pn532-nfc', x: 340, y: 40, label: 'NFC1', props: {} },
      { id: 'tag', kind: 'ntag215-card', x: 352, y: 82, label: 'TAG1', props: {} },
      ...badgeOkLed.comps,
      ...badgeNoLed.comps,
    ],
    wires: [
      wire('i2c', ['esp', 'GPIO22'], ['nfc', 'SCL']), wire('i2c', ['esp', 'GPIO21'], ['nfc', 'SDA']),
      wire('power', ['esp', '3V3'], ['nfc', 'VCC']), wire('ground', ['esp', 'GND'], ['nfc', 'GND']),
      ...badgeOkLed.wires,
      ...badgeNoLed.wires,
    ],
  }),
};

export const IOT_SAMPLE_PROJECTS: DemoProjectEntry[] = [
  cameraViewer, micMeter, tonePlayer, voiceActivated, nfcReader, motionAlert, oledClock, ledStrip, dataLogger,
  sh1106Gauge, ntagBadge,
];

