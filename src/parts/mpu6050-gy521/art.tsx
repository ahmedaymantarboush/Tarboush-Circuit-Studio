import React from 'react';
import { registerPartArt } from '../artRegistry';
import { Chip, PcbBase, Pads, boxSymbol } from '../moduleArt';

registerPartArt('gy521-board', 'realistic', ({ def, selected }) => (
  <svg width={def.width} height={def.height} style={{ overflow: 'visible', display: 'block' }}>
    <PcbBase w={def.width} h={def.height} color="#1d4ed8" edge="#1e3a8a" glow="#93c5fd" selected={selected} />
    <Chip x={58} y={28} w={44} h={44} label="MPU-6050" />
    <Chip x={50} y={96} w={26} h={14} label="LDO" />
    <rect x={88} y={98} width={10} height={6} fill="#d6b37c" stroke="#7c5a2a" />
    <rect x={88} y={110} width={10} height={6} fill="#d6b37c" stroke="#7c5a2a" />
    <circle cx={96} cy={140} r={3} fill="#ef4444" />
    <text x={72} y={166} fontSize={8} fill="#e2e8f0" fontFamily="monospace" textAnchor="middle" fontWeight={700}>GY-521</text>
    <Pads pins={def.pins} w={def.width} h={def.height} />
  </svg>
));
registerPartArt('gy521-symbol', 'schematic', boxSymbol('GY-521'));
