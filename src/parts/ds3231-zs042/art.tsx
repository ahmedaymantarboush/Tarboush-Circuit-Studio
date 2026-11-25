import React from 'react';
import { registerPartArt } from '../artRegistry';
import { Chip, PcbBase, Pads, boxSymbol } from '../moduleArt';

registerPartArt('zs042-board', 'realistic', ({ def, selected }) => (
  <svg width={def.width} height={def.height} style={{ overflow: 'visible', display: 'block' }}>
    <PcbBase w={def.width} h={def.height} color="#1e40af" edge="#1e3a8a" glow="#93c5fd" selected={selected} />
    <Chip x={52} y={18} w={50} h={18} label="DS3231SN" />
    <Chip x={58} y={44} w={38} h={14} label="AT24C32" />
    <circle cx={90} cy={96} r={26} fill="#cbd5e1" stroke="#64748b" strokeWidth={2} />
    <circle cx={90} cy={96} r={20} fill="#e2e8f0" />
    <text x={90} y={95} fontSize={6.5} fill="#334155" fontFamily="monospace" textAnchor="middle">CR2032</text>
    <text x={90} y={104} fontSize={6.5} fill="#334155" fontFamily="monospace" textAnchor="middle">3V +</text>
    <rect x={44} y={66} width={8} height={5} fill="#d6b37c" stroke="#7c5a2a" />
    <rect x={44} y={74} width={8} height={5} fill="#d6b37c" stroke="#7c5a2a" />
    <text x={70} y={142} fontSize={8} fill="#e2e8f0" fontFamily="monospace" textAnchor="middle" fontWeight={700}>ZS-042</text>
    <Pads pins={def.pins} w={def.width} h={def.height} />
  </svg>
));
registerPartArt('zs042-symbol', 'schematic', boxSymbol('ZS-042'));
