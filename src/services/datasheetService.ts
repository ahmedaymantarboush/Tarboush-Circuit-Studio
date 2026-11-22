import type { ComponentCategory, ComponentDefinition, PackageStyle, PinDef } from '../types/circuit';

export interface OnlineDatasheetHit {
  source: 'Built-in Offline Spec' | 'Archive.org' | 'Wikipedia' | 'Official PDF' | 'Distributor Search';
  title: string;
  url: string;
  embedUrl?: string;
  subtitle?: string;
}

export interface DatasheetLookupResult {
  query: string;
  summary: string;
  officialUrl?: string;
  specs: Record<string, string>;
  hits: OnlineDatasheetHit[];
  fetchedOnline: boolean;
  errorNote?: string;
}

const CURATED_SUMMARIES: Record<string, { summary: string; officialUrl: string; specs: Record<string, string> }> = {
  'esp32-s3': {
    summary: 'Espressif ESP32-S3 is a dual-core Xtensa LX7 MCU up to 240MHz with vector AI instructions, 2.4GHz Wi-Fi, Bluetooth 5 (LE), 45 programmable GPIOs, USB-OTG, LCD/Camera interfaces, and up to 16MB Flash / Octal PSRAM.',
    officialUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-s3_datasheet_en.pdf',
    specs: { Architecture: 'Dual Xtensa LX7', Supply: '3.0V–3.6V', GPIO: '45 Pins', ADC: '2x 12-bit SAR', Radio: 'Wi-Fi + BLE 5.0' },
  },
  'esp32-c3': {
    summary: 'Espressif ESP32-C3 is a single-core 32-bit RISC-V MCU operating up to 160MHz with 400KB SRAM, 2.4GHz Wi-Fi, Bluetooth 5 (LE), 22 GPIOs, SPI, I2C, I2S, RMT, and LEDC PWM controller.',
    officialUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-c3_datasheet_en.pdf',
    specs: { Architecture: 'RISC-V RV32IMC', Clock: '160 MHz', Supply: '3.0V–3.6V', Radio: 'Wi-Fi + BLE 5.0' },
  },
  'esp32-c6': {
    summary: 'Espressif ESP32-C6 combines high-performance RISC-V cores up to 160MHz with Wi-Fi 6 (802.11ax), Bluetooth 5.3 (LE), and IEEE 802.15.4 (Thread/Zigbee/Matter) radio.',
    officialUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-c6_datasheet_en.pdf',
    specs: { Architecture: 'RISC-V HP+LP', Clock: '160 MHz', Supply: '3.0V–3.6V', Radio: 'Wi-Fi 6 + BLE + 802.15.4' },
  },
  esp8266: {
    summary: 'Espressif ESP8266EX integrates a Tensilica L106 32-bit RISC processor running at 80/160MHz with full TCP/IP Wi-Fi 802.11 b/g/n MAC/BB/RF frontend and 17 GPIOs.',
    officialUrl: 'https://www.espressif.com/sites/default/files/documentation/0a-esp8266ex_datasheet_en.pdf',
    specs: { Architecture: 'Tensilica L106', Clock: '80 / 160 MHz', Supply: '3.0V–3.6V', Radio: 'Wi-Fi 802.11 b/g/n' },
  },
  esp32: {
    summary: 'Espressif ESP32 integrates dual-core Xtensa LX6 microprocessors (up to 240MHz), 520KB SRAM, Wi-Fi 802.11 b/g/n, Dual-Mode Bluetooth, 12-bit SAR ADC, DAC, capacitive touch, SPI, I2C, I2S, UART, CAN, and RMT.',
    officialUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf',
    specs: { Architecture: 'Dual Xtensa LX6', Supply: '2.2V–3.6V', Clock: '240 MHz', Radio: 'Wi-Fi + BT 4.2' },
  },
  atmega328p: {
    summary: 'Microchip ATmega328P is a low-power 8-bit CMOS AVR RISC microcontroller executing 131 instructions mostly in a single clock cycle, featuring 32KB ISP Flash, 1KB EEPROM, 2KB SRAM, 23 I/O lines, 3 timers, SPI, I2C, USART, and 10-bit ADC.',
    officialUrl: 'https://ww1.microchip.com/downloads/en/DeviceDoc/ATmega48A-PA-88A-PA-168A-PA-328-P-DS-DS40002061B.pdf',
    specs: { Architecture: '8-bit AVR RISC', Supply: '1.8V–5.5V', Flash: '32 KB', SRAM: '2 KB', ADC: '10-bit 6/8-ch' },
  },
  atmega2560: {
    summary: 'Microchip ATmega2560 high-pin-count 8-bit AVR microcontroller with 256KB Flash, 8KB SRAM, 4KB EEPROM, 54 digital I/O, 16 analog inputs, 4 UARTs, SPI, and I2C.',
    officialUrl: 'https://ww1.microchip.com/downloads/en/devicedoc/atmel-2549-8-bit-avr-microcontroller-atmega640-1280-1281-2560-2561_datasheet.pdf',
    specs: { Architecture: '8-bit AVR', Flash: '256 KB', SRAM: '8 KB', Supply: '4.5V–5.5V', UARTs: '4' },
  },
  attiny85: {
    summary: 'Microchip ATtiny85 compact 8-pin AVR microcontroller featuring 8KB Flash, 512B SRAM, USI serial interface, internal PLL timer PWM, and 4x 10-bit ADC inputs.',
    officialUrl: 'https://ww1.microchip.com/downloads/en/DeviceDoc/Atmel-2586-AVR-8-bit-Microcontroller-ATtiny25-ATtiny45-ATtiny85_Datasheet.pdf',
    specs: { Architecture: '8-bit AVR', Package: '8-Pin DIP', Flash: '8 KB', Supply: '2.7V–5.5V' },
  },
  stm32f103: {
    summary: 'STMicroelectronics STM32F103C8T6 medium-density performance line ARM Cortex-M3 32-bit MCU operating at 72 MHz with 64KB Flash, 20KB SRAM, two 12-bit ADCs, timers, SPI, I2C, USART, USB, and CAN.',
    officialUrl: 'https://www.st.com/resource/en/datasheet/stm32f103c8.pdf',
    specs: { Architecture: 'ARM Cortex-M3', Clock: '72 MHz', Flash: '64 KB', Supply: '2.0V–3.6V (5V-tol I/O)' },
  },
  stm32f4: {
    summary: 'STMicroelectronics STM32F401/F411 ARM Cortex-M4F MCU with hardware FPU up to 84–100MHz, 256–512KB Flash, USB OTG, multiple I2C/SPI/USART buses, and 5V-tolerant GPIO pins.',
    officialUrl: 'https://www.st.com/resource/en/datasheet/stm32f411ce.pdf',
    specs: { Architecture: 'ARM Cortex-M4F', Clock: '84–100 MHz', Flash: '256–512 KB', Supply: '1.7V–3.6V' },
  },
  rp2040: {
    summary: 'Raspberry Pi RP2040 features dual ARM Cortex-M0+ cores up to 133MHz, 264KB on-chip SRAM in 6 banks, 30 multifunction GPIO pins, 8 Programmable I/O (PIO) state machines, USB 1.1 PHY, and 4x 12-bit ADC.',
    officialUrl: 'https://datasheets.raspberrypi.com/rp2040/rp2040-datasheet.pdf',
    specs: { Architecture: 'Dual Cortex-M0+', Clock: '133 MHz', SRAM: '264 KB', PIO: '8 State Machines' },
  },
  pn532: {
    summary: 'NXP PN532 is a highly integrated 13.56 MHz contactless NFC/RFID transceiver module supporting ISO/IEC 14443A/B, MIFARE, FeliCa, and Peer-to-Peer NFC over I2C (0x24), SPI, or High-Speed UART.',
    officialUrl: 'https://www.nxp.com/docs/en/user-guide/141520.pdf',
    specs: { Frequency: '13.56 MHz', Interfaces: 'I2C / SPI / HSU', I2C_Addr: '0x24', Supply: '2.7V–5.5V' },
  },
  bme280: {
    summary: 'Bosch BME280 combined digital humidity, pressure, and temperature sensor with 1.71V–3.6V logic support over I2C (0x76/0x77) or SPI.',
    officialUrl: 'https://www.bosch-sensortec.com/media/boschsensortec/downloads/datasheets/bst-bme280-ds002.pdf',
    specs: { Interface: 'I2C / SPI', I2C_Addr: '0x76 / 0x77', Supply: '1.8V–3.6V', Measures: 'Temp, RH, Pressure' },
  },
  ssd1306: {
    summary: 'Solomon Systech SSD1306 128x64 monochrome OLED controller with integrated charge pump, GDDRAM display buffer, and I2C (0x3C/0x3D) or SPI host interface.',
    officialUrl: 'https://cdn-shop.adafruit.com/datasheets/SSD1306.pdf',
    specs: { Resolution: '128x64 px', Interface: 'I2C / SPI', I2C_Addr: '0x3C', Supply: '3.3V–5V Module' },
  },
  ili9341: {
    summary: 'Ilitek ILI9341 240x320 RGB565 TFT LCD single-chip driver communicating over high-speed 4-wire SPI with frame RAM and hardware scrolling.',
    officialUrl: 'https://cdn-shop.adafruit.com/datasheets/ILI9341.pdf',
    specs: { Resolution: '240x320 TFT', Color: '16-bit RGB565', Interface: 'SPI', Logic: '3.3V' },
  },
  dht22: {
    summary: 'AM2302 / DHT22 calibrated digital temperature (-40 to +80C) and humidity (0–100% RH) sensor communicating over a custom single-wire serial protocol.',
    officialUrl: 'https://cdn-shop.adafruit.com/datasheets/Digital+humidity+and+temperature+sensor+AM2302.pdf',
    specs: { Interface: '1-Wire Digital', Supply: '3.3V–5.5V', TempRange: '-40..80 C', Accuracy: '±0.5 C / ±2% RH' },
  },
  'hc-sr04': {
    summary: 'HC-SR04 40kHz ultrasonic ranging module measuring 2cm to 400cm distances via TRIG pulse and ECHO high-time measurement.',
    officialUrl: 'https://cdn.sparkfun.com/datasheets/Sensors/Proximity/HCSR04.pdf',
    specs: { Range: '2cm–400cm', Supply: '5.0V DC', Pins: 'VCC, TRIG, ECHO, GND', Angle: '15 deg' },
  },
  sg90: {
    summary: 'TowerPro SG90 9g micro positional servo controlled by a 50Hz PWM pulse width between 500us (0 deg) and 2400us (180 deg).',
    officialUrl: 'http://www.ee.ic.ac.uk/pcheung/teaching/DE1_EE/stores/sg90_datasheet.pdf',
    specs: { Control: '50Hz PWM (1–2ms)', Travel: '0–180 deg', Supply: '4.8V–6.0V', Torque: '1.8 kg-cm' },
  },
  l298n: {
    summary: 'ST L298N dual full-bridge high-voltage motor driver capable of driving bidirectional DC motors or bipolar stepper coils up to 46V and 2A per channel.',
    officialUrl: 'https://www.st.com/resource/en/datasheet/l298.pdf',
    specs: { Channels: 'Dual H-Bridge', Vmotor: '5V–35V', CurrentMax: '2A/ch', Control: 'IN1-IN4 + ENA/ENB PWM' },
  },
  ws2812: {
    summary: 'WS2812B 5050 addressable RGB LED integrating 24-bit constant-current PWM driver with an 800kHz single-wire NZR daisy-chain data bus.',
    officialUrl: 'https://cdn-shop.adafruit.com/datasheets/WS2812B.pdf',
    specs: { Colors: '24-bit RGB', Protocol: '800 kHz NZR Single-Wire', Supply: '3.5V–5.3V' },
  },
  lm358: {
    summary: 'LM358 low-power dual operational amplifier engineered for single-supply operation from 3V to 32V with ground-sensing input common-mode range.',
    officialUrl: 'https://www.ti.com/lit/ds/symlink/lm358.pdf',
    specs: { Channels: 'Dual Op-Amp', Supply: '3V–32V', Package: 'DIP-8', GBW: '1 MHz' },
  },
  '74hc595': {
    summary: '74HC595 8-bit serial-in, parallel-out shift register with storage latch (RCLK) and 3-state outputs for expanding MCU GPIOs over 3 pins.',
    officialUrl: 'https://www.ti.com/lit/ds/symlink/sn74hc595.pdf',
    specs: { Width: '8-Bit SIPO', Pins: 'SER, SRCLK, RCLK', Supply: '2V–6V', Outputs: 'Tri-State Push-Pull' },
  },
  ads1115: {
    summary: 'TI ADS1115 ultra-small 16-bit precision delta-sigma ADC with programmable gain amplifier (PGA) and I2C interface (0x48–0x4B).',
    officialUrl: 'https://www.ti.com/lit/ds/symlink/ads1115.pdf',
    specs: { Resolution: '16-bit 4-ch', Rate: '860 SPS', Interface: 'I2C (0x48)', Supply: '2.0V–5.5V' },
  },
  ds3231: {
    summary: 'Maxim/ADI DS3231 extremely accurate temperature-compensated real-time clock (TCXO) with I2C interface (0x68) and battery backup.',
    officialUrl: 'https://www.analog.com/media/en/technical-documentation/data-sheets/ds3231.pdf',
    specs: { Accuracy: '±2 ppm', Interface: 'I2C (0x68)', Supply: '2.3V–5.5V', Backup: 'VBAT CR2032' },
  },
  ne555: {
    summary: 'Texas Instruments NE555 precision timing circuit capable of producing accurate time delays or oscillation in monostable or astable modes from microseconds to hours.',
    officialUrl: 'https://www.ti.com/lit/ds/symlink/ne555.pdf',
    specs: { Supply: '4.5V–16V', OutputDrive: '200 mA', MaxFreq: '500 kHz' },
  },
};

export function buildDistributorLinks(partQuery: string): OnlineDatasheetHit[] {
  const q = encodeURIComponent(partQuery.trim());
  return [
    {
      source: 'Distributor Search',
      title: `AllDatasheet PDF Search: "${partQuery}"`,
      url: `https://www.alldatasheet.com/view.jsp?Searchword=${q}`,
      subtitle: 'Direct multi-manufacturer datasheet PDF index',
    },
    {
      source: 'Distributor Search',
      title: `Octopart Technical Specs & PDFs: "${partQuery}"`,
      url: `https://octopart.com/search?q=${q}`,
      subtitle: 'Datasheets, CAD footprints & distributor stock',
    },
    {
      source: 'Distributor Search',
      title: `DigiKey Component Datasheet Lookup: "${partQuery}"`,
      url: `https://www.digikey.com/en/products/result?keywords=${q}`,
      subtitle: 'Parametric specs & manufacturer PDF',
    },
    {
      source: 'Distributor Search',
      title: `Mouser Electronics Datasheet Search: "${partQuery}"`,
      url: `https://www.mouser.com/c/?q=${q}`,
      subtitle: 'Manufacturer technical sheets & pinouts',
    },
  ];
}

/**
 * Fetches live datasheet references and technical documentation from Internet APIs (CORS-enabled).
 */
export async function searchDatasheetOnline(
  partQuery: string,
  knownUrl?: string
): Promise<DatasheetLookupResult> {
  const clean = partQuery.trim();
  const lower = clean.toLowerCase();
  const curatedKey = Object.keys(CURATED_SUMMARIES)
    .sort((a, b) => b.length - a.length)
    .find((k) => lower.includes(k));
  const curated = curatedKey ? CURATED_SUMMARIES[curatedKey] : undefined;

  const hits: OnlineDatasheetHit[] = [
    {
      source: 'Built-in Offline Spec',
      title: `Bundled Studio Spec Sheet: ${clean}`,
      url: knownUrl || curated?.officialUrl || '#offline-spec',
      subtitle: curated
        ? 'Works 100% offline — bundled silicon specs & pinout summary ready'
        : 'Works 100% offline — infer pinout & electrical behavior immediately',
    },
  ];

  if (knownUrl || curated?.officialUrl) {
    hits.push({
      source: 'Official PDF',
      title: `Official Manufacturer Datasheet (${clean})`,
      url: knownUrl || curated!.officialUrl,
      subtitle: 'Primary manufacturer PDF specification link',
    });
  }

  let summary = curated?.summary ?? `Offline & online technical datasheet lookup for ${clean}.`;
  const specs: Record<string, string> = { ...(curated?.specs ?? {}) };
  let fetchedOnline = false;
  let errorNote: string | undefined;

  if (typeof fetch === 'function') {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);

      const [archiveRes, wikiRes] = await Promise.allSettled([
        fetch(
          `https://archive.org/advancedsearch.php?q=title:(${encodeURIComponent(clean)})+AND+mediatype:texts&fl[]=identifier,title,creator,year&rows=4&output=json`,
          { signal: controller.signal }
        ),
        fetch(
          `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(clean + ' microcontroller OR integrated circuit OR sensor')}&format=json&origin=*`,
          { signal: controller.signal }
        ),
      ]);
      clearTimeout(timer);

      if (archiveRes.status === 'fulfilled' && archiveRes.value.ok) {
        const json = await archiveRes.value.json();
        const docs = json?.response?.docs ?? [];
        for (const doc of docs) {
          if (!doc?.identifier) continue;
          fetchedOnline = true;
          hits.push({
            source: 'Archive.org',
            title: doc.title || doc.identifier,
            url: `https://archive.org/details/${doc.identifier}`,
            embedUrl: `https://archive.org/embed/${doc.identifier}`,
            subtitle: [doc.creator, doc.year].filter(Boolean).join(' • ') || 'Internet Archive Technical Document',
          });
        }
      }

      if (wikiRes.status === 'fulfilled' && wikiRes.value.ok) {
        const wjson = await wikiRes.value.json();
        const firstHit = wjson?.query?.search?.[0];
        if (firstHit?.title) {
          const sumRes = await fetch(
            `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(firstHit.title)}`
          );
          if (sumRes.ok) {
            const sumData = await sumRes.json();
            fetchedOnline = true;
            if (!curated && sumData.extract) {
              summary = sumData.extract;
            }
            hits.push({
              source: 'Wikipedia',
              title: sumData.title || firstHit.title,
              url: sumData.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(firstHit.title)}`,
              subtitle: sumData.description || 'Online Technical Reference',
            });
          }
        }
      }

      if (archiveRes.status === 'rejected' && wikiRes.status === 'rejected') {
        errorNote = 'Offline mode active; showing bundled local datasheet encyclopedia.';
      }
    } catch (err: any) {
      errorNote = err?.name === 'AbortError' ? 'Online query timed out; showing bundled offline spec + links.' : 'Offline mode active; showing bundled local datasheet encyclopedia.';
    }
  }

  hits.push(...buildDistributorLinks(clean));

  return {
    query: clean,
    summary,
    officialUrl: knownUrl || curated?.officialUrl,
    specs,
    hits,
    fetchedOnline,
    errorNote,
  };
}

/**
 * Generates an editable ComponentDefinition draft inferred from an online datasheet query & summary.
 */
export function inferComponentDraftFromDatasheet(
  partName: string,
  summary: string,
  datasheetUrl: string
): ComponentDefinition {
  const text = `${partName} ${summary}`.toLowerCase();
  let category: ComponentCategory = 'Custom';
  let packageStyle: PackageStyle = 'dip-ic';
  let behavior: ComponentDefinition['behavior'] = 'custom-logic';
  let pins: PinDef[] = [
    { id: 'VCC', label: 'VCC', side: 'left', offset: 22, type: 'vcc' },
    { id: 'IN1', label: 'IN1', side: 'left', offset: 40, type: 'gpio' },
    { id: 'IN2', label: 'IN2', side: 'left', offset: 58, type: 'gpio' },
    { id: 'GND', label: 'GND', side: 'left', offset: 76, type: 'gnd' },
    { id: 'OUT1', label: 'OUT1', side: 'right', offset: 36, type: 'gpio' },
    { id: 'OUT2', label: 'OUT2', side: 'right', offset: 58, type: 'gpio' },
  ];
  let i2cAddress: number | undefined;
  let bodyColor = '#1e293b';

  if (text.includes('i2c') || text.includes('sensor') || text.includes('bmp') || text.includes('bme') || text.includes('ina')) {
    category = 'Sensors';
    packageStyle = 'sensor-module';
    behavior = text.includes('i2c') ? 'i2c-device' : 'analog-sensor';
    i2cAddress = 0x40;
    bodyColor = '#1d4ed8';
    pins = [
      { id: 'VCC', label: 'VCC', side: 'left', offset: 20, type: 'vcc' },
      { id: 'GND', label: 'GND', side: 'left', offset: 38, type: 'gnd' },
      { id: 'SCL', label: 'SCL', side: 'left', offset: 56, type: 'i2c_scl' },
      { id: 'SDA', label: 'SDA', side: 'left', offset: 74, type: 'i2c_sda' },
    ];
  } else if (text.includes('led') || text.includes('diode')) {
    category = 'LEDs & Lighting';
    packageStyle = 'led';
    behavior = 'led';
    bodyColor = '#ef4444';
    pins = [
      { id: 'A', label: 'A (+)', side: 'left', offset: 22, type: 'passive' },
      { id: 'K', label: 'K (-)', side: 'right', offset: 22, type: 'passive' },
    ];
  } else if (text.includes('mosfet') || text.includes('transistor') || text.includes('regulator')) {
    category = 'Semiconductors & Analog ICs';
    packageStyle = 'three-pin';
    behavior = text.includes('regulator') ? 'regulator' : 'mosfet-n';
    pins = [
      { id: 'IN', label: 'IN/G', side: 'left', offset: 22, type: 'gpio' },
      { id: 'GND', label: 'GND/S', side: 'left', offset: 48, type: 'gnd' },
      { id: 'OUT', label: 'OUT/D', side: 'right', offset: 34, type: 'passive' },
    ];
  }

  const slug = partName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || 'custom-part';

  return {
    kind: `custom-${slug}-${Date.now().toString(36).slice(-4)}`,
    name: partName.trim() || 'Custom Part',
    partNumber: partName.trim().toUpperCase() || 'CUSTOM-01',
    category,
    description: summary.slice(0, 220),
    packageStyle,
    width: 128,
    height: Math.max(70, pins.length * 16 + 24),
    bodyColor,
    pins,
    datasheetUrl,
    specs: {
      Source: 'Datasheet Import',
      Logic: text.includes('3.3v') ? '3.3V' : '3.3V / 5V',
    },
    behavior,
    defaultProps: i2cAddress ? { i2cAddress, value: 42 } : { value: 1 },
    i2cAddress,
    isCustom: true,
  };
}
