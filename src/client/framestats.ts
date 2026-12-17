/** Test-mode frame diagnostics: what an fps average hides (hitches, uneven steps, refresh rate). */

/** A frame slower than this is a visible hitch at 60 Hz. */
const SLOW_MS = 25;
/** Frames kept for the refresh-rate median. */
const WINDOW = 600;

export interface FrameSummary { hz: number; slow: number; worstMs: number; uneven: number }

export class FrameStats {
  private ms: number[] = [];
  private slow = 0;
  private worst = 0;
  private uneven = 0;

  record(frameMs: number, steps: number): void {
    this.ms.push(frameMs);
    if (this.ms.length > WINDOW) this.ms.shift();
    if (frameMs > SLOW_MS) this.slow++;
    if (frameMs > this.worst) this.worst = frameMs;
    if (steps !== 1) this.uneven++;
  }

  reset(): void { this.ms = []; this.slow = 0; this.worst = 0; this.uneven = 0; }

  summary(): FrameSummary {
    if (!this.ms.length) return { hz: 0, slow: 0, worstMs: 0, uneven: 0 };
    const sorted = [...this.ms].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)]!;
    return { hz: Math.round(1000 / median), slow: this.slow, worstMs: Math.round(this.worst), uneven: this.uneven };
  }
}

/** The GPU the page draws with; "SwiftShader" or "Basic Render" means software drawing. */
export function gpuName(): string {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    if (!gl) return 'no webgl';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    return name.replace(/^ANGLE \(|\)$/g, '').replace(/^[^,]+, /, '').replace(/\s*\(0x.*$|\s*Direct3D.*$/, '').slice(0, 40);
  } catch { return 'unknown'; }
}
