import React, { useMemo, useState } from 'react';
import { Check, Package, Plus, Search, Upload, X } from 'lucide-react';
import type { TcsBoard } from '../types/circuit';
import { makePK } from '../services/modalStrings';

interface Props {
  board: TcsBoard;
  lang?: string;
  onToggleLibrary: (boardId: string, libName: string) => void;
  onUploadCustomLibrary: (boardId: string, libName: string, headerContent: string) => void;
  onClose: () => void;
}

const CATALOG_LIBRARIES = [
  { name: 'Adafruit PN532', author: 'Adafruit', desc: '13.56MHz NFC / RFID reader driver (I2C/SPI/HSU)', tags: ['NFC', 'ESP-IDF', 'Arduino'] },
  { name: 'Adafruit BME280', author: 'Adafruit', desc: 'Temperature, Humidity & Barometric Pressure I2C/SPI', tags: ['Sensor', 'I2C'] },
  { name: 'Adafruit BMP280', author: 'Adafruit', desc: 'Barometric Pressure & Altitude sensor library', tags: ['Sensor', 'I2C'] },
  { name: 'Adafruit SSD1306', author: 'Adafruit', desc: 'Monochrome 128x64 & 128x32 OLED driver', tags: ['Display', 'I2C', 'SPI'] },
  { name: 'Adafruit GFX Library', author: 'Adafruit', desc: 'Core graphics primitives for displays', tags: ['Display'] },
  { name: 'Adafruit ILI9341', author: 'Adafruit', desc: '2.4" 240x320 Color TFT SPI library', tags: ['Display', 'SPI'] },
  { name: 'Adafruit NeoPixel', author: 'Adafruit', desc: 'WS2812B / SK6812 addressable RGB LED strip driver', tags: ['LED', 'RMT'] },
  { name: 'FastLED', author: 'Daniel Garcia', desc: 'High-performance color animation for WS2812/APA102', tags: ['LED'] },
  { name: 'LiquidCrystal_I2C', author: 'Frank de Brabander', desc: '16x2 & 20x4 I2C character LCD driver (PCF8574)', tags: ['Display', 'I2C'] },
  { name: 'LiquidCrystal', author: 'Arduino', desc: 'Parallel HD44780 4-bit/8-bit character LCD', tags: ['Display'] },
  { name: 'Servo', author: 'Arduino', desc: '50Hz PWM Servo motor positioning (0–180°)', tags: ['Motor'] },
  { name: 'DHT sensor library', author: 'Adafruit', desc: 'DHT11 / DHT22 single-wire temperature & humidity', tags: ['Sensor'] },
  { name: 'PubSubClient', author: 'Nick O\'Leary', desc: 'Lightweight MQTT client for ESP32 / Pico W', tags: ['Wi-Fi', 'MQTT'] },
  { name: 'ArduinoJson', author: 'Benoit Blanchon', desc: 'Fast zero-copy JSON serialization for IoT', tags: ['Data', 'IoT'] },
  { name: 'MPU6050', author: 'Electronic Cats', desc: '6-Axis Accelerometer & Gyroscope I2C driver', tags: ['IMU', 'I2C'] },
  { name: 'MFRC522', author: 'GithubCommunity', desc: 'SPI RFID card reader library', tags: ['RFID', 'SPI'] },
  { name: 'HX711', author: 'Bogdan Necula', desc: '24-bit Load Cell weight amplifier interface', tags: ['Sensor'] },
  { name: 'TM1637Display', author: 'Avishay Orpaz', desc: '4-Digit 7-segment display driver', tags: ['Display'] },
  { name: 'U8g2', author: 'olikraus', desc: 'Monochrome LCD/OLED/ePaper universal graphics library', tags: ['Display'] },
  { name: 'OneWire', author: 'Paul Stoffregen', desc: 'Dallas/Maxim 1-Wire bus protocol (DS18B20)', tags: ['1-Wire'] },
  { name: 'DallasTemperature', author: 'Miles Burton', desc: 'DS18B20 temperature sensor wrapper', tags: ['Sensor'] },
  { name: 'AccelStepper', author: 'Mike McCauley', desc: 'Accelerated stepper motor driver (A4988/28BYJ-48)', tags: ['Motor'] },
  { name: 'Keypad', author: 'Mark Stanley', desc: '4x4 & 3x4 Matrix membrane keypad scanner', tags: ['Input'] },
  { name: 'IRremote', author: 'shirriff', desc: 'NEC/Sony/RC5 infrared decoder & transmitter', tags: ['IR'] },
  { name: 'ESP32Servo', author: 'Kevin Harrington', desc: 'LEDC hardware PWM servo library for ESP32 family', tags: ['ESP32', 'Motor'] },
  { name: 'M5Unified', author: 'M5Stack', desc: 'Unified hardware driver for M5Stack Core & Cardputer', tags: ['M5Stack', 'ESP-IDF'] },
  { name: 'ESP-IDF FreeRTOS', author: 'Espressif', desc: 'Native multi-tasking, queues, semaphores & timers', tags: ['ESP-IDF'] },
  { name: 'ESP-IDF esp_wifi', author: 'Espressif', desc: 'Station/SoftAP Wi-Fi driver for ESP32/S2/S3/C3/C6', tags: ['ESP-IDF', 'Wi-Fi'] },
  { name: 'ESP-IDF mqtt', author: 'Espressif', desc: 'Native esp-mqtt broker publish/subscribe client', tags: ['ESP-IDF', 'MQTT'] },
  { name: 'ESP-IDF led_strip', author: 'Espressif', desc: 'RMT-accelerated WS2812 driver for ESP-IDF', tags: ['ESP-IDF', 'LED'] },
  { name: 'STM32CubeHAL', author: 'STMicroelectronics', desc: 'HAL_GPIO, HAL_UART, HAL_TIM & HAL_ADC drivers', tags: ['STM32', 'ARM'] },
  { name: 'RPi.GPIO', author: 'Raspberry Pi', desc: 'Python BCM/BOARD pin control for Raspberry Pi SBCs', tags: ['Python', 'RPi'] },
];

export const LibraryManagerModal: React.FC<Props> = ({
  board,
  lang,
  onToggleLibrary,
  onUploadCustomLibrary,
  onClose,
}) => {
  const pk = makePK(lang);
  const [search, setSearch] = useState('');
  const [uploadStatus, setUploadStatus] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return CATALOG_LIBRARIES;
    return CATALOG_LIBRARIES.filter(
      (l) =>
        l.name.toLowerCase().includes(q) ||
        l.desc.toLowerCase().includes(q) ||
        l.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [search]);

  const handleZipOrHeaderUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const cleanName = file.name.replace(/\.(zip|h|hpp|c|cpp)$/i, '');
    if (file.name.toLowerCase().endsWith('.zip')) {
      onUploadCustomLibrary(
        board.id,
        cleanName,
        `// Imported Custom Library Package: ${file.name}\n#pragma once\n#define ${cleanName.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_LOADED 1\n`
      );
      setUploadStatus(pk('libUploadedZip', cleanName, Math.round(file.size / 1024), board.id));
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        onUploadCustomLibrary(board.id, file.name, String(reader.result));
        setUploadStatus(pk('libAddedHeader', file.name, board.id));
      };
      reader.readAsText(file);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 820 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
            <Package size={17} color="#FF9852" />
            {pk('libTitle', board.id)}
          </div>
          <button className="btn btn-sm" onClick={onClose}>
            <X size={14} /> {pk('pkClose')}
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: 1 }}>
              <Search size={13} style={{ position: 'absolute', left: 9, top: 8, color: 'var(--text-muted)' }} />
              <input
                className="input"
                style={{ paddingLeft: 28 }}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={pk('libSearch')}
              />
            </div>
            <label className="btn btn-primary" style={{ cursor: 'pointer' }}>
              <Upload size={13} /> {pk('libUpload')}
              <input type="file" accept=".zip,.h,.hpp,.c,.cpp" hidden onChange={handleZipOrHeaderUpload} />
            </label>
          </div>

          {uploadStatus && (
            <div className="chip chip-green" style={{ padding: '6px 10px', borderRadius: 7 }}>
              {uploadStatus}
            </div>
          )}

          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            {pk('libInstalledOn', board.id)} {board.libraries.length === 0 ? pk('libNone') : board.libraries.join(', ')}
          </div>

          <div className="resp-grid-2" style={{ gap: 8, maxHeight: 380, overflowY: 'auto' }}>
            {filtered.map((lib) => {
              const installed = board.libraries.includes(lib.name);
              return (
                <div
                  key={lib.name}
                  style={{
                    background: 'var(--bg-elevated)',
                    border: `1px solid ${installed ? '#22c55e' : 'var(--border)'}`,
                    borderRadius: 8,
                    padding: 10,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 6,
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                      <b style={{ fontSize: 12.5 }}>{lib.name}</b>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{lib.author}</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--syn-text)', marginTop: 3 }}>{lib.desc}</div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {lib.tags.map((t) => (
                        <span key={t} className="chip">{t}</span>
                      ))}
                    </div>
                    <button
                      className={`btn btn-sm ${installed ? 'btn-success' : 'btn-primary'}`}
                      onClick={() => onToggleLibrary(board.id, lib.name)}
                    >
                      {installed ? <><Check size={12} /> {pk('libInstalled')}</> : <><Plus size={12} /> {pk('libInstall')}</>}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
