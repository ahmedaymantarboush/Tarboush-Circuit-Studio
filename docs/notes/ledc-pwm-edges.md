# LEDC / PWM pad edges (brief 2, spec-only)

Opened 2026-12-02. Behaviour added: cycle-stamped rising/falling edges for ESP32-family PWM pins,
alongside the existing averaged-duty drive (which is unchanged). Consumers that need edges (logic
analyzer, a frequency counter, a pin read by another MCU, an optocoupler) drain
`takePwmPadEdges()` on the runner (worker and proxy forward it, capped and counted); slow
consumers keep the averaged duty.

Sources opened (both listed in `docs/ledgers/sources.json`; nothing copied):

- ESP32-S3 Technical Reference Manual v1.8, chapter 35 LED PWM Controller.
- ESP-IDF LED PWM Controller programming guide, ESP32-S3 (Apache-2.0 docs).

## First consumer: a servo's pulse (2026-12-03)

`src/simulation/esp32sim/pwmMeasure.ts` (PwmPadTap) is the first thing that reads `takePwmPadEdges()`.
It measures the high time of a complete pulse and the period between two rising edges per board pin,
keeping state across windows so a pulse that straddles two of them is measured once, from its own
rising edge. The engine feeds it every step and drives a servo's horn from the measured pulse when the
part states a pulse range (SG90: 500-2400 us, the catalog's datasheet field); a kind with no stated
range keeps the averaged-duty mapping (MG996R), and so does every window with no complete pulse. The
averaged-duty drive path is untouched.

- Stated limitation, out-of-range pulses: a measured pulse outside the part's stated range is clamped to the
  horn's travel (0-180 degrees), never ignored and never sent back to the averaged-duty mapping. The reason is
  physical, not cosmetic: a real servo driven outside its stated pulse range holds against its end stop, so the model
  jams the horn there too. The consequence is a visible one - a noisy edge stream that yields a nonsense pulse shows
  as a horn pinned at an end stop, which is what the hardware would do, and not as a quiet fallback to the duty
  average. The tap's own guards (edge order, incomplete pulses, the per-feed cap) are what keep the pulse from being
  nonsense in the first place.

Limits, stated: the pulse is measured between synthesized edges (generic-model, not silicon); a first
falling edge with no rise before it is counted `incomplete`, never turned into a pulse; one feed walks
at most `PWM_MEASURE_MAX_EDGES_PER_FEED` edges and counts the excess in `droppedEdges`; an edge older
than the pin's last edge is ignored (per pin, because a window interleaves pins); the angle range is
the part's own catalog figure, so a servo with no figure shows the duty mapping, not a guess.

## TRM facts the model uses (chapter 35)

- A channel is a timer plus a generator. Timer: clock source (APB_CLK 80 MHz, RC_FAST_CLK
  17.5 MHz, XTAL_CLK 40 MHz; 35.3.2.1), fractional divider LEDC_CLK_DIV = A + B/256 from the raw
  18-bit LEDC_CLK_DIV_TIMERx field (35.3.2.2), counter of LEDC_TIMERx_DUTY_RES bits, max 14 on
  S3 (35.3.2.3). Period = divider * 2^res source clocks (f_PWM formula, 35.3.2.3).
- Generator: output rises when the counter reaches Hpointn (LEDC_HPOINT_CHn) and falls when it
  reaches Lpointn = LEDC_HPOINT_CHn + LEDC_DUTY_CHn[18:4]; both are sampled on every counter
  overflow (35.3.3). A reconfiguration latched by LEDC_PARA_UP_CHn / LEDC_TIMERx_PARA_UP takes
  effect on the next overflow (35.3.2.2, 35.3.3). Duty fading moves Lpointn in steps, one step
  per LEDC_DUTY_CYCLE_CHn overflows (35.3.4), so fade steps land on period boundaries.
- Duty 0 is a steady low, duty 2^res a steady high (ESP-IDF guide: the duty range is
  0..2^duty_resolution). LEDC_SIG_OUT_EN_CHn = 0 holds the pad at LEDC_IDLE_LV_CHn (35.3.3).

## Modelling decisions and stated limits

- Edge times are exact rationals of guest cycles with integer carry: the period anchor is never
  rounded, so chunked observation cannot drift the phase (rational.ts, ledcPad.ts).
- The time base is the board's single CPU frequency (the engine's hz; brief 1). Guest cycles are
  what every cycle-stamped consumer in this bridge already uses.
- Fractional division: the TRM says A/A+1 source clocks alternate "evenly distributed" without
  giving the distribution's phase, so counts sit at the exact average interval; a real count can
  be up to one source clock early or late.
- The engine reports a channel's effective frequency and duty as a snapshot, not the
  register-write cycle. A change first observed before a run window applies at the first period
  boundary at or after the window start; a change first observed after it applies at the first
  boundary at or after the window end. Hardware lands updates on overflows either way, so only
  the in-window observation latency is approximate.
- From a snapshot (hz + 16-bit duty) the hardware phase (hpoint) is unobservable: rises sit at
  the period start. Register-shaped `configure()` keeps hpoint exact for callers that have it.
- A window is capped (`PWM_EDGES_PER_PIN_WINDOW_MAX`, `PWM_EDGES_PER_FRAME_MAX`): a truncated
  edge list is always loud (`capped`/`dropped`, `pwmDroppedEdges`, proxy
  `stats().pwmEdgesDropped`/`workerPwmDroppedEdges`), never silently short.

Accuracy label: generic-model. Tests: `src/__tests__/ledcPad.test.ts`.
