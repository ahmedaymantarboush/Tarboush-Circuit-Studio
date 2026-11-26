# Noise model (project.simulation.noise)

Off: the solver and sensors return exactly the clean values. On, with the project seed, results are deterministic: the same seed gives the same numbers, a different seed gives different ones. Every sample is a pure function of (seed, part id, frame), see `src/simulation/noise.ts`.

| Source | What it adds | Basis | Label |
| --- | --- | --- | --- |
| Resistor (`resistor` behaviour) | Johnson-Nyquist thermal noise as a Norton current source, In = sqrt(4 k T B / R) per frame, T = 300 K, B = 1/(2 dt) | Physics (k = 1.380649e-23 J/K). Microvolt scale: invisible at the 1 mV telemetry resolution unless noise is on, in which case node voltages are reported to 1 nV. | closed form, tested |
| DHT22 / AM2302 reading | Gaussian with sigma = repeatability / 3 (0.2 C, 1 %RH), a new sample every 2 s, rounded to 0.1 | AM2302 datasheet: repeatability +-1 %RH and +-0.2 C, resolution 0.1, collecting period 2 s. Treating the bound as 3 sigma is an assumption. | datasheet bound, assumption flagged |
| Op-amp inputs | Constant seeded offset up to +-2 mV | Start-up kick for balanced oscillators; not a model of a specific part's offset | kick only |

Not covered: DHT11 and every other sensor (no repeatability figure has been read for them), HC-SR04, ADC noise, supply ripple, 1/f noise, shot noise in junctions. Capacitors, inductors and semiconductors add none.
