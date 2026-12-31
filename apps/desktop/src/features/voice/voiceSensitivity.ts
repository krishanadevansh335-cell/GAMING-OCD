export type SensitivityMode = 'continuous' | 'manual' | 'automatic';

// dBFS RMS gate with attack smoothing and a speech hold. Automatic mode
// estimates the floor while closed, slowly enough to avoid tracking speech.
export class VoiceGate {
  private level = -90;
  private floor = -65;
  private holdUntil = 0;
  private open = false;

  update(db: number, now: number, mode: SensitivityMode, threshold: number) {
    this.level = Math.max(-90, Math.min(0, this.level * 0.35 + db * 0.65));
    if (!this.open && this.level < this.floor + 8) {
      this.floor = Math.max(-85, Math.min(-35, this.floor * 0.98 + this.level * 0.02));
    }
    const effective = mode === 'automatic' ? Math.max(-60, Math.min(-20, this.floor + 12)) : threshold;
    if (mode === 'continuous' || this.level >= effective) this.holdUntil = now + 300;
    this.open = mode === 'continuous' || now < this.holdUntil;
    return { open: this.open, level: this.level, threshold: effective };
  }
}
