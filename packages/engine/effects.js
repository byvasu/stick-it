// Deterministic VFX, weather, particle bursts, and smear arcs.

import { createRng, clamp } from './math.js';

export function spawnBurstParticles(list, rng, x, y, kind, color = '#ffffff') {
  if (kind === 'dust_puff_small') {
    for (let i = 0; i < 5; i++) {
      list.push({
        kind: 'dust',
        x: x + (rng() - 0.5) * 18,
        y: y - 4,
        vx: (rng() - 0.8) * 90,
        vy: -25 - rng() * 65,
        size: 6 + rng() * 8,
        life: 0,
        maxLife: 0.28 + rng() * 0.16,
        color: 'rgba(220,235,245,0.45)',
      });
    }
  } else if (kind === 'dust_burst' || kind === 'dust_ring') {
    const count = kind === 'dust_ring' ? 14 : 9;
    for (let i = 0; i < count; i++) {
      const dir = (i / count) * 2 - 1;
      list.push({
        kind: 'dust',
        x: x + dir * 10,
        y: y - 4,
        vx: dir * (110 + rng() * 130),
        vy: -30 - rng() * 80,
        size: 8 + rng() * 12,
        life: 0,
        maxLife: 0.36 + rng() * 0.24,
        color: 'rgba(215,240,255,0.5)',
      });
    }
    if (kind === 'dust_ring') {
      list.push({ kind: 'ring', x, y: y - 2, rx: 14, ry: 5, life: 0, maxLife: 0.38, color: '#38f2ff' });
    }
  } else if (kind === 'sparks_trail' || kind === 'impact_star') {
    const count = kind === 'impact_star' ? 22 : 12;
    for (let i = 0; i < count; i++) {
      const ang = kind === 'impact_star' ? rng() * Math.PI * 2 : -Math.PI * (0.65 + rng() * 0.32);
      const spd = kind === 'impact_star' ? 260 + rng() * 440 : 180 + rng() * 240;
      list.push({
        kind: 'spark',
        x,
        y: kind === 'impact_star' ? y - 135 : y - 6,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 60,
        size: 2.5 + rng() * 3.5,
        life: 0,
        maxLife: 0.26 + rng() * 0.26,
        color: i % 2 === 0 ? '#ffffff' : color,
      });
    }
    if (kind === 'impact_star') {
      list.push({ kind: 'star', x: x + 48, y: y - 140, radius: 130, life: 0, maxLife: 0.16, color: '#ffffff' });
      list.push({ kind: 'ring', x: x + 48, y: y - 140, rx: 22, ry: 22, life: 0, maxLife: 0.34, color });
    }
  } else if (kind === 'lightbulb_pop') {
    list.push({ kind: 'bulb', x, y: y - 242, life: 0, maxLife: 1.5, color: '#ffd84d' });
  }
}

export function stepParticles(list, dt) {
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    p.life += dt;
    if (p.life >= p.maxLife) {
      list.splice(i, 1);
      continue;
    }
    if (p.kind === 'dust') {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy += 90 * dt;
      p.size += 26 * dt;
    } else if (p.kind === 'spark') {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 760 * dt;
    } else if (p.kind === 'ring') {
      p.rx += 520 * dt;
      p.ry += p.ry > 10 ? 520 * dt : 90 * dt;
    }
  }
}

export function drawParticles(ctx, list, camX) {
  for (const p of list) {
    const u = clamp(p.life / p.maxLife, 0, 1);
    const alpha = 1 - u;
    const sx = p.x - camX;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (p.kind === 'dust') {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(sx, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'spark') {
      ctx.strokeStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 10;
      ctx.lineWidth = p.size;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx, p.y);
      ctx.lineTo(sx - p.vx * 0.032, p.y - p.vy * 0.032);
      ctx.stroke();
    } else if (p.kind === 'ring') {
      ctx.strokeStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 14;
      ctx.lineWidth = Math.max(1.5, 10 * alpha);
      ctx.beginPath();
      ctx.ellipse(sx, p.y, p.rx, p.ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (p.kind === 'star') {
      ctx.translate(sx, p.y);
      ctx.fillStyle = p.color;
      ctx.shadowColor = '#38f2ff';
      ctx.shadowBlur = 24;
      ctx.beginPath();
      const spikes = 12;
      for (let i = 0; i < spikes * 2; i++) {
        const ang = (i / (spikes * 2)) * Math.PI * 2;
        const r = i % 2 === 0 ? p.radius * (0.85 + 0.3 * alpha) : p.radius * 0.16;
        if (i === 0) ctx.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
        else ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
      }
      ctx.closePath();
      ctx.fill();
    } else if (p.kind === 'bulb') {
      const pop = u < 0.15 ? 0.4 + (u / 0.15) * 0.85 : u < 0.28 ? 1.25 - ((u - 0.15) / 0.13) * 0.25 : 1.0;
      const fadeOut = u > 0.78 ? (1 - u) / 0.22 : 1.0;
      ctx.globalAlpha = fadeOut;
      ctx.translate(sx, p.y);
      ctx.scale(pop, pop);
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 32;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5f687a';
      ctx.shadowBlur = 0;
      ctx.fillRect(-10, 18, 20, 12);
      // Rays
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 30, Math.sin(a) * 30);
        ctx.lineTo(Math.cos(a) * 44, Math.sin(a) * 44);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

export function drawWeather(ctx, w, h, groundY, t, weatherList = [], seed = 42) {
  if (!weatherList || !weatherList.length) return;
  for (const kind of weatherList) {
    if (kind === 'rain_streaks') {
      const rng = createRng(seed + 99);
      ctx.save();
      ctx.strokeStyle = 'rgba(180,235,255,0.34)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 150; i++) {
        const xBase = rng() * (w + 360) - 100;
        const speed = 980 + rng() * 520;
        const len = 26 + rng() * 34;
        const y = ((rng() * (h + 200) + t * speed) % (h + 200)) - 100;
        const x = xBase - (y * 0.22);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - len * 0.22, y + len);
        ctx.stroke();
      }
      // Subtle puddle splash arcs on ground
      ctx.strokeStyle = 'rgba(160,240,255,0.42)';
      for (let i = 0; i < 14; i++) {
        const phase = (t * 2.8 + rng() * 10) % 1;
        if (phase > 0.35) continue;
        const sx = rng() * w;
        const r = phase * 26;
        ctx.globalAlpha = (1 - phase / 0.35) * 0.5;
        ctx.beginPath();
        ctx.ellipse(sx, groundY + 4, r, r * 0.28, 0, Math.PI, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    } else if (kind === 'snow_drift') {
      const rng = createRng(seed + 133);
      ctx.save();
      ctx.fillStyle = 'rgba(240,248,255,0.75)';
      for (let i = 0; i < 80; i++) {
        const x = ((rng() * w + Math.sin(t * 1.2 + i) * 32) % w + w) % w;
        const y = ((rng() * h + t * (55 + rng() * 65)) % h);
        ctx.beginPath();
        ctx.arc(x, y, 1.5 + rng() * 3.0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (kind === 'falling_petals') {
      const rng = createRng(seed + 211);
      ctx.save();
      ctx.fillStyle = 'rgba(244,167,185,0.78)';
      for (let i = 0; i < 28; i++) {
        const x = ((rng() * (w + 200) - t * 48 + Math.sin(t * 2 + i) * 28) % (w + 200) + (w + 200)) % (w + 200) - 100;
        const y = ((rng() * h + t * (40 + rng() * 35)) % h);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(t * 2.2 + i);
        ctx.beginPath();
        ctx.ellipse(0, 0, 7, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
  }
}

export function drawSpeedLines(ctx, w, h, intensity = 0, t = 0) {
  if (intensity <= 0.02) return;
  const rng = createRng(Math.floor(t * 18) + 777);
  ctx.save();
  ctx.strokeStyle = `rgba(220,248,255,${0.32 * intensity})`;
  ctx.lineWidth = 2.2;
  for (let i = 0; i < 20; i++) {
    const y = rng() * h;
    const len = 140 + rng() * 280;
    const x = rng() * w;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawBladeSmearArc(ctx, handPt, heightPx, facing, startDeg, endDeg, color) {
  ctx.save();
  ctx.translate(handPt.x, handPt.y);
  ctx.scale(facing, 1);
  const rOuter = heightPx * 0.86;
  const rInner = heightPx * 0.50;
  const a0 = (startDeg * Math.PI) / 180;
  const a1 = (endDeg * Math.PI) / 180;

  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 24;
  ctx.globalAlpha = 0.86;
  ctx.beginPath();
  ctx.arc(0, 0, rOuter, a0, a1, false);
  ctx.arc(0, 0, rInner, a1, a0, true);
  ctx.closePath();
  ctx.fill();

  // Hot white leading edge
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, rOuter - 2, a0 + (a1 - a0) * 0.35, a1, false);
  ctx.stroke();
  ctx.restore();
}
