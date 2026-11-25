import { definePart } from '../../sdk';

/** Worked example: a resistor-like analog part with a SPICE subcircuit (generic textbook model). */
export default definePart({
  part: {
    kind: 'example-ntc-thermistor',
    name: 'NTC thermistor 10k (example)',
    partNumber: 'NTC-10K-3950',
    category: 'Sensors',
    accuracy: 'generic-model',
    geometry: {
      width: 60,
      height: 24,
      pins: [
        { id: 'A', label: 'A', type: 'passive', x: 0, y: 12, side: 'left' },
        { id: 'B', label: 'B', type: 'passive', x: 60, y: 12, side: 'right' },
      ],
    },
    variants: [
      { id: 'b3950', label: '10k, B=3950', props: { r25: 10000, beta: 3950 } },
      { id: 'b3435', label: '10k, B=3435', props: { r25: 10000, beta: 3435 } },
    ],
    defaultVariant: 'b3950',
    defaultProps: { r25: 10000, beta: 3950, tempC: 25 },
    source: { datasheetUrl: 'https://example.com/ntc-10k-3950-datasheet.pdf', dimensionsMm: { width: 5, height: 2 } },
    views: { realistic: { id: 'axial' }, schematic: { id: 'thermistor' } },
  },
  electrical: {
    type: 'spice',
    subckt: 'NTC',
    pinOrder: ['A', 'B'],
    // R(T) = R25 * exp(B * (1/T - 1/T25)); here evaluated by the solver per step from tempC.
    netlist: '.subckt NTC A B params: r25=10k beta=3950 tempC=25\nR1 A B {r25*exp(beta*(1/(tempC+273.15)-1/298.15))}\n.ends NTC\n',
  },
});
