import React from 'react';
import { registerPartArt } from '../artRegistry';
import { Chip, PcbBase, Pads, boxSymbol } from '../moduleArt';

registerPartArt('pn532v3-board', 'realistic', ({ def, selected }) => (
  <svg width={def.width} height={def.height} style={{ overflow: 'visible', display: 'block' }}>
    <PcbBase w={def.width} h={def.height} color="#b91c1c" edge="#7f1d1d" glow="#fca5a5" selected={selected} />
    {[0, 1, 2, 3].map((i) => (
      <rect key={i} x={48 + i * 5} y={14 + i * 5} width={90 - i * 10} height={84 - i * 10} rx={4} fill="none" stroke="#fde68a" strokeWidth={1.4} opacity={0.85} />
    ))}
    <Chip x={72} y={46} w={42} h={20} label="PN532" />
    <rect x={48} y={112} width={34} height={16} rx={2} fill="#1f2937" stroke="#374151" />
    <rect x={52} y={118} width={11} height={7} fill="#f8fafc" />
    <rect x={66} y={118} width={11} height={7} fill="#f8fafc" />
    <text x={65} y={140} fontSize={6} fill="#fecaca" fontFamily="monospace" textAnchor="middle">I2C HSU SPI</text>
    <text x={118} y={150} fontSize={8} fill="#fef2f2" fontFamily="monospace" textAnchor="middle" fontWeight={700}>PN532 V3</text>
    <Pads pins={def.pins} w={def.width} h={def.height} />
  </svg>
));
registerPartArt('pn532v3-symbol', 'schematic', boxSymbol('PN532 V3'));
