import React from 'react';
import { Palette, RotateCcw, Sliders, Upload } from 'lucide-react';
import type { AppearanceSettings, ThemeMode } from '../data/mockData';
import { GlassSurface } from './Glass';

interface SettingsViewProps {
  theme: ThemeMode;
  onSetTheme: (t: ThemeMode) => void;
  appearance: AppearanceSettings;
  onUpdate: (patch: Partial<AppearanceSettings>) => void;
  onReset: () => void;
  onUploadWallpaper: (file: File | null) => void;
  hasCustomWallpaper: boolean;
}

export const SettingsAppearanceView: React.FC<SettingsViewProps> = ({
  theme,
  onSetTheme,
  appearance,
  onUpdate,
  onReset,
  onUploadWallpaper,
  hasCustomWallpaper,
}) => (
  <div className="lg-fade-in space-y-3.5 pb-6">
    {/* Three Themes */}
    <GlassSurface panel className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-lg font-bold text-[var(--lg-text)]">
          <Palette size={18} className="text-[var(--lg-accent)]" /> Appearance &amp; Liquid Glass
        </h1>
        <button type="button" onClick={onReset} className="lg-btn lg-btn-ghost inline-flex items-center gap-1.5 px-3 py-1.5 text-xs">
          <RotateCcw size={13} /> Restore Defaults
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {(
          [
            ['wine', 'Wine Red Glass', '#2A0A10 · #E84A50 · #E8D5B5', ['#2A0A10', '#E84A50', '#E8D5B5']],
            ['emerald', 'Emerald Glass', '#050907 · #0C251A · #00D68F', ['#050907', '#0C251A', '#00D68F']],
            ['adaptive', 'Adaptive Glass', 'Follows selected game artwork', ['#D4A657', '#721C36', '#7DD3FC']],
          ] as const
        ).map(([id, title, sub, dots]) => (
          <button
            key={id}
            type="button"
            onClick={() => onSetTheme(id)}
            className={`lg-btn flex items-center justify-between border p-4 text-left ${
              theme === id
                ? 'border-[var(--lg-accent)] bg-[var(--lg-accent-soft)]'
                : 'border-white/15 bg-black/25 hover:border-white/30'
            }`}
          >
            <div>
              <p className="text-sm font-bold text-[var(--lg-text)]">{title}</p>
              <p className="mt-0.5 text-[10px] text-[var(--lg-muted)]">{sub}</p>
            </div>
            <div className="flex gap-1">
              {dots.map((c) => (
                <span key={c} className="h-4 w-4 rounded-full ring-1 ring-white/25" style={{ backgroundColor: c }} />
              ))}
            </div>
          </button>
        ))}
      </div>
    </GlassSurface>

    {/* Full Customization Sliders */}
    <GlassSurface panel className="space-y-4 p-5">
      <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--lg-text)]">
        <Sliders size={16} className="text-[var(--lg-accent)]" /> Live Glass Controls
      </h2>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {[
          { label: 'Glass Transparency', min: 0.15, max: 0.35, step: 0.01, val: appearance.glassOpacity, disp: `${Math.round(appearance.glassOpacity * 100)}%`, onChange: (v: number) => onUpdate({ glassOpacity: v }) },
          { label: 'Blur Intensity', min: 0, max: 36, step: 1, val: appearance.blurPx, disp: `${appearance.blurPx}px`, onChange: (v: number) => onUpdate({ blurPx: v }) },
          { label: 'Reflection Intensity', min: 0, max: 0.45, step: 0.02, val: appearance.reflectionIntensity, disp: `${Math.round(appearance.reflectionIntensity * 100)}%`, onChange: (v: number) => onUpdate({ reflectionIntensity: v }) },
          { label: 'Background Brightness', min: 0.45, max: 1.1, step: 0.05, val: appearance.bgBrightness, disp: `${Math.round(appearance.bgBrightness * 100)}%`, onChange: (v: number) => onUpdate({ bgBrightness: v }) },
          { label: 'Ambient Lighting Intensity', min: 0, max: 1, step: 0.05, val: appearance.ambientIntensity, disp: `${Math.round(appearance.ambientIntensity * 100)}%`, onChange: (v: number) => onUpdate({ ambientIntensity: v }) },
          { label: 'Corner Roundness', min: 16, max: 32, step: 2, val: appearance.cornerRadius, disp: `${appearance.cornerRadius}px`, onChange: (v: number) => onUpdate({ cornerRadius: v }) },
          { label: 'Wallpaper Rotation Interval', min: 10, max: 90, step: 5, val: appearance.rotationIntervalSec, disp: `${appearance.rotationIntervalSec}s`, onChange: (v: number) => onUpdate({ rotationIntervalSec: v }) },
        ].map((s) => (
          <label key={s.label} className="space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-[var(--lg-text)]">{s.label}</span>
              <span className="font-mono text-[var(--lg-accent-2)] tabular-nums">{s.disp}</span>
            </div>
            <input
              type="range"
              min={s.min}
              max={s.max}
              step={s.step}
              value={s.val}
              onChange={(e) => s.onChange(Number(e.target.value))}
              className="w-full accent-[var(--lg-accent)]"
            />
          </label>
        ))}
      </div>

      {/* Toggles */}
      <div className="grid grid-cols-1 gap-2.5 pt-2 sm:grid-cols-2 lg:grid-cols-3">
        {[
          { label: 'Liquid Glass Enabled', key: 'glassEnabled' as const },
          { label: 'Dynamic Accent Colors', key: 'dynamicAccents' as const },
          { label: 'Pause Wallpaper Rotation', key: 'rotationPaused' as const },
          { label: 'Reduced Transparency', key: 'reducedTransparency' as const },
          { label: 'Performance Mode', key: 'performanceMode' as const },
        ].map(({ label, key }) => (
          <button
            key={key}
            type="button"
            onClick={() => onUpdate({ [key]: !appearance[key] })}
            className="lg-btn flex items-center justify-between border border-white/15 bg-black/25 px-3.5 py-2.5 text-xs"
          >
            <span className="text-[var(--lg-text)]">{label}</span>
            <span className={appearance[key] ? 'font-semibold text-[var(--lg-accent)]' : 'text-[var(--lg-muted)]'}>
              {appearance[key] ? 'On' : 'Off'}
            </span>
          </button>
        ))}

        {/* Custom Wallpaper Upload */}
        <label className="lg-btn lg-btn-ghost flex cursor-pointer items-center justify-center gap-2 px-3.5 py-2.5 text-xs font-medium">
          <Upload size={14} className="text-[var(--lg-accent)]" />
          <span>{hasCustomWallpaper ? 'Replace Wallpaper' : 'Upload Wallpaper'}</span>
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => onUploadWallpaper(e.target.files?.[0] ?? null)}
          />
        </label>
      </div>
    </GlassSurface>
  </div>
);
