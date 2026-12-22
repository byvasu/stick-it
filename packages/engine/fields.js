// Blender Geometry Nodes-inspired deterministic Field evaluator + OpenUSD Primvars mapper.
// Safely evaluates pure numeric expressions over { i, count, u, v, x, y, t, seed } without arbitrary eval!

import { clamp, lerp } from './math.js';
import { fbm2D, noise2D } from './physics.js';

export function evalField(spec, vars = {}) {
  if (typeof spec === 'number') return spec;
  if (!spec || typeof spec !== 'object') return 0;

  const u = vars.u ?? 0;
  const i = vars.i ?? 0;
  const x = vars.x ?? 0;
  const y = vars.y ?? 0;
  const t = vars.t ?? 0;
  const seed = vars.seed ?? 0;

  const kind = spec.kind || 'constant';
  switch (kind) {
    case 'constant': return spec.value ?? 0;
    case 'linear_ramp': return lerp(spec.from ?? 0, spec.to ?? 1, clamp(vars[spec.input || 'u'] ?? u, 0, 1));
    case 'sine_wave': {
      const inp = vars[spec.input || 'u'] ?? u;
      return (spec.bias ?? 0) + Math.sin(inp * (spec.freq ?? 1) * Math.PI * 2 + (spec.phase ?? 0)) * (spec.amp ?? 1);
    }
    case 'noise': {
      const sc = spec.scale ?? 0.02;
      const val = fbm2D(x * sc + i * 0.37, y * sc + t * (spec.timeSpeed ?? 0), spec.octaves ?? 3, seed);
      return (spec.bias ?? 0) + val * (spec.amp ?? 1);
    }
    case 'noise1d': {
      const val = noise2D(i * (spec.freq ?? 0.7), t * (spec.timeSpeed ?? 0), seed);
      return (spec.bias ?? 0) + val * (spec.amp ?? 1);
    }
    case 'falloff': {
      const dist = Math.hypot(x - (spec.cx ?? 0), y - (spec.cy ?? 0));
      const r = Math.max(1e-4, spec.radius ?? 200);
      const k = clamp(1 - dist / r, 0, 1);
      return lerp(spec.outside ?? 0, spec.inside ?? 1, k * k);
    }
    default:
      return 0;
  }
}

/**
 * Evaluate OpenUSD-style `primvars` object onto an instance record.
 */
export function applyPrimvars(base, primvars = {}, vars = {}) {
  const out = { ...base };
  for (const [key, fieldSpec] of Object.entries(primvars)) {
    out[key] = evalField(fieldSpec, vars);
  }
  return out;
}
