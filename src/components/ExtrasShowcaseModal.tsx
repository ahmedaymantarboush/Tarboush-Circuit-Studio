import React from 'react';
import {
  Activity,
  BatteryCharging,
  Cpu,
  Globe,
  Layers,
  ShieldAlert,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';

interface Props {
  onClose: () => void;
  onTriggerFeature: (action: 'autowire' | 'genfirmware' | 'datasheet' | 'component' | 'hex' | 'faults' | 'logic' | 'cpu') => void;
}

export const ExtrasShowcaseModal: React.FC<Props> = ({ onClose, onTriggerFeature }) => {
  const features = [
    {
      icon: <ShieldAlert size={18} color="#ef4444" />,
      title: '1. Live Electrical Fault & Thermal "Smoke Test" Guard',
      desc: 'Continuously detects short circuits, LED overcurrent (>40mA without a series resistor), reverse electrolytic polarity, and 5V logic driving 3.3V-only ESP32/ARM pins.',
      actionLabel: 'Inspect Faults Dock',
      action: 'faults' as const,
    },
    {
      icon: <Wand2 size={18} color="#FF9852" />,
      title: '2. 1-Click Smart Auto-Wire to Active MCU',
      desc: 'Select any sensor, display, LED, or NFC module and click Auto-Wire to automatically connect VCC, GND, I2C SDA/SCL, SPI, UART TX↔RX crossover, or free GPIO/ADC pins.',
      actionLabel: 'Auto-Wire Now',
      action: 'autowire' as const,
    },
    {
      icon: <Activity size={18} color="#22c55e" />,
      title: '3. 8-Ch Logic Analyzer + Protocol & PN532 NFC Sniffer',
      desc: 'Captures live 8-channel digital logic waves alongside decoded UART, I2C, SPI, PWM, Wi-Fi, and PN532 NFC Tag UID transactions.',
      actionLabel: 'Open Logic & Protocol Tab',
      action: 'logic' as const,
    },
    {
      icon: <BatteryCharging size={18} color="#eab308" />,
      title: '4. Live Power Budget & Battery Life Estimator',
      desc: 'Computes real-time milliamp draw and milliwatt power across MCUs, Wi-Fi radios, LEDs, and motors with CR2032, AA, 9V, and 18650 runtime estimates.',
      actionLabel: 'Open Power Budget',
      action: 'faults' as const,
    },
    {
      icon: <Sparkles size={18} color="#c084fc" />,
      title: '5. Circuit-to-Firmware Auto-Generator',
      desc: 'Reads your actual canvas wiring and generates ready-to-run ESP-IDF main.c, Arduino .ino, STM32 HAL, or MicroPython code matching your wired components.',
      actionLabel: 'Generate Firmware',
      action: 'genfirmware' as const,
    },
    {
      icon: <Cpu size={18} color="#f59e0b" />,
      title: '6. Live CPU Register, Flash Dump & Disassembly Debugger',
      desc: 'Inspect live PC, SP, Registers, Cycle Counts, and decoded AVR8 / ARM Thumb / RISC-V assembly while stepping or running firmware.',
      actionLabel: 'Open CPU Debugger',
      action: 'cpu' as const,
    },
    {
      icon: <Globe size={18} color="#FF9852" />,
      title: '7. Internet Datasheet Search -> 1-Click Part Importer',
      desc: 'Search live online manuals & Wikipedia specs for any IC or sensor and import it directly as a new editable Studio component.',
      actionLabel: 'Open Datasheet Browser',
      action: 'datasheet' as const,
    },
    {
      icon: <Layers size={18} color="#4ade80" />,
      title: '8. ESP-IDF Interactive Menuconfig + KiCad/SPICE/BOM Exports',
      desc: 'Configure ESP-IDF target MHz, Flash MB, FreeRTOS tick rate, and export BOM (.csv), SPICE (.cir), KiCad (.net), SVG, PNG, and .tcs snapshots.',
      actionLabel: 'Open Component Studio',
      action: 'component' as const,
    },
  ];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 900 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
            <Sparkles size={17} color="#fbbf24" />
            Pro Studio Innovations — All Capabilities Included
          </div>
          <button className="btn btn-sm" onClick={onClose}>
            <X size={14} /> Close
          </button>
        </div>

        <div className="modal-body resp-grid-2">
          {features.map((f, idx) => (
            <div
              key={idx}
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
                borderRadius: 10,
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
                  {f.icon}
                  <span>{f.title}</span>
                </div>
                <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--syn-text)', lineHeight: 1.45 }}>{f.desc}</p>
              </div>
              <div>
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    onTriggerFeature(f.action);
                    onClose();
                  }}
                >
                  {f.actionLabel}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
