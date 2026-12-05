import React from 'react';
import { makeEB } from '../services/editorBarStrings';
import { describePacing, type PacingSnapshot } from '../simulation/pacing/verdict';
import { MAX_SPEED, SLIDER_MAX, SPEED_PRESETS, formatSpeed, sliderToSpeed, speedToSlider } from '../simulation/simSpeed';

interface Props {
  speed: number;
  onChange: (speed: number) => void;
  running: boolean;
  /** Measured simulated/wall ratio from SpeedMeter, null when unknown. */
  achieved: number | null;
  /** The frame's pacing snapshot (applied rate, windowed dropped share, pin lag). Without it the readout judges the rate alone. */
  pacing?: PacingSnapshot | null;
  /** Phone toolbar: just the preset select, no slider or readout. */
  compact?: boolean;
  lang?: string;
}

/** Preset list + continuous log slider + a readout of the speed the machine actually reached. */
export function SpeedControl({ speed, onChange, running, achieved, pacing, compact = false, lang }: Props) {
  const t = makeEB(lang);
  const isPreset = SPEED_PRESETS.includes(speed);
  // One verdict for the toolbar and the monitor panel. `achieved` stays the rate source so the readout never shows a
  // number the meter did not measure; the snapshot adds the dropped share and the pin lag the panel also judges.
  const verdict = describePacing({ ...pacing, running, target: speed, applied: achieved }, formatSpeed, t as never);
  const text = verdict.short;
  const behind = verdict.state === 'dropping' || verdict.state === 'lagging';
  return (
    <div className={compact ? 'speed-control speed-control-compact' : 'speed-control'} role="group" aria-label={t('speedGroup')}>
      <select
        className="speed-select"
        aria-label={t('speedPreset')}
        value={isPreset ? String(speed) : 'custom'}
        onChange={(e) => e.target.value !== 'custom' && onChange(Number(e.target.value))}
      >
        {SPEED_PRESETS.map((p) => (
          <option key={String(p)} value={String(p)}>{p === MAX_SPEED ? t('speedMax') : formatSpeed(p)}</option>
        ))}
        {!isPreset && <option value="custom">{formatSpeed(speed)}</option>}
      </select>
      {!compact && <input
        className="speed-slider"
        type="range"
        min={0}
        max={SLIDER_MAX}
        step={1}
        value={speedToSlider(speed)}
        aria-label={t('speedLabel')}
        aria-valuetext={speed === MAX_SPEED ? t('speedValueMax') : t('speedValueOf', formatSpeed(speed))}
        title={t('speedTip')}
        onChange={(e) => onChange(sliderToSpeed(Number(e.target.value)))}
      />}
      {!compact && <span className={`speed-readout${behind ? ' speed-readout-behind' : ''}`} data-testid="speed-readout" role="status" aria-live="off">
        {text}
      </span>}
    </div>
  );
}
