import { definePart } from '../sdk';

/**
 * Reference SDK part (Simulation team): resistor-like analog part as a PRIMITIVE.
 * Physics: NTC beta equation R(T) = R25 * exp(B * (1/T - 1/298.15)), evaluated per frame
 * from the tempC prop. Generic textbook model, datasheet parameters.
 */
export default definePart({
  part: {
    kind: 'ntc-3950',
    name: 'NTC Thermistor 10k B3950',
    partNumber: 'MF52-103-3950',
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
      { id: '10k', label: '10k @25C', props: { r25: 10000, beta: 3950 } },
      { id: '100k', label: '100k @25C', props: { r25: 100000, beta: 3950 } },
    ],
    defaultVariant: '10k',
    defaultProps: { r25: 10000, beta: 3950, temperatureC: 25 },
    source: { datasheetUrl: 'https://www.cantherm.com/wp-content/uploads/2017/05/cantherm_mf52-1.pdf', dimensionsMm: { width: 5, height: 2 } },
    views: { realistic: { id: 'axial' }, schematic: { id: 'thermistor' } },
  },
  electrical: {
    type: 'primitive',
    kernel: 'resistor',
    params: { resistance: { eq: 'ntc-beta' } },
  },
  claims: { telemetry: [], faults: [] },
});
