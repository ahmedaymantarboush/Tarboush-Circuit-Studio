import React from 'react';
import { makeEB } from '../services/editorBarStrings';
import { MAX_SPEED, SLIDER_MAX, SPEED_PRESETS, describeSpeed, formatSpeed, sliderToSpeed, speedToSlider } from '../simulation/simSpeed';

interface Props {
  speed: number;
  onChange: (speed: number) => void;
  running: boolean;
  /** Measured simulated/wall ratio from SpeedMeter, null when unknown. */
  achieved: number | null;
  /** Phone toolbar: just the preset select, no slider or readout. */
  compact?: boolean;
  lang?: string;
}

/** Preset list + continuous log slider + a readout of the speed the machine actually reached. */
export function SpeedControl({ speed, onChange, running, achieved, compact = false, lang }: Props) {
  const t = makeEB(lang);
  const isPreset = SPEED_PRESETS.includes(speed);
  const text = describeSpeed({ running, target: speed, achieved }, t as never);
  const behind = running && achieved !== null && speed !== MAX_SPEED && achieved < speed * 0.9;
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
