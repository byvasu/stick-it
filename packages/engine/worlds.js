// Multi-layer parallax 2D worlds + reusable props.
// Rich atmospheric silhouettes, wet reflections, lighting cones, and weather anchors.

import { createRng } from './math.js';

export const WORLD_PALETTES = {
  neon_rain_city: {
    skyTop: '#050814',
    skyMid: '#111633',
    skyBottom: '#2a123b',
    horizonGlow: '#ff2d8b',
    accent: '#38f2ff',
    accent2: '#ff2d8b',
    ground: '#090c14',
    groundEdge: '#2de2f7',
    actorPrimary: '#080b12',
    actorRim: '#38f2ff',
    scarfColor: '#ff2d6b',
  },
  dusk_rooftops: {
    skyTop: '#1d1c42',
    skyMid: '#6e3456',
    skyBottom: '#f48c55',
    horizonGlow: '#ffd584',
    accent: '#ff5a3c',
    accent2: '#ffd584',
    ground: '#181322',
    groundEdge: '#f7a568',
    actorPrimary: '#0e0a15',
    actorRim: '#ffd584',
    scarfColor: '#e83e2b',
  },
  bamboo_dojo: {
    skyTop: '#e3ebe4',
    skyMid: '#c6d6cd',
    skyBottom: '#8fae9f',
    horizonGlow: '#f6faf6',
    accent: '#c93b2b',
    accent2: '#2d3f39',
    ground: '#222d29',
    groundEdge: '#475c54',
    actorPrimary: '#111614',
    actorRim: '#e9f2ec',
    scarfColor: '#c93b2b',
  },
  paper_sketchbook: {
    skyTop: '#fbf7ef',
    skyMid: '#f6f0e3',
    skyBottom: '#ece2cd',
    horizonGlow: '#ffffff',
    accent: '#e04f33',
    accent2: '#2b4c7e',
    ground: '#dfd4bc',
    groundEdge: '#2c2924',
    actorPrimary: '#1c1b18',
    actorRim: null,
    scarfColor: '#e04f33',
  },
  cozy_desk_room: {
    skyTop: '#0f1423',
    skyMid: '#182038',
    skyBottom: '#232b45',
    horizonGlow: '#ffbe5c',
    accent: '#ffbe5c',
    accent2: '#6ec4ff',
    ground: '#131622',
    groundEdge: '#313954',
    actorPrimary: '#f2ede4',
    actorRim: '#ffcf7d',
    scarfColor: '#ff7052',
  },
  desert_canyon: {
    skyTop: '#361a2b',
    skyMid: '#963b3e',
    skyBottom: '#f2a154',
    horizonGlow: '#ffdb8a',
    accent: '#ffd166',
    accent2: '#ff5d47',
    ground: '#240f12',
    groundEdge: '#c96f44',
    actorPrimary: '#14080a',
    actorRim: '#ffd166',
    scarfColor: '#ff5d47',
  },
  snowy_ridge: {
    skyTop: '#162436',
    skyMid: '#375270',
    skyBottom: '#93adc4',
    horizonGlow: '#dcebf7',
    accent: '#d93829',
    accent2: '#7bdff2',
    ground: '#e2ebf3',
    groundEdge: '#b8cbe0',
    actorPrimary: '#111820',
    actorRim: '#dcebf7',
    scarfColor: '#d93829',
  },
  space_window: {
    skyTop: '#02040a',
    skyMid: '#071226',
    skyBottom: '#0d2240',
    horizonGlow: '#4cc9f0',
    accent: '#4cc9f0',
    accent2: '#f72585',
    ground: '#0f141e',
    groundEdge: '#4cc9f0',
    actorPrimary: '#edf2f7',
    actorRim: '#4cc9f0',
    scarfColor: '#f72585',
  },
  abstract_spotlight_void: {
    skyTop: '#0a0b10',
    skyMid: '#12151f',
    skyBottom: '#1a1d2a',
    horizonGlow: '#ff6b2b',
    accent: '#ff6b2b',
    accent2: '#f7f7f5',
    ground: '#0b0c12',
    groundEdge: '#32364a',
    actorPrimary: '#f7f7f5',
    actorRim: '#ff6b2b',
    scarfColor: '#ff6b2b',
  },
};

export function getPalette(sceneWorld) {
  const base = WORLD_PALETTES[sceneWorld.preset] || WORLD_PALETTES.neon_rain_city;
  return { ...base, ...(sceneWorld.paletteOverrides || {}) };
}

function drawSkyGradient(ctx, w, h, p) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, p.skyTop);
  g.addColorStop(0.55, p.skyMid || p.skyTop);
  g.addColorStop(1, p.skyBottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function drawSkylineLayer(ctx, w, groundY, camX, parallax, seed, minH, maxH, color, windowColor = null, neonSigns = false) {
  const rng = createRng(seed);
  const span = 2600;
  const scroll = ((-camX * parallax) % span + span) % span - span;
  const buildings = [];
  let cursor = 0;
  while (cursor < span) {
    const bw = 65 + rng() * 115;
    const bh = minH + rng() * (maxH - minH);
    const antenna = rng() > 0.65;
    const signColor = rng() > 0.5 ? '#ff2d8b' : '#38f2ff';
    const hasSign = neonSigns && rng() > 0.55;
    const winSeed = Math.floor(rng() * 10000);
    buildings.push({ x: cursor, w: bw, h: bh, antenna, hasSign, signColor, winSeed });
    cursor += bw + 12 + rng() * 26;
  }

  for (let rep = 0; rep < 3; rep++) {
    const baseOffset = scroll + rep * span;
    for (const b of buildings) {
      const bx = baseOffset + b.x;
      if (bx + b.w < -120 || bx > w + 120) continue;
      const by = groundY - b.h;
      ctx.fillStyle = color;
      ctx.fillRect(bx, by, b.w, b.h + 240);

      if (b.antenna) {
        ctx.fillRect(bx + b.w * 0.5 - 2, by - 48, 4, 48);
        if (windowColor) {
          ctx.fillStyle = '#ff3864';
          ctx.beginPath();
          ctx.arc(bx + b.w * 0.5, by - 50, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (windowColor) {
        const wr = createRng(b.winSeed);
        ctx.fillStyle = windowColor;
        for (let wy = by + 18; wy < groundY - 24; wy += 20) {
          for (let wx = bx + 12; wx < bx + b.w - 16; wx += 18) {
            if (wr() > 0.62) {
              ctx.globalAlpha = 0.25 + wr() * 0.55;
              ctx.fillRect(wx, wy, 7, 10);
            }
          }
        }
        ctx.globalAlpha = 1;
      }

      if (b.hasSign) {
        ctx.save();
        ctx.shadowColor = b.signColor;
        ctx.shadowBlur = 18;
        ctx.fillStyle = b.signColor;
        ctx.globalAlpha = 0.78;
        const sx = bx + b.w * 0.14;
        const sy = by + 34;
        ctx.fillRect(sx, sy, Math.min(b.w * 0.72, 46), 12);
        ctx.fillRect(sx + 6, sy + 18, Math.min(b.w * 0.55, 32), 6);
        ctx.restore();
      }
    }
  }
}

export function drawWorldBackground(ctx, w, h, groundY, camX, t, world, pal) {
  drawSkyGradient(ctx, w, h, pal);

  const preset = world.preset || 'neon_rain_city';

  if (preset === 'neon_rain_city') {
    // Horizon magenta-cyan glow
    const glow = ctx.createRadialGradient(w * 0.52, groundY - 40, 20, w * 0.52, groundY - 40, w * 0.58);
    glow.addColorStop(0, 'rgba(255, 45, 139, 0.34)');
    glow.addColorStop(0.55, 'rgba(56, 242, 255, 0.12)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // Moon subtle disk
    ctx.save();
    ctx.fillStyle = '#e8f9ff';
    ctx.shadowColor = '#38f2ff';
    ctx.shadowBlur = 45;
    ctx.beginPath();
    ctx.arc(w * 0.78 - camX * 0.02, h * 0.22, 52, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    drawSkylineLayer(ctx, w, groundY, camX, 0.14, 101, 140, 390, '#0e1326', '#67d8ff', false);
    drawSkylineLayer(ctx, w, groundY, camX, 0.34, 202, 110, 300, '#090d1c', '#ff99c8', true);
    drawSkylineLayer(ctx, w, groundY, camX, 0.62, 303, 50, 150, '#070a14', null, true);
  } else if (preset === 'dusk_rooftops') {
    const sunX = w * 0.55 - camX * 0.03;
    const sunY = groundY - 120;
    const sg = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 260);
    sg.addColorStop(0, '#fff2c2');
    sg.addColorStop(0.45, '#ffd07d');
    sg.addColorStop(1, 'rgba(244,140,85,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff1bf';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 92, 0, Math.PI * 2);
    ctx.fill();

    drawSkylineLayer(ctx, w, groundY, camX, 0.16, 404, 100, 290, '#3e223d', null, false);
    drawSkylineLayer(ctx, w, groundY, camX, 0.42, 505, 60, 190, '#23162b', null, false);
  } else if (preset === 'bamboo_dojo') {
    ctx.fillStyle = 'rgba(255,255,255,0.58)';
    ctx.beginPath();
    ctx.arc(w * 0.5, groundY - 220, 118, 0, Math.PI * 2);
    ctx.fill();

    // Swaying bamboo stalks
    const rng = createRng(707);
    for (let layer = 0; layer < 2; layer++) {
      const px = layer === 0 ? 0.18 : 0.45;
      ctx.fillStyle = layer === 0 ? 'rgba(92,120,108,0.35)' : 'rgba(42,58,52,0.6)';
      for (let i = 0; i < 24; i++) {
        const baseX = ((i * 110 + rng() * 60 - camX * px) % (w + 260) + (w + 260)) % (w + 260) - 130;
        const bw = layer === 0 ? 9 + rng() * 6 : 14 + rng() * 9;
        const sway = Math.sin(t * 1.1 + i * 0.7) * (layer === 0 ? 6 : 10);
        ctx.save();
        ctx.translate(baseX, groundY);
        ctx.rotate(sway * 0.008);
        ctx.fillRect(-bw / 2, -h * 1.1, bw, h * 1.1);
        ctx.restore();
      }
    }
  } else if (preset === 'paper_sketchbook') {
    ctx.strokeStyle = 'rgba(90,115,150,0.14)';
    ctx.lineWidth = 1;
    const step = 40;
    const offX = ((-camX * 0.25) % step + step) % step;
    for (let x = offX; x < w; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = 0; y < h; y += step) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
  } else if (preset === 'cozy_desk_room') {
    // Window showing starry night
    const wx = w * 0.14;
    const wy = h * 0.12;
    const ww = w * 0.34;
    const wh = h * 0.44;
    ctx.fillStyle = '#070b18';
    ctx.fillRect(wx, wy, ww, wh);
    const sr = createRng(888);
    ctx.fillStyle = '#f8f9fa';
    for (let i = 0; i < 40; i++) {
      const tw = 0.45 + 0.55 * Math.sin(t * 2 + i * 1.7);
      ctx.globalAlpha = tw * 0.85;
      ctx.beginPath();
      ctx.arc(wx + sr() * ww, wy + sr() * wh * 0.8, 1 + sr() * 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Crescent moon
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath(); ctx.arc(wx + ww * 0.72, wy + wh * 0.26, 26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#070b18';
    ctx.beginPath(); ctx.arc(wx + ww * 0.72 - 10, wy + wh * 0.26 - 6, 23, 0, Math.PI * 2); ctx.fill();
    // Window frame mullions
    ctx.strokeStyle = '#2c3552';
    ctx.lineWidth = 10;
    ctx.strokeRect(wx, wy, ww, wh);
    ctx.beginPath(); ctx.moveTo(wx + ww / 2, wy); ctx.lineTo(wx + ww / 2, wy + wh); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(wx, wy + wh / 2); ctx.lineTo(wx + ww, wy + wh / 2); ctx.stroke();

    // Warm desk lamp cone on the right
    const cone = ctx.createRadialGradient(w * 0.62, h * 0.38, 12, w * 0.60, groundY - 80, 420);
    cone.addColorStop(0, 'rgba(255, 198, 94, 0.36)');
    cone.addColorStop(0.6, 'rgba(255, 175, 72, 0.10)');
    cone.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = cone;
    ctx.fillRect(0, 0, w, h);
  } else if (preset === 'abstract_spotlight_void') {
    const cone = ctx.createLinearGradient(w * 0.35, 0, w * 0.55, groundY);
    cone.addColorStop(0, 'rgba(255,255,255,0.22)');
    cone.addColorStop(1, 'rgba(255,107,43,0.02)');
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(w * 0.38, 0);
    ctx.lineTo(w * 0.52, 0);
    ctx.lineTo(w * 0.80, groundY);
    ctx.lineTo(w * 0.16, groundY);
    ctx.closePath();
    ctx.fill();
  }
}

export function drawWorldGround(ctx, w, h, groundY, camX, world, pal, gaps = []) {
  // Draw solid ground segments, leaving clean rooftop gaps if specified!
  const drawSeg = (x0, x1) => {
    if (x1 <= x0) return;
    ctx.fillStyle = pal.ground;
    ctx.fillRect(x0, groundY, x1 - x0, h - groundY + 120);

    // Crisp rim edge line along rooftop / ground top
    ctx.save();
    ctx.strokeStyle = pal.groundEdge;
    ctx.lineWidth = 3.5;
    if (world.preset === 'neon_rain_city') {
      ctx.shadowColor = pal.groundEdge;
      ctx.shadowBlur = 12;
    }
    ctx.beginPath();
    ctx.moveTo(x0, groundY + 1.5);
    ctx.lineTo(x1, groundY + 1.5);
    ctx.stroke();
    ctx.restore();
  };

  if (!gaps || !gaps.length) {
    drawSeg(-400, w + 400);
  } else {
    let cursor = -400;
    const sorted = [...gaps].map(([a, b]) => [a - camX, b - camX]).sort((a, b) => a[0] - b[0]);
    for (const [ga, gb] of sorted) {
      drawSeg(cursor, ga);
      // Add vertical side wall depth on rooftop ledge
      ctx.fillStyle = '#04060b';
      ctx.fillRect(ga - 12, groundY, 12, h - groundY + 120);
      ctx.fillRect(gb, groundY, 12, h - groundY + 120);
      cursor = gb;
    }
    drawSeg(cursor, w + 400);
  }

  // Wet surface shimmer streaks for neon rain city
  if (world.preset === 'neon_rain_city') {
    ctx.save();
    for (let i = 0; i < 6; i++) {
      const rx = ((i * 290 - camX * 1.0) % (w + 300) + (w + 300)) % (w + 300) - 100;
      const g = ctx.createLinearGradient(rx, groundY, rx + 110, groundY);
      const col = i % 2 === 0 ? 'rgba(56,242,255,0.22)' : 'rgba(255,45,139,0.20)';
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.5, col);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(rx, groundY + 6 + (i % 3) * 14, 140, 5);
    }
    ctx.restore();
  }
}

export function drawWorldProps(ctx, camX, groundY, props = [], pal, t = 0) {
  for (const prop of props) {
    const px = prop.x - camX;
    const py = prop.y != null ? prop.y : groundY;
    const s = prop.scale || 1.0;

    ctx.save();
    ctx.translate(px, py);
    ctx.scale(s, s);

    if (prop.type === 'streetlamp') {
      ctx.strokeStyle = '#1b2236';
      ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -290); ctx.lineTo(44, -290); ctx.stroke();
      ctx.fillStyle = pal.accent;
      ctx.shadowColor = pal.accent;
      ctx.shadowBlur = 24;
      ctx.fillRect(32, -288, 22, 7);
      // Soft lamp light cone
      ctx.shadowBlur = 0;
      const lc = ctx.createLinearGradient(42, -280, 42, 0);
      lc.addColorStop(0, 'rgba(56,242,255,0.22)');
      lc.addColorStop(1, 'rgba(56,242,255,0)');
      ctx.fillStyle = lc;
      ctx.beginPath();
      ctx.moveTo(32, -280); ctx.lineTo(54, -280); ctx.lineTo(132, 0); ctx.lineTo(-46, 0);
      ctx.closePath(); ctx.fill();
    } else if (prop.type === 'neon_gate') {
      // Overhead beam the stickman slides under!
      ctx.fillStyle = '#13192c';
      ctx.fillRect(-14, -240, 14, 130);
      ctx.fillRect(140, -240, 14, 130);
      ctx.fillRect(-20, -245, 180, 26);
      ctx.strokeStyle = pal.accent2 || '#ff2d8b';
      ctx.shadowColor = pal.accent2 || '#ff2d8b';
      ctx.shadowBlur = 22;
      ctx.lineWidth = 5;
      ctx.strokeRect(-14, -214, 168, 12);
      ctx.shadowBlur = 0;
      // Glowing barrier stripe
      ctx.fillStyle = pal.accent2 || '#ff2d8b';
      ctx.fillRect(-8, -116, 156, 8);
    } else if (prop.type === 'desk_and_laptop') {
      // Desk
      ctx.fillStyle = '#2d354f';
      ctx.fillRect(-120, -98, 240, 14);
      ctx.fillStyle = '#1f253a';
      ctx.fillRect(-108, -84, 12, 84);
      ctx.fillRect(96, -84, 12, 84);
      // Laptop screen glowing softly
      ctx.fillStyle = '#121829';
      ctx.fillRect(18, -104, 64, 6);
      ctx.save();
      ctx.shadowColor = '#6ec4ff';
      ctx.shadowBlur = 24;
      ctx.strokeStyle = '#6ec4ff';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(64, -104); ctx.lineTo(84, -162); ctx.stroke();
      ctx.restore();
      // Mug with curling steam
      ctx.fillStyle = '#ff7052';
      ctx.fillRect(-72, -124, 20, 26);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-62, -128);
      ctx.bezierCurveTo(-68, -142, -52, -148 + Math.sin(t * 4) * 4, -60, -164);
      ctx.stroke();
    } else if (prop.type === 'office_chair') {
      ctx.fillStyle = '#252c44';
      ctx.fillRect(-38, -68, 54, 10);
      ctx.fillRect(-42, -152, 10, 92);
      ctx.fillRect(-14, -58, 8, 50);
      ctx.fillRect(-36, -8, 52, 6);
    } else if (prop.type === 'torii_gate') {
      ctx.fillStyle = pal.accent || '#c93b2b';
      ctx.fillRect(-100, -280, 22, 280);
      ctx.fillRect(78, -280, 22, 280);
      ctx.fillRect(-130, -292, 260, 22);
      ctx.fillRect(-114, -242, 228, 16);
    } else if (prop.type === 'portal_ring') {
      ctx.save();
      ctx.strokeStyle = pal.accent;
      ctx.shadowColor = pal.accent;
      ctx.shadowBlur = 28;
      ctx.lineWidth = 8;
      const pulse = 1 + Math.sin(t * 5) * 0.04;
      ctx.beginPath();
      ctx.ellipse(0, -135, 58 * pulse, 118 * pulse, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }
}
