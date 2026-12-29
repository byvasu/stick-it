import { clamp, createRng } from './math.js';

// Palette-driven approximation for Canvas. Precompute the diffuse and specular
// response once per actor instead of processing pixels or running a WebGL context.
function linear(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return null;
  return [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
}

export function actorFinish(actor, palette) {
  const albedo = linear(actor.color || palette.actorPrimary);
  if (!albedo || actor.flat) return null;
  const sky = linear(palette.skyMid) || [0.45, 0.5, 0.6];
  const key = linear(palette.horizonGlow) || [1, 1, 1];
  const rough = clamp(actor.roughness ?? 0.66, 0.05, 1);
  const metal = clamp(actor.metalness ?? 0, 0, 1);
  const shade = (light, highlight) => {
    const rgb = albedo.map((base, i) => {
      const diffuse = base * light * (0.94 + sky[i] * 0.12);
      const specular = (0.04 * (1 - metal) + base * metal) * (1 - rough) ** 2;
      const value = diffuse + highlight * specular * (0.6 + key[i] * 1.4);
      return Math.round(255 * Math.min(1, value) ** (1 / 2.2));
    });
    return 'rgb(' + rgb.join(',') + ')';
  };
  return { glint: shade(1.08, 1), mid: shade(1, 0.1), edge: shade(0.62, 0), rough };
}

export function limbPaint(ctx, finish, a, b, width) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const scale = width * 0.5 / (Math.hypot(dx, dy) || 1);
  const x = -dy * scale, y = dx * scale;
  const gradient = ctx.createLinearGradient(a.x - x, a.y - y, a.x + x, a.y + y);
  gradient.addColorStop(0, finish.edge);
  gradient.addColorStop(0.5 + 0.23 * (dy - dx) / (Math.hypot(dx, dy) || 1), finish.glint);
  gradient.addColorStop(1, finish.edge);
  return gradient;
}

export function headPaint(ctx, finish, head, radius) {
  const gradient = ctx.createRadialGradient(head.x - radius * 0.32, head.y - radius * 0.42,
    0, head.x, head.y, radius);
  gradient.addColorStop(0, finish.glint);
  gradient.addColorStop(0.18 + finish.rough * 0.45, finish.mid);
  gradient.addColorStop(1, finish.edge);
  return gradient;
}

export function makeMotes(seed) {
  const rng = createRng(seed);
  return Array.from({ length: 32 }, () => ({
    x: rng(), y: rng(), speed: 0.4 + rng(), phase: rng() * 6.28,
  }));
}

export function drawAtmosphere(ctx, baked, frame) {
  const { look, palette, motes, meta: { width, height, groundY } } = baked;
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  if (look.fog) {
    const fog = ctx.createLinearGradient(0, groundY - height * 0.56, 0, groundY + height * 0.06);
    fog.addColorStop(0, 'transparent');
    fog.addColorStop(0.84, palette.horizonGlow);
    fog.addColorStop(1, 'transparent');
    ctx.globalAlpha = 0.075;
    ctx.fillStyle = fog;
    ctx.fillRect(-width, -height, width * 3, height * 3);
  }
  ctx.fillStyle = palette.actorRim || palette.horizonGlow;
  for (const m of motes) {
    const phase = frame.t * m.speed + m.phase;
    const x = m.x + frame.t * 0.008 * m.speed - frame.cam.camX * 0.16 / width;
    ctx.globalAlpha = 0.15 + Math.cos(phase) * 0.08;
    ctx.beginPath();
    ctx.arc((x - Math.floor(x)) * width, m.y * groundY + Math.sin(phase) * height * 0.012,
      height * 0.0015 * m.speed, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function gradeFrame(ctx, grade) {
  ctx.save();
  ctx.filter = 'saturate(' + grade.saturation + ') contrast(' + grade.contrast + ')';
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(ctx.canvas, 0, 0);
  ctx.restore();
}
