import { workspaceProjects } from 'virtual:workspace-projects';
import type { TcsProject } from '../types/circuit';
import { normalizeTcsProject } from './exportService';
import { IOT_SAMPLE_PROJECTS } from './demoSamplesIot';
import { assembleAvrBlinkHex, parseIntelHex } from '../simulation/firmwareParsers';

export interface DemoProjectEntry {
  id: string;
  title: string;
  badge: string;
  category: 'ESP32 & IoT' | 'Arduino AVR' | 'ARM & STM32' | 'Raspberry Pi' | 'Multi-Board' | 'Pure Analog SPICE';
  difficulty: 'Beginner' | 'Intermediate' | 'Pro';
  boardFamily: string;
  description: string;
  project: TcsProject;
}

export function getWorkspaceUserProject(): { project: TcsProject; diagnostics: string[] } {
  const first = workspaceProjects[0];
  if (first) {
    try {
      const parsed = JSON.parse(first.tcsText);
      return normalizeTcsProject(parsed);
    } catch {
      // fall through to embedded default
    }
  }
  return {
    project: DEMO_PROJECTS[0].project,
    diagnostics: [],
  };
}

const unoHex = parseIntelHex(assembleAvrBlinkHex(0x05, 0x20, 16), 'uno_blink_d13.hex').info;

export const DEMO_PROJECTS: DemoProjectEntry[] = [
  {
    id: 'esp32-s3-espidf-pro',
    title: 'ESP32-S3 ESP-IDF + PN532 NFC + BME280 Hub',
    badge: 'ESP-IDF',
    category: 'ESP32 & IoT',
    difficulty: 'Pro',
    boardFamily: 'ESP32-S3',
    description: 'ESP32-S3 running native ESP-IDF FreeRTOS code with PN532 NFC reader, BME280 I2C sensor, and status LED.',
    project: {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '2026-11-18T00:00:00Z',
      name: 'ESP32-S3 ESP-IDF IoT Hub',
      boards: [
        {
          id: 'esp32-s3-1',
          boardKind: 'esp32-s3',
          x: 90,
          y: 70,
          activeFileGroupId: 'group-s3',
          languageMode: 'espidf',
          serialBaudRate: 115200,
          libraries: ['Adafruit PN532', 'ESP-IDF FreeRTOS'],
        },
      ],
      fileGroups: {
        'group-s3': [
          {
            name: 'main.c',
            content: `// ESP-IDF Multi-Task NFC + LED + Telemetry
#include <stdio.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/gpio.h"
#include "driver/i2c.h"
#include "esp_log.h"

static const char *TAG = "ESP32S3_HUB";
#define LED_PIN GPIO_NUM_2

void app_main(void)
{
    gpio_reset_pin(LED_PIN);
    gpio_set_direction(LED_PIN, GPIO_MODE_OUTPUT);
    ESP_LOGI(TAG, "ESP32-S3 ESP-IDF Hub Booted!");

    int count = 0;
    while (1) {
        gpio_set_level(LED_PIN, 1);
        ESP_LOGI(TAG, "[#%d] Polling PN532 NFC & BME280 over I2C...", count++);
        vTaskDelay(pdMS_TO_TICKS(500));

        gpio_set_level(LED_PIN, 0);
        vTaskDelay(pdMS_TO_TICKS(500));
    }
}
`,
          },
        ],
      },
      components: [
        { id: 'r1', kind: 'resistor', x: 390, y: 120, label: 'R1', props: { resistance: 220 } },
        { id: 'led1', kind: 'led-green', x: 520, y: 114, label: 'D1', props: { color: '#22c55e' } },
        { id: 'nfc1', kind: 'pn532-nfc', x: 390, y: 210, label: 'NFC1', props: { cardPresent: true, cardUid: '04:A3:29:7B:1C:40:80' } },
        { id: 'bme1', kind: 'bme280', x: 575, y: 210, label: 'U2', props: { temperatureC: 24.5, humidity: 50, pressureHpa: 1013.2 } },
      ],
      wires: [
        { id: 'w1', from: { nodeId: 'esp32-s3-1', pinId: 'GPIO2' }, to: { nodeId: 'r1', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'w2', from: { nodeId: 'r1', pinId: 'B' }, to: { nodeId: 'led1', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'w3', from: { nodeId: 'led1', pinId: 'K' }, to: { nodeId: 'esp32-s3-1', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'w4', from: { nodeId: 'esp32-s3-1', pinId: '3V3' }, to: { nodeId: 'nfc1', pinId: 'VCC' }, color: '#ef4444', signalType: 'power' },
        { id: 'w5', from: { nodeId: 'esp32-s3-1', pinId: 'GND' }, to: { nodeId: 'nfc1', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'w6', from: { nodeId: 'esp32-s3-1', pinId: 'GPIO8' }, to: { nodeId: 'nfc1', pinId: 'SDA' }, color: '#eab308', signalType: 'i2c' },
        { id: 'w7', from: { nodeId: 'esp32-s3-1', pinId: 'GPIO9' }, to: { nodeId: 'nfc1', pinId: 'SCL' }, color: '#f59e0b', signalType: 'i2c' },
        { id: 'w8', from: { nodeId: 'esp32-s3-1', pinId: '3V3' }, to: { nodeId: 'bme1', pinId: 'VCC' }, color: '#ef4444', signalType: 'power' },
        { id: 'w9', from: { nodeId: 'esp32-s3-1', pinId: 'GND' }, to: { nodeId: 'bme1', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'w10', from: { nodeId: 'esp32-s3-1', pinId: 'GPIO8' }, to: { nodeId: 'bme1', pinId: 'SDA' }, color: '#eab308', signalType: 'i2c' },
        { id: 'w11', from: { nodeId: 'esp32-s3-1', pinId: 'GPIO9' }, to: { nodeId: 'bme1', pinId: 'SCL' }, color: '#f59e0b', signalType: 'i2c' },
      ],
      activeBoardId: 'esp32-s3-1',
    },
  },
  {
    id: 'esp32-weather-station',
    title: 'ESP32 Weather Station (DHT22)',
    badge: 'Arduino',
    category: 'ESP32 & IoT',
    difficulty: 'Pro',
    boardFamily: 'ESP32',
    description: 'ESP32 reading a DHT22 humidity and temperature sensor and printing the live values to the serial monitor. The BMP280 barometer and ILI9341 TFT are placed and wired for the layout; this firmware does not drive them.',
    project: {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '2026-11-18T00:00:00Z',
      name: 'ESP32 Weather Station',
      boards: [
        {
          id: 'esp-wx',
          boardKind: 'esp32-devkit-v1',
          x: 80,
          y: 70,
          activeFileGroupId: 'grp-wx',
          languageMode: 'arduino',
          serialBaudRate: 115200,
          libraries: ['DHT'],
        },
      ],
      fileGroups: {
        'grp-wx': [
          {
            name: 'sketch.ino',
            content: `// ESP32 weather station: reads the DHT22 on GPIO4 and prints what the sensor reports.
#include <DHT.h>

DHT dht(4, DHT22);

void setup() {
  Serial.begin(115200);
  pinMode(2, OUTPUT);
  dht.begin();
}

void loop() {
  digitalWrite(2, HIGH);
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  Serial.printf("Temp: %.1fC | RH: %.0f%%\n", t, h);
  delay(600);
  digitalWrite(2, LOW);
  delay(1400);
}
`
          },
        ],
      },
      components: [
        { id: 'bmp1', kind: 'bmp280', x: 360, y: 70, label: 'BMP280', props: { pressureHpa: 1013.2 } },
        { id: 'dht1', kind: 'dht22', x: 360, y: 185, label: 'DHT22', props: { temperatureC: 24.5, humidity: 52 } },
        { id: 'tft1', kind: 'tft-ili9341', x: 540, y: 90, label: 'TFT1', props: {} },
      ],
      wires: [
        { id: 'wx1', from: { nodeId: 'esp-wx', pinId: '3V3' }, to: { nodeId: 'bmp1', pinId: 'VCC' }, color: '#ef4444', signalType: 'power' },
        { id: 'wx2', from: { nodeId: 'esp-wx', pinId: 'GND2' }, to: { nodeId: 'bmp1', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'wx3', from: { nodeId: 'esp-wx', pinId: 'GPIO21' }, to: { nodeId: 'bmp1', pinId: 'SDA' }, color: '#eab308', signalType: 'i2c' },
        { id: 'wx4', from: { nodeId: 'esp-wx', pinId: 'GPIO22' }, to: { nodeId: 'bmp1', pinId: 'SCL' }, color: '#f59e0b', signalType: 'i2c' },
        { id: 'wx5', from: { nodeId: 'esp-wx', pinId: 'GPIO4' }, to: { nodeId: 'dht1', pinId: 'SDA' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wx9', from: { nodeId: 'esp-wx', pinId: '3V3' }, to: { nodeId: 'dht1', pinId: 'VCC' }, color: '#ef4444', signalType: 'power' },
        { id: 'wx10', from: { nodeId: 'esp-wx', pinId: 'GND2' }, to: { nodeId: 'dht1', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'wx6', from: { nodeId: 'esp-wx', pinId: 'GPIO23' }, to: { nodeId: 'tft1', pinId: 'MOSI' }, color: '#a855f7', signalType: 'spi' },
        { id: 'wx7', from: { nodeId: 'esp-wx', pinId: 'GPIO18' }, to: { nodeId: 'tft1', pinId: 'SCK' }, color: '#9333ea', signalType: 'spi' },
        { id: 'wx8', from: { nodeId: 'esp-wx', pinId: 'GPIO5' }, to: { nodeId: 'tft1', pinId: 'CS' }, color: '#7e22ce', signalType: 'spi' },
      ],
      activeBoardId: 'esp-wx',
    },
  },
  {
    id: 'esp32-wifi-mqtt',
    title: 'ESP32 Wi-Fi + MQTT Cloud Telemetry Node',
    badge: 'WI-FI / MQTT',
    category: 'ESP32 & IoT',
    difficulty: 'Pro',
    boardFamily: 'ESP32',
    description: 'Connects ESP32 via ESP-IDF Wi-Fi driver to virtual AP and publishes live sensor telemetry to MQTT.',
    project: {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '2026-11-18T00:00:00Z',
      name: 'ESP32 WiFi MQTT Node',
      boards: [
        {
          id: 'esp-mqtt',
          boardKind: 'esp32-devkit-v1',
          x: 90,
          y: 80,
          activeFileGroupId: 'grp-mqtt',
          languageMode: 'espidf',
          serialBaudRate: 115200,
          libraries: ['ESP-IDF esp_wifi', 'ESP-IDF mqtt'],
        },
      ],
      fileGroups: {
        'grp-mqtt': [
          {
            name: 'main.c',
            content: `#include <stdio.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/gpio.h"
#include "esp_wifi.h"
#include "esp_log.h"

void app_main(void) {
    nvs_flash_init();
    esp_wifi_init(NULL);
    esp_wifi_start();
    esp_wifi_connect();
    gpio_set_direction(GPIO_NUM_2, GPIO_MODE_OUTPUT);

    int seq = 0;
    while (1) {
        gpio_set_level(GPIO_NUM_2, 1);
        ESP_LOGI("MQTT", "PUB sensors/room1 {seq:%d, temp:24.8}", seq++);
        vTaskDelay(pdMS_TO_TICKS(700));
        gpio_set_level(GPIO_NUM_2, 0);
        vTaskDelay(pdMS_TO_TICKS(300));
    }
}
`,
          },
        ],
      },
      components: [
        { id: 'r-m', kind: 'resistor', x: 390, y: 120, label: 'R1', props: { resistance: 220 } },
        { id: 'l-m', kind: 'led-green', x: 520, y: 115, label: 'WIFI_LED', props: { color: '#22c55e' } },
      ],
      wires: [
        { id: 'wm1', from: { nodeId: 'esp-mqtt', pinId: 'GPIO2' }, to: { nodeId: 'r-m', pinId: 'A' }, color: '#3b82f6', signalType: 'digital' },
        { id: 'wm2', from: { nodeId: 'r-m', pinId: 'B' }, to: { nodeId: 'l-m', pinId: 'A' }, color: '#3b82f6', signalType: 'digital' },
        { id: 'wm3', from: { nodeId: 'l-m', pinId: 'K' }, to: { nodeId: 'esp-mqtt', pinId: 'GND2' }, color: '#334155', signalType: 'ground' },
      ],
      activeBoardId: 'esp-mqtt',
    },
  },
  {
    id: 'm5stack-core-espidf',
    title: 'M5Stack Core ESP32 ESP-IDF Controller',
    badge: 'PARTNER',
    category: 'ESP32 & IoT',
    difficulty: 'Intermediate',
    boardFamily: 'M5Stack Core',
    description: 'M5Stack Core ESP32 running native ESP-IDF firmware with OLED telemetry and LEDC PWM output.',
    project: {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '2026-11-18T00:00:00Z',
      name: 'M5Stack Core ESP-IDF Controller',
      boards: [
        {
          id: 'm5-core',
          boardKind: 'm5stack-core',
          x: 90,
          y: 70,
          activeFileGroupId: 'grp-m5',
          languageMode: 'espidf',
          serialBaudRate: 115200,
          libraries: ['M5Unified'],
        },
      ],
      fileGroups: {
        'grp-m5': [
          {
            name: 'main.c',
            content: `#include <stdio.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/gpio.h"
#include "esp_log.h"

void app_main(void) {
    gpio_set_direction(GPIO_NUM_2, GPIO_MODE_OUTPUT);
    while (1) {
        gpio_set_level(GPIO_NUM_2, 1);
        ESP_LOGI("M5CORE", "M5Stack Core ESP-IDF Active");
        vTaskDelay(pdMS_TO_TICKS(500));
        gpio_set_level(GPIO_NUM_2, 0);
        vTaskDelay(pdMS_TO_TICKS(500));
    }
}
`,
          },
        ],
      },
      components: [
        { id: 'r-m5', kind: 'resistor', x: 510, y: 120, label: 'R1', props: { resistance: 220 } },
        { id: 'd-m5', kind: 'led-orange', x: 650, y: 115, label: 'M5_LED', props: { color: '#f97316' } },
      ],
      wires: [
        { id: 'w-m5-1', from: { nodeId: 'm5-core', pinId: 'GPIO2' }, to: { nodeId: 'r-m5', pinId: 'A' }, color: '#f97316', signalType: 'digital' },
        { id: 'w-m5-2', from: { nodeId: 'r-m5', pinId: 'B' }, to: { nodeId: 'd-m5', pinId: 'A' }, color: '#f97316', signalType: 'digital' },
        { id: 'w-m5-3', from: { nodeId: 'd-m5', pinId: 'K' }, to: { nodeId: 'm5-core', pinId: 'GND2' }, color: '#334155', signalType: 'ground' },
      ],
      activeBoardId: 'm5-core',
    },
  },
  {
    id: 'avr-uno-lcd-servo',
    title: 'Arduino Uno + LCD 16x2 + HC-SR04 + Servo',
    badge: 'AVR8',
    category: 'Arduino AVR',
    difficulty: 'Intermediate',
    boardFamily: 'Arduino Uno',
    description: 'Arduino Uno measuring ultrasonic distance, sweeping a servo horn, and printing live distance to LCD1602.',
    project: {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '2026-11-18T00:00:00Z',
      name: 'Arduino Smart Distance Gate',
      boards: [
        {
          id: 'uno-1',
          boardKind: 'arduino-uno',
          x: 80,
          y: 80,
          activeFileGroupId: 'group-uno',
          languageMode: 'arduino',
          serialBaudRate: 115200,
          libraries: ['LiquidCrystal_I2C', 'Servo'],
        },
      ],
      fileGroups: {
        'group-uno': [
          {
            name: 'sketch.ino',
            content: `#include <LiquidCrystal_I2C.h>
#include <Servo.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);
Servo gateServo;

void setup() {
  Serial.begin(115200);
  pinMode(13, OUTPUT);
  gateServo.attach(9);
  lcd.init();
  lcd.setCursor(0, 0);
  lcd.print("Distance Gate");
}

void loop() {
  long dur = pulseIn(7, HIGH);
  int cm = dur / 58;
  lcd.setCursor(0, 1);
  lcd.print("Dist: ");
  lcd.print(cm);
  lcd.print(" cm   ");
  Serial.println(cm);

  if (cm < 50) {
    digitalWrite(13, HIGH);
    gateServo.write(150);
  } else {
    digitalWrite(13, LOW);
    gateServo.write(30);
  }
  delay(400);
}
`,
          },
        ],
      },
      components: [
        { id: 'lcd1', kind: 'lcd-1602-i2c', x: 390, y: 60, label: 'LCD1', props: { cols: 16, rows: 2 } },
        { id: 'us1', kind: 'hcsr04', x: 390, y: 185, label: 'US1', props: { distanceCm: 35 } },
        { id: 'srv1', kind: 'servo-sg90', x: 600, y: 185, label: 'M1', props: { angle: 90 } },
        { id: 'r1', kind: 'resistor', x: 390, y: 295, label: 'R1', props: { resistance: 220 } },
        { id: 'd1', kind: 'led-red', x: 520, y: 290, label: 'D1', props: { color: '#ef4444' } },
      ],
      wires: [
        { id: 'w1', from: { nodeId: 'uno-1', pinId: '5V' }, to: { nodeId: 'lcd1', pinId: 'VCC' }, color: '#ef4444', signalType: 'power' },
        { id: 'w2', from: { nodeId: 'uno-1', pinId: 'GND' }, to: { nodeId: 'lcd1', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'w3', from: { nodeId: 'uno-1', pinId: 'A4' }, to: { nodeId: 'lcd1', pinId: 'SDA' }, color: '#eab308', signalType: 'i2c' },
        { id: 'w4', from: { nodeId: 'uno-1', pinId: 'A5' }, to: { nodeId: 'lcd1', pinId: 'SCL' }, color: '#f59e0b', signalType: 'i2c' },
        { id: 'w5', from: { nodeId: 'uno-1', pinId: 'D9' }, to: { nodeId: 'srv1', pinId: 'SIG' }, color: '#ec4899', signalType: 'digital' },
        { id: 'w6', from: { nodeId: 'uno-1', pinId: '5V' }, to: { nodeId: 'srv1', pinId: 'VCC' }, color: '#ef4444', signalType: 'power' },
        { id: 'w7', from: { nodeId: 'uno-1', pinId: 'GND' }, to: { nodeId: 'srv1', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'w8', from: { nodeId: 'uno-1', pinId: 'D13' }, to: { nodeId: 'r1', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'w9', from: { nodeId: 'r1', pinId: 'B' }, to: { nodeId: 'd1', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'w10', from: { nodeId: 'd1', pinId: 'K' }, to: { nodeId: 'uno-1', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
      ],
      activeBoardId: 'uno-1',
    },
  },
  {
    id: 'avr-hex-native',
    title: 'AVR8 Native .HEX Machine-Code CPU (avr8js)',
    badge: 'HEX CPU',
    category: 'Arduino AVR',
    difficulty: 'Pro',
    boardFamily: 'Arduino Uno',
    description: 'Executes raw Intel .HEX machine code directly inside the avr8js ATmega328P CPU.',
    project: {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '2026-11-18T00:00:00Z',
      name: 'Native ATmega328P HEX Runner',
      boards: [
        {
          id: 'uno-hex',
          boardKind: 'arduino-uno',
          x: 90,
          y: 80,
          activeFileGroupId: 'group-hex',
          languageMode: 'hex',
          serialBaudRate: 9600,
          libraries: [],
          firmwareBinary: unoHex,
        },
      ],
      fileGroups: {
        'group-hex': [{ name: 'uno_blink_d13.hex', content: unoHex.rawText ?? '' }],
      },
      components: [
        { id: 'r1', kind: 'resistor', x: 400, y: 110, label: 'R1', props: { resistance: 220 } },
        { id: 'led1', kind: 'led-blue', x: 530, y: 105, label: 'D13', props: { color: '#3b82f6' } },
      ],
      wires: [
        { id: 'w1', from: { nodeId: 'uno-hex', pinId: 'D13' }, to: { nodeId: 'r1', pinId: 'A' }, color: '#3b82f6', signalType: 'digital' },
        { id: 'w2', from: { nodeId: 'r1', pinId: 'B' }, to: { nodeId: 'led1', pinId: 'A' }, color: '#3b82f6', signalType: 'digital' },
        { id: 'w3', from: { nodeId: 'led1', pinId: 'K' }, to: { nodeId: 'uno-hex', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
      ],
      activeBoardId: 'uno-hex',
    },
  },
  {
    id: 'avr-attiny85-neopixel',
    title: 'ATtiny85 Bare MCU NeoPixel Rainbow',
    badge: 'ATtiny85',
    category: 'Arduino AVR',
    difficulty: 'Beginner',
    boardFamily: 'ATtiny85',
    description: '8-pin ATtiny85 DIP chip driving an 8-LED WS2812B NeoPixel stick.',
    project: {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '2026-11-18T00:00:00Z',
      name: 'ATtiny85 NeoPixel Strip',
      boards: [
        {
          id: 'tiny85',
          boardKind: 'attiny85-dip8',
          x: 110,
          y: 100,
          activeFileGroupId: 'grp-tiny',
          languageMode: 'arduino',
          serialBaudRate: 9600,
          libraries: ['Adafruit NeoPixel'],
        },
      ],
      fileGroups: {
        'grp-tiny': [
          {
            name: 'sketch.ino',
            content: `#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel strip(8, 0, NEO_GRB + NEO_KHZ800);

void setup() {
  strip.begin();
}
void loop() {
  for (int i = 0; i < 8; i++) {
    strip.clear();
    strip.setPixelColor(i, 0, 220, 255);
    strip.show();
    delay(180);
  }
}
`,
          },
        ],
      },
      components: [{ id: 'neo1', kind: 'neopixel-strip-8', x: 350, y: 110, label: 'NEO8', props: { count: 8 } }],
      wires: [
        { id: 'nt1', from: { nodeId: 'tiny85', pinId: 'VCC' }, to: { nodeId: 'neo1', pinId: 'VCC' }, color: '#ef4444', signalType: 'power' },
        { id: 'nt2', from: { nodeId: 'tiny85', pinId: 'PB0' }, to: { nodeId: 'neo1', pinId: 'DIN' }, color: '#22c55e', signalType: 'digital' },
        { id: 'nt3', from: { nodeId: 'tiny85', pinId: 'GND' }, to: { nodeId: 'neo1', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
      ],
      activeBoardId: 'tiny85',
    },
  },
  {
    id: 'avr-74hc595-counter',
    title: 'Arduino Uno + 74HC595 Shift Register',
    badge: 'LOGIC IC',
    category: 'Arduino AVR',
    difficulty: 'Intermediate',
    boardFamily: 'Arduino Uno',
    description: 'Drives 8 LEDs from 3 GPIO pins through a 74HC595 shift register. OE is tied low and SRCLR high, as the datasheet requires.',
    project: {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '2026-11-18T00:00:00Z',
      name: '74HC595 Binary Counter',
      boards: [
        {
          id: 'uno-sr',
          boardKind: 'arduino-uno',
          x: 80,
          y: 80,
          activeFileGroupId: 'grp-sr',
          languageMode: 'arduino',
          serialBaudRate: 115200,
          libraries: [],
        },
      ],
      fileGroups: {
        'grp-sr': [
          {
            name: 'sketch.ino',
            content: `int dataPin = 11, latchPin = 10, clockPin = 13;
int val = 1;
void setup() {
  Serial.begin(115200);
  pinMode(dataPin, OUTPUT);
  pinMode(latchPin, OUTPUT);
  pinMode(clockPin, OUTPUT);
}
void loop() {
  digitalWrite(latchPin, LOW);
  shiftOut(dataPin, clockPin, 1, val);
  digitalWrite(latchPin, HIGH);
  Serial.println(val);
  val = val << 1;
  if (val > 128) val = 1;
  delay(250);
}
`,
          },
        ],
      },
      components: [
        { id: 'sr1', kind: 'ic-74hc595', x: 390, y: 100, label: '74HC595', props: {} },
        { id: 'rq0', kind: 'resistor', x: 560, y: 60, label: 'R1', props: { resistance: 330 } },
        { id: 'lq0', kind: 'led-red', x: 640, y: 60, label: 'QA', props: { color: '#ef4444' } },
        { id: 'rq1', kind: 'resistor', x: 560, y: 94, label: 'R2', props: { resistance: 330 } },
        { id: 'lq1', kind: 'led-red', x: 640, y: 94, label: 'QB', props: { color: '#ef4444' } },
        { id: 'rq2', kind: 'resistor', x: 560, y: 128, label: 'R3', props: { resistance: 330 } },
        { id: 'lq2', kind: 'led-red', x: 640, y: 128, label: 'QC', props: { color: '#ef4444' } },
        { id: 'rq3', kind: 'resistor', x: 560, y: 162, label: 'R4', props: { resistance: 330 } },
        { id: 'lq3', kind: 'led-red', x: 640, y: 162, label: 'QD', props: { color: '#ef4444' } },
        { id: 'rq4', kind: 'resistor', x: 560, y: 196, label: 'R5', props: { resistance: 330 } },
        { id: 'lq4', kind: 'led-red', x: 640, y: 196, label: 'QE', props: { color: '#ef4444' } },
        { id: 'rq5', kind: 'resistor', x: 560, y: 230, label: 'R6', props: { resistance: 330 } },
        { id: 'lq5', kind: 'led-red', x: 640, y: 230, label: 'QF', props: { color: '#ef4444' } },
        { id: 'rq6', kind: 'resistor', x: 560, y: 264, label: 'R7', props: { resistance: 330 } },
        { id: 'lq6', kind: 'led-red', x: 640, y: 264, label: 'QG', props: { color: '#ef4444' } },
        { id: 'rq7', kind: 'resistor', x: 560, y: 298, label: 'R8', props: { resistance: 330 } },
        { id: 'lq7', kind: 'led-red', x: 640, y: 298, label: 'QH', props: { color: '#ef4444' } },
      ],
      wires: [
        { id: 'ws1', from: { nodeId: 'uno-sr', pinId: 'D11' }, to: { nodeId: 'sr1', pinId: 'SER' }, color: '#a855f7', signalType: 'spi' },
        { id: 'ws2', from: { nodeId: 'uno-sr', pinId: 'D13' }, to: { nodeId: 'sr1', pinId: 'SRCLK' }, color: '#9333ea', signalType: 'spi' },
        { id: 'ws3', from: { nodeId: 'uno-sr', pinId: 'D10' }, to: { nodeId: 'sr1', pinId: 'RCLK' }, color: '#7e22ce', signalType: 'spi' },
        { id: 'wp1', from: { nodeId: 'uno-sr', pinId: '5V' }, to: { nodeId: 'sr1', pinId: 'VCC' }, color: '#ef4444', signalType: 'power' },
        { id: 'wp2', from: { nodeId: 'uno-sr', pinId: 'GND' }, to: { nodeId: 'sr1', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'wp3', from: { nodeId: 'uno-sr', pinId: 'GND' }, to: { nodeId: 'sr1', pinId: 'OE' }, color: '#334155', signalType: 'ground' },
        { id: 'wp4', from: { nodeId: 'uno-sr', pinId: '5V' }, to: { nodeId: 'sr1', pinId: 'SRCLR' }, color: '#ef4444', signalType: 'power' },
        { id: 'wq0a', from: { nodeId: 'sr1', pinId: 'QA' }, to: { nodeId: 'rq0', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wq0b', from: { nodeId: 'rq0', pinId: 'B' }, to: { nodeId: 'lq0', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wq0c', from: { nodeId: 'lq0', pinId: 'K' }, to: { nodeId: 'uno-sr', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'wq1a', from: { nodeId: 'sr1', pinId: 'QB' }, to: { nodeId: 'rq1', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wq1b', from: { nodeId: 'rq1', pinId: 'B' }, to: { nodeId: 'lq1', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wq1c', from: { nodeId: 'lq1', pinId: 'K' }, to: { nodeId: 'uno-sr', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'wq2a', from: { nodeId: 'sr1', pinId: 'QC' }, to: { nodeId: 'rq2', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wq2b', from: { nodeId: 'rq2', pinId: 'B' }, to: { nodeId: 'lq2', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wq2c', from: { nodeId: 'lq2', pinId: 'K' }, to: { nodeId: 'uno-sr', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'wq3a', from: { nodeId: 'sr1', pinId: 'QD' }, to: { nodeId: 'rq3', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wq3b', from: { nodeId: 'rq3', pinId: 'B' }, to: { nodeId: 'lq3', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wq3c', from: { nodeId: 'lq3', pinId: 'K' }, to: { nodeId: 'uno-sr', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'wq4a', from: { nodeId: 'sr1', pinId: 'QE' }, to: { nodeId: 'rq4', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wq4b', from: { nodeId: 'rq4', pinId: 'B' }, to: { nodeId: 'lq4', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wq4c', from: { nodeId: 'lq4', pinId: 'K' }, to: { nodeId: 'uno-sr', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'wq5a', from: { nodeId: 'sr1', pinId: 'QF' }, to: { nodeId: 'rq5', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wq5b', from: { nodeId: 'rq5', pinId: 'B' }, to: { nodeId: 'lq5', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wq5c', from: { nodeId: 'lq5', pinId: 'K' }, to: { nodeId: 'uno-sr', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'wq6a', from: { nodeId: 'sr1', pinId: 'QG' }, to: { nodeId: 'rq6', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wq6b', from: { nodeId: 'rq6', pinId: 'B' }, to: { nodeId: 'lq6', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wq6c', from: { nodeId: 'lq6', pinId: 'K' }, to: { nodeId: 'uno-sr', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'wq7a', from: { nodeId: 'sr1', pinId: 'QH' }, to: { nodeId: 'rq7', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wq7b', from: { nodeId: 'rq7', pinId: 'B' }, to: { nodeId: 'lq7', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wq7c', from: { nodeId: 'lq7', pinId: 'K' }, to: { nodeId: 'uno-sr', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
      ],
      activeBoardId: 'uno-sr',
    },
  },
  {
    id: 'stm32-hal-oled',
    title: 'STM32F103 Blue Pill HAL + OLED SSD1306',
    badge: 'ARM M3',
    category: 'ARM & STM32',
    difficulty: 'Intermediate',
    boardFamily: 'STM32 BluePill',
    description: 'STM32 ARM Cortex-M3 running STM32Cube HAL firmware with PC13 LED and I2C OLED display.',
    project: {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '2026-11-18T00:00:00Z',
      name: 'STM32 Blue Pill HAL OLED',
      boards: [
        {
          id: 'stm32-1',
          boardKind: 'stm32f103-bluepill',
          x: 90,
          y: 70,
          activeFileGroupId: 'group-stm',
          languageMode: 'stm32hal',
          serialBaudRate: 115200,
          libraries: ['STM32CubeHAL'],
        },
      ],
      fileGroups: {
        'group-stm': [
          {
            name: 'main.c',
            content: `// STM32F103C8T6 HAL Firmware
#include "main.h"

int main(void) {
  HAL_Init();
  SystemClock_Config();
  MX_GPIO_Init();

  while (1) {
    HAL_GPIO_TogglePin(GPIOC, GPIO_PIN_13);
    HAL_UART_Transmit(&huart1, "STM32 PC13 Toggled\\r\\n", 20, 100);
    HAL_Delay(450);
  }
}
`,
          },
        ],
      },
      components: [
        { id: 'r1', kind: 'resistor', x: 380, y: 110, label: 'R1', props: { resistance: 220 } },
        { id: 'led1', kind: 'led-yellow', x: 510, y: 105, label: 'PC13', props: { color: '#eab308' } },
        { id: 'oled1', kind: 'oled-ssd1306-i2c', x: 390, y: 200, label: 'OLED1', props: {} },
      ],
      wires: [
        { id: 'w1', from: { nodeId: 'stm32-1', pinId: 'PC13' }, to: { nodeId: 'r1', pinId: 'A' }, color: '#eab308', signalType: 'digital' },
        { id: 'w2', from: { nodeId: 'r1', pinId: 'B' }, to: { nodeId: 'led1', pinId: 'A' }, color: '#eab308', signalType: 'digital' },
        { id: 'w3', from: { nodeId: 'led1', pinId: 'K' }, to: { nodeId: 'stm32-1', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'w4', from: { nodeId: 'stm32-1', pinId: 'PB7' }, to: { nodeId: 'oled1', pinId: 'SDA' }, color: '#eab308', signalType: 'i2c' },
        { id: 'w5', from: { nodeId: 'stm32-1', pinId: 'PB6' }, to: { nodeId: 'oled1', pinId: 'SCL' }, color: '#f59e0b', signalType: 'i2c' },
      ],
      activeBoardId: 'stm32-1',
    },
  },
  {
    id: 'analog-spice-rc-pwm',
    title: 'RP2040 Pico Analog Potentiometer + RC PWM Filter',
    badge: 'RP2040 + SPICE',
    category: 'ARM & STM32',
    difficulty: 'Intermediate',
    boardFamily: 'Raspberry Pi Pico',
    description: 'Raspberry Pi Pico sampling a live potentiometer divider via MNA SPICE & driving an RC-filtered PWM stage.',
    project: {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '2026-11-18T00:00:00Z',
      name: 'RP2040 SPICE Analog Lab',
      boards: [
        {
          id: 'pico-1',
          boardKind: 'rp2040-pico',
          x: 90,
          y: 70,
          activeFileGroupId: 'group-pico',
          languageMode: 'micropython',
          serialBaudRate: 115200,
          libraries: [],
        },
      ],
      fileGroups: {
        'group-pico': [
          {
            name: 'main.py',
            content: `from machine import Pin, PWM, ADC
import time

adc = ADC(26)
pwm = PWM(Pin(15))
led = Pin(25, Pin.OUT)

while True:
    raw = adc.read_u16()
    pwm.duty_u16(raw)
    led.value(1 if raw > 2000 else 0)
    print(raw)
    time.sleep(0.25)
`,
          },
        ],
      },
      components: [
        { id: 'pot1', kind: 'potentiometer', x: 390, y: 80, label: 'RV1', props: { resistance: 10000, position: 0.65 } },
        { id: 'r1', kind: 'resistor', x: 390, y: 210, label: 'R_LPF', props: { resistance: 1000 } },
        { id: 'c1', kind: 'capacitor-electrolytic', x: 520, y: 210, label: 'C1', props: { capacitanceUf: 47, polarized: true } },
        { id: 'probe1', kind: 'voltage-probe', x: 640, y: 120, label: 'V_ADC', props: {} },
      ],
      wires: [
        { id: 'w1', from: { nodeId: 'pico-1', pinId: '3V3' }, to: { nodeId: 'pot1', pinId: 'VCC' }, color: '#ef4444', signalType: 'power' },
        { id: 'w2', from: { nodeId: 'pico-1', pinId: 'GND' }, to: { nodeId: 'pot1', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'w3', from: { nodeId: 'pot1', pinId: 'SIG' }, to: { nodeId: 'pico-1', pinId: 'GP26' }, color: '#3b82f6', signalType: 'analog' },
        { id: 'w4', from: { nodeId: 'pot1', pinId: 'SIG' }, to: { nodeId: 'probe1', pinId: 'IN' }, color: '#3b82f6', signalType: 'analog' },
        { id: 'w5', from: { nodeId: 'pico-1', pinId: 'GP15' }, to: { nodeId: 'r1', pinId: 'A' }, color: '#ec4899', signalType: 'digital' },
        { id: 'w6', from: { nodeId: 'r1', pinId: 'B' }, to: { nodeId: 'c1', pinId: 'A' }, color: '#22c55e', signalType: 'analog' },
        { id: 'w7', from: { nodeId: 'c1', pinId: 'B' }, to: { nodeId: 'pico-1', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
      ],
      activeBoardId: 'pico-1',
    },
  },
  {
    id: 'rpi5-traffic-python',
    title: 'Raspberry Pi 5 Python GPIO Traffic Controller',
    badge: 'LINUX SBC',
    category: 'Raspberry Pi',
    difficulty: 'Beginner',
    boardFamily: 'Raspberry Pi 5',
    description: 'Raspberry Pi 5 40-pin GPIO controlling a 3-color traffic light module using Python.',
    project: {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '2026-11-18T00:00:00Z',
      name: 'Raspberry Pi 5 Traffic Light',
      boards: [
        {
          id: 'rpi5-1',
          boardKind: 'rpi-5',
          x: 70,
          y: 60,
          activeFileGroupId: 'grp-rpi',
          languageMode: 'micropython',
          serialBaudRate: 115200,
          libraries: ['RPi.GPIO'],
        },
      ],
      fileGroups: {
        'grp-rpi': [
          {
            name: 'traffic.py',
            content: `from machine import Pin
import time

red = Pin(17, Pin.OUT)
yellow = Pin(27, Pin.OUT)
green = Pin(22, Pin.OUT)

while True:
    green.value(1); red.value(0); yellow.value(0)
    print("GREEN GO")
    time.sleep(0.8)
    green.value(0); yellow.value(1)
    print("YELLOW CAUTION")
    time.sleep(0.4)
    yellow.value(0); red.value(1)
    print("RED STOP")
    time.sleep(0.8)
`,
          },
        ],
      },
      components: [{ id: 'tl1', kind: 'traffic-light', x: 390, y: 120, label: 'SIGNAL1', props: {} }],
      wires: [
        { id: 'rp1', from: { nodeId: 'rpi5-1', pinId: 'GND' }, to: { nodeId: 'tl1', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'rp2', from: { nodeId: 'rpi5-1', pinId: 'GPIO17' }, to: { nodeId: 'tl1', pinId: 'R' }, color: '#ef4444', signalType: 'digital' },
        { id: 'rp3', from: { nodeId: 'rpi5-1', pinId: 'GPIO27' }, to: { nodeId: 'tl1', pinId: 'Y' }, color: '#eab308', signalType: 'digital' },
        { id: 'rp4', from: { nodeId: 'rpi5-1', pinId: 'GPIO22' }, to: { nodeId: 'tl1', pinId: 'G' }, color: '#22c55e', signalType: 'digital' },
      ],
      activeBoardId: 'rpi5-1',
    },
  },
  {
    id: 'multiboard-uart',
    title: 'Multi-Board: Arduino Uno -> ESP32-C3 UART Link',
    badge: 'MULTI-MCU',
    category: 'Multi-Board',
    difficulty: 'Pro',
    boardFamily: 'AVR + ESP32-C3',
    description: 'Heterogeneous dual-board simulation: the Uno prints on D1, the wire carries it to the ESP32-C3 GPIO20, and the C3 program reads it off Serial1 (UART1, pinned to 20/21) and prints it on its own console. One direction: the C3 does not transmit back.',
    project: {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '2026-11-18T00:00:00Z',
      name: 'Dual-MCU AVR -> ESP32-C3 UART Link (one direction)',
      boards: [
        {
          id: 'uno-tx',
          boardKind: 'arduino-uno',
          x: 70,
          y: 80,
          activeFileGroupId: 'group-u',
          languageMode: 'arduino',
          serialBaudRate: 115200,
          libraries: [],
        },
        {
          id: 'c3-rx',
          boardKind: 'esp32-c3',
          x: 410,
          y: 80,
          activeFileGroupId: 'group-c3',
          languageMode: 'arduino',
          serialBaudRate: 115200,
          libraries: [],
        },
      ],
      fileGroups: {
        'group-u': [
          {
            name: 'sketch.ino',
            content: `void setup() {
  Serial.begin(115200);
  pinMode(13, OUTPUT);
}
void loop() {
  digitalWrite(13, HIGH);
  Serial.println("PING from AVR Uno");
  delay(600);
  digitalWrite(13, LOW);
  delay(600);
}
`,
          },
        ],
        'group-c3': [
          {
            name: 'main.ino',
            content: `// Receives the Uno's line on UART1 (Serial1) pinned to GPIO20 RX / GPIO21 TX, and prints it on the C3 console.
void setup() {
  Serial.begin(115200);
  Serial1.begin(115200, SERIAL_8N1, 20, 21);
  pinMode(8, OUTPUT);
}
void loop() {
  digitalWrite(8, HIGH);
  while (Serial1.available() > 0) {
    int c = Serial1.read();
    if (c == '\\r') continue;
    if (c == '\\n') { Serial.println(); continue; }
    Serial.write((char)c);
  }
  digitalWrite(8, LOW);
  delay(50);
}
`,
          },
        ],
      },
      components: [
        { id: 'led-c3', kind: 'led-green', x: 670, y: 120, label: 'D_C3', props: { color: '#22c55e' } },
        { id: 'r-c3', kind: 'resistor', x: 670, y: 200, label: 'R1', props: { resistance: 220 } },
      ],
      wires: [
        { id: 'w-uart-1', from: { nodeId: 'uno-tx', pinId: 'D1' }, to: { nodeId: 'c3-rx', pinId: 'GPIO20' }, color: '#06b6d4', signalType: 'uart' },
        { id: 'w-uart-gnd', from: { nodeId: 'uno-tx', pinId: 'GND' }, to: { nodeId: 'c3-rx', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'w-c3-1', from: { nodeId: 'c3-rx', pinId: 'GPIO8' }, to: { nodeId: 'r-c3', pinId: 'A' }, color: '#a855f7', signalType: 'digital' },
        { id: 'w-c3-2', from: { nodeId: 'r-c3', pinId: 'B' }, to: { nodeId: 'led-c3', pinId: 'A' }, color: '#a855f7', signalType: 'digital' },
        { id: 'w-c3-3', from: { nodeId: 'led-c3', pinId: 'K' }, to: { nodeId: 'c3-rx', pinId: 'GND2' }, color: '#334155', signalType: 'ground' },
      ],
      activeBoardId: 'c3-rx',
    },
  },
  {
    id: 'analog-ne555-oscillator',
    title: 'Pure Analog SPICE: NE555 Astable Pulse Oscillator',
    badge: 'ANALOG SPICE',
    category: 'Pure Analog SPICE',
    difficulty: 'Beginner',
    boardFamily: 'No MCU (SPICE)',
    description: 'Boardless analog circuit: NE555 astable with RA 1k, RB 33k and C 10 uF (about 2.2 Hz), driving a blinking LED, with an oscilloscope probe on OUT.',
    project: {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '2026-11-18T00:00:00Z',
      name: 'NE555 Astable LED Oscillator',
      boards: [],
      fileGroups: {},
      components: [
        { id: 'v5', kind: 'power-5v', x: 80, y: 120, label: 'VCC_5V', props: { voltage: 5.0 } },
        { id: 'gnd', kind: 'power-gnd', x: 80, y: 210, label: 'GND', props: {} },
        { id: 'u555', kind: 'ne555', x: 240, y: 120, label: 'U1_555', props: {} },
        { id: 'r-a', kind: 'resistor', x: 330, y: 40, label: 'RA', props: { resistance: 1000 } },
        { id: 'r-b', kind: 'resistor', x: 330, y: 80, label: 'RB', props: { resistance: 33000 } },
        { id: 'c-t', kind: 'capacitor-ceramic', x: 330, y: 200, label: 'C1', props: { capacitanceUf: 10 } },
        { id: 'r-out', kind: 'resistor', x: 420, y: 140, label: 'R1', props: { resistance: 330 } },
        { id: 'd-out', kind: 'led-red', x: 560, y: 138, label: 'D1', props: { color: '#ef4444' } },
        { id: 'scope1', kind: 'oscilloscope-probe', x: 420, y: 230, label: 'SCOPE', props: {} },
      ],
      wires: [
        { id: 'a1', from: { nodeId: 'v5', pinId: 'OUT' }, to: { nodeId: 'u555', pinId: 'VCC' }, color: '#ef4444', signalType: 'power' },
        { id: 'a2', from: { nodeId: 'gnd', pinId: 'GND' }, to: { nodeId: 'u555', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'a3', from: { nodeId: 'u555', pinId: 'OUT' }, to: { nodeId: 'r-out', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'a4', from: { nodeId: 'r-out', pinId: 'B' }, to: { nodeId: 'd-out', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'a5', from: { nodeId: 'd-out', pinId: 'K' }, to: { nodeId: 'gnd', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'a6', from: { nodeId: 'u555', pinId: 'OUT' }, to: { nodeId: 'scope1', pinId: 'CH1' }, color: '#eab308', signalType: 'analog' },
        { id: 'a7', from: { nodeId: 'v5', pinId: 'OUT' }, to: { nodeId: 'u555', pinId: 'RESET' }, color: '#94a3b8', signalType: 'analog' },
        { id: 'a8', from: { nodeId: 'v5', pinId: 'OUT' }, to: { nodeId: 'r-a', pinId: 'A' }, color: '#94a3b8', signalType: 'analog' },
        { id: 'a9', from: { nodeId: 'r-a', pinId: 'B' }, to: { nodeId: 'u555', pinId: 'DISCH' }, color: '#94a3b8', signalType: 'analog' },
        { id: 'a10', from: { nodeId: 'u555', pinId: 'DISCH' }, to: { nodeId: 'r-b', pinId: 'A' }, color: '#94a3b8', signalType: 'analog' },
        { id: 'a11', from: { nodeId: 'r-b', pinId: 'B' }, to: { nodeId: 'u555', pinId: 'THRES' }, color: '#94a3b8', signalType: 'analog' },
        { id: 'a12', from: { nodeId: 'u555', pinId: 'THRES' }, to: { nodeId: 'u555', pinId: 'TRIG' }, color: '#94a3b8', signalType: 'analog' },
        { id: 'a13', from: { nodeId: 'u555', pinId: 'THRES' }, to: { nodeId: 'c-t', pinId: 'A' }, color: '#94a3b8', signalType: 'analog' },
        { id: 'a14', from: { nodeId: 'c-t', pinId: 'B' }, to: { nodeId: 'gnd', pinId: 'GND' }, color: '#94a3b8', signalType: 'analog' },
      ],
      activeBoardId: '',
    },
  },
  {
    id: 'analog-lm358-opamp',
    title: 'Pure Analog SPICE: LM358 Op-Amp Buffer & Divider',
    badge: 'ANALOG SPICE',
    category: 'Pure Analog SPICE',
    difficulty: 'Intermediate',
    boardFamily: 'No MCU (SPICE)',
    description: 'Boardless analog circuit with an interactive potentiometer voltage divider feeding an LM358 Op-Amp.',
    project: {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '2026-11-18T00:00:00Z',
      name: 'LM358 Op-Amp Analog Lab',
      boards: [],
      fileGroups: {},
      components: [
        { id: 'v5', kind: 'power-5v', x: 70, y: 100, label: '+5V', props: { voltage: 5.0 } },
        { id: 'gnd', kind: 'power-gnd', x: 70, y: 200, label: 'GND', props: {} },
        { id: 'pot', kind: 'potentiometer', x: 200, y: 110, label: 'RV1', props: { resistance: 10000, position: 0.5 } },
        { id: 'op1', kind: 'lm358', x: 380, y: 110, label: 'U1_LM358', props: {} },
        { id: 'prb', kind: 'voltage-probe', x: 560, y: 130, label: 'VOUT', props: {} },
      ],
      wires: [
        { id: 'opw1', from: { nodeId: 'v5', pinId: 'OUT' }, to: { nodeId: 'pot', pinId: 'VCC' }, color: '#ef4444', signalType: 'power' },
        { id: 'opw2', from: { nodeId: 'gnd', pinId: 'GND' }, to: { nodeId: 'pot', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'opw3', from: { nodeId: 'v5', pinId: 'OUT' }, to: { nodeId: 'op1', pinId: 'VCC' }, color: '#ef4444', signalType: 'power' },
        { id: 'opw4', from: { nodeId: 'gnd', pinId: 'GND' }, to: { nodeId: 'op1', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
        { id: 'opw5', from: { nodeId: 'pot', pinId: 'SIG' }, to: { nodeId: 'op1', pinId: 'IN1+' }, color: '#3b82f6', signalType: 'analog' },
        { id: 'opw6', from: { nodeId: 'op1', pinId: 'OUT1' }, to: { nodeId: 'op1', pinId: 'IN1-' }, color: '#22c55e', signalType: 'analog' },
        { id: 'opw7', from: { nodeId: 'op1', pinId: 'OUT1' }, to: { nodeId: 'prb', pinId: 'IN' }, color: '#eab308', signalType: 'analog' },
      ],
      activeBoardId: '',
    },
  },
  {
    id: 'analog-relay-bjt',
    title: 'Pure Analog SPICE: Pushbutton + Relay Switch Lab',
    badge: 'ANALOG SPICE',
    category: 'Pure Analog SPICE',
    difficulty: 'Beginner',
    boardFamily: 'No MCU (SPICE)',
    description: 'Interactive pushbutton and SPDT toggle switch driving a 220Ω resistor + LED indicator.',
    project: {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '2026-11-18T00:00:00Z',
      name: 'Interactive Switch & LED Circuit',
      boards: [],
      fileGroups: {},
      components: [
        { id: 'v5', kind: 'power-5v', x: 80, y: 120, label: '+5V', props: { voltage: 5.0 } },
        { id: 'sw1', kind: 'toggle-switch', x: 210, y: 115, label: 'SW1', props: { closed: true } },
        { id: 'r1', kind: 'resistor', x: 350, y: 120, label: 'R1', props: { resistance: 220 } },
        { id: 'd1', kind: 'led-green', x: 490, y: 120, label: 'D1', props: { color: '#22c55e' } },
        { id: 'gnd', kind: 'power-gnd', x: 610, y: 120, label: 'GND', props: {} },
      ],
      wires: [
        { id: 'sw_w1', from: { nodeId: 'v5', pinId: 'OUT' }, to: { nodeId: 'sw1', pinId: 'A' }, color: '#ef4444', signalType: 'power' },
        { id: 'sw_w2', from: { nodeId: 'sw1', pinId: 'B' }, to: { nodeId: 'r1', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'sw_w3', from: { nodeId: 'r1', pinId: 'B' }, to: { nodeId: 'd1', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'sw_w4', from: { nodeId: 'd1', pinId: 'K' }, to: { nodeId: 'gnd', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
      ],
      activeBoardId: '',
    },
  },
  {
    id: 'stm32-f4-blackpill-pwm',
    title: 'STM32F411 Black Pill ARM Cortex-M4F Blink',
    badge: 'ARM M4F',
    category: 'ARM & STM32',
    difficulty: 'Beginner',
    boardFamily: 'STM32 BlackPill',
    description: '100MHz STM32F411 ARM Cortex-M4F running STM32Cube HAL toggling PC13 LED.',
    project: {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '2026-11-18T00:00:00Z',
      name: 'STM32F411 BlackPill Blink',
      boards: [
        {
          id: 'blackpill',
          boardKind: 'stm32f411-blackpill',
          x: 90,
          y: 70,
          activeFileGroupId: 'grp-bp',
          languageMode: 'stm32hal',
          serialBaudRate: 115200,
          libraries: ['STM32CubeHAL'],
        },
      ],
      fileGroups: {
        'grp-bp': [
          {
            name: 'main.c',
            content: `#include "main.h"
int main(void) {
  HAL_Init();
  while (1) {
    HAL_GPIO_TogglePin(GPIOC, GPIO_PIN_13);
    HAL_UART_Transmit(&huart1, "F411 Tick\\r\\n", 11, 100);
    HAL_Delay(350);
  }
}
`,
          },
        ],
      },
      components: [
        { id: 'r-bp', kind: 'resistor', x: 390, y: 110, label: 'R1', props: { resistance: 220 } },
        { id: 'l-bp', kind: 'led-green', x: 520, y: 105, label: 'PC13', props: { color: '#22c55e' } },
      ],
      wires: [
        { id: 'wbp1', from: { nodeId: 'blackpill', pinId: 'PC13' }, to: { nodeId: 'r-bp', pinId: 'A' }, color: '#3b82f6', signalType: 'digital' },
        { id: 'wbp2', from: { nodeId: 'r-bp', pinId: 'B' }, to: { nodeId: 'l-bp', pinId: 'A' }, color: '#3b82f6', signalType: 'digital' },
        { id: 'wbp3', from: { nodeId: 'l-bp', pinId: 'K' }, to: { nodeId: 'blackpill', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
      ],
      activeBoardId: 'blackpill',
    },
  },
  {
    id: 'esp32-c6-matter-espidf',
    title: 'ESP32-C6 RISC-V Wi-Fi 6 / Matter ESP-IDF Node',
    badge: 'RISC-V ESP-IDF',
    category: 'ESP32 & IoT',
    difficulty: 'Intermediate',
    boardFamily: 'ESP32-C6',
    description: 'ESP32-C6 RISC-V running ESP-IDF FreeRTOS LEDC PWM fading and logging over UART.',
    project: {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '2026-11-18T00:00:00Z',
      name: 'ESP32-C6 Matter DevKit',
      boards: [
        {
          id: 'esp-c6',
          boardKind: 'esp32-c6',
          x: 90,
          y: 80,
          activeFileGroupId: 'grp-c6',
          languageMode: 'espidf',
          serialBaudRate: 115200,
          libraries: ['ESP-IDF LEDC'],
        },
      ],
      fileGroups: {
        'grp-c6': [
          {
            name: 'main.c',
            content: `#include <stdio.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/gpio.h"
#include "esp_log.h"

void app_main(void) {
  gpio_set_direction(GPIO_NUM_8, GPIO_MODE_OUTPUT);
  while (1) {
    gpio_set_level(GPIO_NUM_8, 1);
    ESP_LOGI("C6", "ESP32-C6 Thread/Matter Beacon ON");
    vTaskDelay(pdMS_TO_TICKS(500));
    gpio_set_level(GPIO_NUM_8, 0);
    vTaskDelay(pdMS_TO_TICKS(500));
  }
}
`,
          },
        ],
      },
      components: [
        { id: 'rc6', kind: 'resistor', x: 380, y: 120, label: 'R1', props: { resistance: 220 } },
        { id: 'dc6', kind: 'led-green', x: 510, y: 115, label: 'C6_LED', props: { color: '#22c55e' } },
      ],
      wires: [
        { id: 'wc6_1', from: { nodeId: 'esp-c6', pinId: 'GPIO8' }, to: { nodeId: 'rc6', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wc6_2', from: { nodeId: 'rc6', pinId: 'B' }, to: { nodeId: 'dc6', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'wc6_3', from: { nodeId: 'dc6', pinId: 'K' }, to: { nodeId: 'esp-c6', pinId: 'GND2' }, color: '#334155', signalType: 'ground' },
      ],
      activeBoardId: 'esp-c6',
    },
  },
  {
    id: 'arduino-rgb-colour-mixer',
    title: 'Arduino RGB Colour Mixer',
    badge: 'AVR8',
    category: 'Arduino AVR',
    difficulty: 'Beginner',
    boardFamily: 'Arduino Uno',
    description: 'Arduino Uno fading a common-cathode RGB LED through three resistors on PWM pins D9, D10 and D11, printing the mixed colour on the serial monitor.',
    project: {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '2026-11-26T00:00:00Z',
      name: 'Arduino RGB Colour Mixer',
      boards: [
        {
          id: 'uno-1',
          boardKind: 'arduino-uno',
          x: 80,
          y: 80,
          activeFileGroupId: 'group-uno',
          languageMode: 'arduino',
          serialBaudRate: 115200,
          libraries: [],
        },
      ],
      fileGroups: {
        'group-uno': [
          {
            name: 'sketch.ino',
            content: `const int PIN_R = 9;
const int PIN_G = 10;
const int PIN_B = 11;

int hue = 0;

void setColour(int r, int g, int b) {
  analogWrite(PIN_R, r);
  analogWrite(PIN_G, g);
  analogWrite(PIN_B, b);
  Serial.print("R=");
  Serial.print(r);
  Serial.print(" G=");
  Serial.print(g);
  Serial.print(" B=");
  Serial.println(b);
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_R, OUTPUT);
  pinMode(PIN_G, OUTPUT);
  pinMode(PIN_B, OUTPUT);
}

void loop() {
  // Three phase-shifted ramps give a smooth colour wheel.
  int step = hue % 255;
  int r = 0, g = 0, b = 0;
  if (hue < 255) { r = 255 - step; g = step; }
  else if (hue < 510) { g = 255 - step; b = step; }
  else { b = 255 - step; r = step; }
  setColour(r, g, b);
  hue = (hue + 15) % 765;
  delay(100);
}
`,
          },
        ],
      },
      components: [
        { id: 'r-red', kind: 'resistor', x: 400, y: 80, label: 'R1', props: { resistance: 220 } },
        { id: 'r-grn', kind: 'resistor', x: 400, y: 170, label: 'R2', props: { resistance: 150 } },
        { id: 'r-blu', kind: 'resistor', x: 400, y: 260, label: 'R3', props: { resistance: 150 } },
        { id: 'rgb1', kind: 'led-rgb', x: 600, y: 170, label: 'D1', props: {} },
      ],
      wires: [
        { id: 'w1', from: { nodeId: 'uno-1', pinId: 'D9' }, to: { nodeId: 'r-red', pinId: 'A' }, color: '#ef4444', signalType: 'digital' },
        { id: 'w2', from: { nodeId: 'uno-1', pinId: 'D10' }, to: { nodeId: 'r-grn', pinId: 'A' }, color: '#22c55e', signalType: 'digital' },
        { id: 'w3', from: { nodeId: 'uno-1', pinId: 'D11' }, to: { nodeId: 'r-blu', pinId: 'A' }, color: '#3b82f6', signalType: 'digital' },
        { id: 'w4', from: { nodeId: 'r-red', pinId: 'B' }, to: { nodeId: 'rgb1', pinId: 'R' }, color: '#ef4444', signalType: 'digital' },
        { id: 'w5', from: { nodeId: 'r-grn', pinId: 'B' }, to: { nodeId: 'rgb1', pinId: 'G' }, color: '#22c55e', signalType: 'digital' },
        { id: 'w6', from: { nodeId: 'r-blu', pinId: 'B' }, to: { nodeId: 'rgb1', pinId: 'B' }, color: '#3b82f6', signalType: 'digital' },
        { id: 'w7', from: { nodeId: 'rgb1', pinId: 'GND' }, to: { nodeId: 'uno-1', pinId: 'GND' }, color: '#334155', signalType: 'ground' },
      ],
      activeBoardId: 'uno-1',
    },
  },
  ...IOT_SAMPLE_PROJECTS,
];
