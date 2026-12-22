// Universal 2D scene-graph node, modifier, SVG path, gradient, and instancer renderer.
// Matches dump/primitives/geometry.json & dump/primitives/materials-and-light.json.
// Zero scenario-specific code — builds ANY object, prop, architecture, UI, or crowd on demand.

import { createRng, lerp } from './math.js';
import { chaikinSmooth, offsetPolygon } from './geometry_ops.js';
import { applyPrimvars } from './fields.js';

export function resolveFill(ctx, fill, w = 100, h = 100) {
  if (!fill) return null;
  if (typeof fill === 'string') return fill;
  if (fill.kind === 'linear') {
    const g = ctx.createLinearGradient(
      (fill.x0 ?? 0) * w - w * 0.5,
      (fill.y0 ?? 0) * h - h * 0.5,
      (fill.x1 ?? 0) * w - w * 0.5,
      (fill.y1 ?? 1) * h - h * 0.5
    );
    for (const [stop, col] of fill.stops || [[0, '#111'], [1, '#333']]) {
      g.addColorStop(stop, col);
    }
    return g;
  }
  if (fill.kind === 'radial') {
    const cx = ((fill.cx ?? 0.5) - 0.5) * w;
    const cy = ((fill.cy ?? 0.5) - 0.5) * h;
    const r = (fill.r ?? 0.5) * Math.max(w, h);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    for (const [stop, col] of fill.stops || [[0, '#fff'], [1, 'rgba(255,255,255,0)']]) {
      g.addColorStop(stop, col);
    }
    return g;
  }
  return null;
}

function applyPaint(ctx, node, boundsW = 100, boundsH = 100, closePathFirst = true) {
  if (node.glowColor) {
    ctx.shadowColor = node.glowColor;
    ctx.shadowBlur = node.glowBlur ?? 18;
  }
  if (node.fill) {
    const f = resolveFill(ctx, node.fill, boundsW, boundsH);
    if (f) {
      ctx.fillStyle = f;
      ctx.fill();
    }
  }
  if (node.stroke) {
    ctx.strokeStyle = node.stroke;
    ctx.lineWidth = node.strokeWidth ?? 2;
    ctx.lineCap = node.strokeCap || 'round';
    ctx.lineJoin = node.strokeJoin || 'round';
    if (node.strokeDash) ctx.setLineDash(node.strokeDash);
    ctx.stroke();
    if (node.strokeDash) ctx.setLineDash([]);
  }
  if (node.glowColor) {
    ctx.shadowBlur = 0;
  }
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function drawShape(ctx, node, assets, t, frameIdx) {
  const boil = node.lineBoil || 0;
  const rng = boil > 0 ? createRng(Math.floor(frameIdx / 3) * 37 + (node._seed || 7)) : null;
  const j = () => (rng ? (rng() - 0.5) * boil : 0);

  switch (node.type) {
    case 'rect': {
      const w = node.w ?? 100;
      const h = node.h ?? 100;
      const x = node.centered === false ? 0 : -w / 2;
      const y = node.centered === false ? 0 : -h / 2;
      if (node.fill && typeof node.fill === 'object') {
        ctx.save();
        if (node.glowColor) { ctx.shadowColor = node.glowColor; ctx.shadowBlur = node.glowBlur ?? 18; }
        ctx.fillStyle = resolveFill(ctx, node.fill, w, h);
        ctx.fillRect(x, y, w, h);
        ctx.restore();
        if (node.stroke) {
          ctx.beginPath();
          ctx.rect(x + j(), y + j(), w, h);
          applyPaint(ctx, { ...node, fill: null }, w, h);
        }
      } else {
        ctx.beginPath();
        ctx.rect(x + j(), y + j(), w, h);
        applyPaint(ctx, node, w, h);
      }
      break;
    }
    case 'rounded_rect': {
      const w = node.w ?? 100;
      const h = node.h ?? 60;
      const r = node.r ?? 12;
      const x = node.centered === false ? 0 : -w / 2;
      const y = node.centered === false ? 0 : -h / 2;
      drawRoundedRectPath(ctx, x + j(), y + j(), w, h, r);
      applyPaint(ctx, node, w, h);
      break;
    }
    case 'circle': {
      const r = node.r ?? 40;
      ctx.beginPath();
      ctx.arc(j(), j(), r, 0, Math.PI * 2);
      applyPaint(ctx, node, r * 2, r * 2);
      break;
    }
    case 'ellipse': {
      const rx = node.rx ?? 60;
      const ry = node.ry ?? 30;
      ctx.beginPath();
      ctx.ellipse(j(), j(), rx, ry, 0, 0, Math.PI * 2);
      applyPaint(ctx, node, rx * 2, ry * 2);
      break;
    }
    case 'arc': {
      const r = node.r ?? 60;
      const a0 = ((node.startDeg ?? 0) * Math.PI) / 180;
      const a1 = ((node.endDeg ?? 180) * Math.PI) / 180;
      ctx.beginPath();
      ctx.arc(0, 0, r, a0, a1, !!node.ccw);
      if (node.closed) ctx.closePath();
      applyPaint(ctx, node, r * 2, r * 2);
      break;
    }
    case 'ring': {
      const ro = node.rOuter ?? 60;
      const ri = node.rInner ?? 42;
      ctx.beginPath();
      ctx.arc(0, 0, ro, 0, Math.PI * 2);
      ctx.arc(0, 0, ri, 0, Math.PI * 2, true);
      ctx.closePath();
      applyPaint(ctx, node, ro * 2, ro * 2);
      break;
    }
    case 'polygon': {
      const pts = node.points || [];
      if (pts.length < 2) break;
      ctx.beginPath();
      ctx.moveTo(pts[0][0] + j(), pts[0][1] + j());
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] + j(), pts[i][1] + j());
      if (node.closed !== false) ctx.closePath();
      applyPaint(ctx, node, 120, 120);
      break;
    }
    case 'regular_polygon': {
      const sides = node.sides ?? 6;
      const r = node.r ?? 45;
      ctx.beginPath();
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        const px = Math.cos(a) * r + j();
        const py = Math.sin(a) * r + j();
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      applyPaint(ctx, node, r * 2, r * 2);
      break;
    }
    case 'star': {
      const spikes = node.spikes ?? 8;
      const ro = node.rOuter ?? 60;
      const ri = node.rInner ?? 22;
      ctx.beginPath();
      for (let i = 0; i < spikes * 2; i++) {
        const a = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
        const r = i % 2 === 0 ? ro : ri;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      applyPaint(ctx, node, ro * 2, ro * 2);
      break;
    }
    case 'line': {
      ctx.beginPath();
      ctx.moveTo((node.x1 ?? 0) + j(), (node.y1 ?? 0) + j());
      ctx.lineTo((node.x2 ?? 100) + j(), (node.y2 ?? 0) + j());
      applyPaint(ctx, node);
      break;
    }
    case 'polyline': {
      const pts = node.points || [];
      if (pts.length < 2) break;
      ctx.beginPath();
      ctx.moveTo(pts[0][0] + j(), pts[0][1] + j());
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] + j(), pts[i][1] + j());
      applyPaint(ctx, node);
      break;
    }
    case 'bezier_path':
    case 'svg_path': {
      if (!node.d || typeof Path2D === 'undefined') break;
      const p2d = new Path2D(node.d);
      if (node.glowColor) { ctx.shadowColor = node.glowColor; ctx.shadowBlur = node.glowBlur ?? 16; }
      if (node.fill) { ctx.fillStyle = resolveFill(ctx, node.fill, 200, 200); ctx.fill(p2d); }
      if (node.stroke) {
        ctx.strokeStyle = node.stroke;
        ctx.lineWidth = node.strokeWidth ?? 2;
        ctx.lineCap = node.strokeCap || 'round';
        ctx.lineJoin = 'round';
        ctx.stroke(p2d);
      }
      if (node.glowColor) ctx.shadowBlur = 0;
      break;
    }
    case 'capsule': {
      const len = node.len ?? 90;
      const r = node.r ?? 12;
      const a = ((node.angleDeg ?? 0) * Math.PI) / 180;
      const dx = Math.cos(a) * len;
      const dy = Math.sin(a) * len;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(dx, dy);
      ctx.strokeStyle = node.fill || node.stroke || '#ffffff';
      ctx.lineWidth = r * 2;
      ctx.lineCap = 'round';
      if (node.glowColor) { ctx.shadowColor = node.glowColor; ctx.shadowBlur = node.glowBlur ?? 14; }
      ctx.stroke();
      ctx.shadowBlur = 0;
      break;
    }
    case 'tapered_stroke': {
      const x1 = node.x1 ?? 0, y1 = node.y1 ?? 0;
      const x2 = node.x2 ?? 100, y2 = node.y2 ?? 0;
      const w1 = (node.w1 ?? 14) * 0.5;
      const w2 = (node.w2 ?? 4) * 0.5;
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const nx = -Math.sin(ang);
      const ny = Math.cos(ang);
      ctx.beginPath();
      ctx.moveTo(x1 + nx * w1, y1 + ny * w1);
      ctx.lineTo(x2 + nx * w2, y2 + ny * w2);
      ctx.lineTo(x2 - nx * w2, y2 - ny * w2);
      ctx.lineTo(x1 - nx * w1, y1 - ny * w1);
      ctx.closePath();
      applyPaint(ctx, node);
      break;
    }
    case 'text': {
      const size = node.fontSize ?? 28;
      const weight = node.fontWeight ?? 800;
      ctx.font = `${weight} ${size}px ${node.fontFamily || '"Segoe UI", system-ui, sans-serif'}`;
      ctx.textAlign = node.align || 'center';
      ctx.textBaseline = node.baseline || 'middle';
      if (node.glowColor) { ctx.shadowColor = node.glowColor; ctx.shadowBlur = node.glowBlur ?? 18; }
      if (node.fill) { ctx.fillStyle = resolveFill(ctx, node.fill, 200, size); ctx.fillText(node.text || '', 0, 0); }
      if (node.stroke) { ctx.strokeStyle = node.stroke; ctx.lineWidth = node.strokeWidth ?? 2; ctx.strokeText(node.text || '', 0, 0); }
      ctx.shadowBlur = 0;
      break;
    }
    case 'light_cone': {
      const topW = node.topW ?? 24;
      const botW = node.botW ?? 260;
      const h = node.h ?? 520;
      const col = node.color || 'rgba(255,255,255,0.22)';
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, col);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-topW / 2, 0);
      ctx.lineTo(topW / 2, 0);
      ctx.lineTo(botW / 2, h);
      ctx.lineTo(-botW / 2, h);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'radial_glow': {
      const r = node.r ?? 120;
      const col = node.color || 'rgba(255,255,255,0.45)';
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, col);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'asset_ref': {
      const target = assets?.[node.ref];
      if (target) drawNode(ctx, target, assets, t, frameIdx);
      break;
    }
    case 'cutout': {
      // Paper.js-style boolean subtraction via Canvas even-odd compound path!
      ctx.beginPath();
      const outer = node.outer || { type: 'rect', w: 200, h: 200 };
      const addSub = (s) => {
        const sx = s.x ?? 0, sy = s.y ?? 0;
        if (s.type === 'rect') {
          const rw = s.w ?? 100, rh = s.h ?? 100;
          ctx.rect(sx - rw / 2, sy - rh / 2, rw, rh);
        } else if (s.type === 'circle') {
          ctx.moveTo(sx + (s.r ?? 30), sy);
          ctx.arc(sx, sy, s.r ?? 30, 0, Math.PI * 2);
        } else if (s.type === 'polygon' && Array.isArray(s.points) && s.points.length >= 2) {
          ctx.moveTo(sx + s.points[0][0], sy + s.points[0][1]);
          for (let i = 1; i < s.points.length; i++) ctx.lineTo(sx + s.points[i][0], sy + s.points[i][1]);
          ctx.closePath();
        }
      };
      addSub(outer);
      for (const hole of node.holes || []) addSub(hole);
      if (node.glowColor) { ctx.shadowColor = node.glowColor; ctx.shadowBlur = node.glowBlur ?? 16; }
      if (node.fill) { ctx.fillStyle = resolveFill(ctx, node.fill, outer.w ?? 200, outer.h ?? 200); ctx.fill('evenodd'); }
      if (node.stroke) { ctx.strokeStyle = node.stroke; ctx.lineWidth = node.strokeWidth ?? 2; ctx.stroke(); }
      ctx.shadowBlur = 0;
      break;
    }
    case 'smooth_poly': {
      const raw = node.points || [];
      if (raw.length < 3) break;
      const pts = chaikinSmooth(raw, node.iterations ?? 2, node.closed !== false);
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      if (node.closed !== false) ctx.closePath();
      applyPaint(ctx, node, 200, 200);
      break;
    }
    case 'xform':
    case 'group': {
      const children = [...(node.children || [])].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
      for (const ch of children) drawNode(ctx, ch, assets, t, frameIdx);
      break;
    }
    default:
      break;
  }
}

function drawSingleWithModifiers(ctx, node, assets, t, frameIdx) {
  const mods = node.modifiers || [];
  if (!mods.length) {
    drawShape(ctx, node, assets, t, frameIdx);
    return;
  }

  // Handle modifiers declaratively (mirror, linear_array, radial_array)
  const mod = mods[0];
  const restNode = { ...node, modifiers: mods.slice(1) };

  if (mod.id === 'mirror') {
    drawSingleWithModifiers(ctx, restNode, assets, t, frameIdx);
    ctx.save();
    if (mod.axis === 'y') ctx.scale(1, -1);
    else ctx.scale(-1, 1);
    drawSingleWithModifiers(ctx, restNode, assets, t, frameIdx);
    ctx.restore();
  } else if (mod.id === 'linear_array') {
    const count = Math.max(1, mod.count ?? 3);
    const dx = mod.dx ?? 40;
    const dy = mod.dy ?? 0;
    const dRot = mod.dRotDeg ?? 0;
    const dScale = mod.dScale ?? 1;
    for (let i = 0; i < count; i++) {
      ctx.save();
      ctx.translate(i * dx, i * dy);
      if (dRot) ctx.rotate((i * dRot * Math.PI) / 180);
      if (dScale !== 1) { const s = Math.pow(dScale, i); ctx.scale(s, s); }
      drawSingleWithModifiers(ctx, restNode, assets, t, frameIdx);
      ctx.restore();
    }
  } else if (mod.id === 'radial_array') {
    const count = Math.max(1, mod.count ?? 6);
    const r = mod.r ?? 0;
    const a0 = mod.startDeg ?? 0;
    const a1 = mod.endDeg ?? 360;
    for (let i = 0; i < count; i++) {
      const a = ((a0 + ((a1 - a0) * i) / count) * Math.PI) / 180;
      ctx.save();
      ctx.rotate(a);
      if (r) ctx.translate(r, 0);
      drawSingleWithModifiers(ctx, restNode, assets, t, frameIdx);
      ctx.restore();
    }
  } else if (mod.id === 'smooth' && Array.isArray(restNode.points)) {
    drawSingleWithModifiers(ctx, { ...restNode, points: chaikinSmooth(restNode.points, mod.iterations ?? 2, restNode.closed !== false) }, assets, t, frameIdx);
  } else if (mod.id === 'offset' && Array.isArray(restNode.points)) {
    drawSingleWithModifiers(ctx, { ...restNode, points: offsetPolygon(restNode.points, mod.deltaPx ?? 8) }, assets, t, frameIdx);
  } else if (mod.id === 'noise_jitter') {
    drawSingleWithModifiers(ctx, { ...restNode, lineBoil: mod.ampPx ?? 2.5 }, assets, t, frameIdx);
  } else {
    drawSingleWithModifiers(ctx, restNode, assets, t, frameIdx);
  }
}

export function drawNode(ctx, node, assets = {}, t = 0, frameIdx = 0) {
  if (!node || node.visible === false) return;
  if (node.startSec != null && t < node.startSec) return;
  if (node.endSec != null && t > node.endSec) return;

  // Optional simple keyframed float/pulse animation on any scene-graph node!
  let ox = node.x ?? 0;
  let oy = node.y ?? 0;
  let rot = node.rotDeg ?? 0;
  let sx = node.scaleX ?? 1;
  let sy = node.scaleY ?? 1;
  let alpha = node.opacity ?? 1;

  if (node.anim) {
    if (node.anim.floatAmpY) oy += Math.sin(t * (node.anim.floatHz ?? 1.2) * Math.PI * 2 + (node.anim.phase ?? 0)) * node.anim.floatAmpY;
    if (node.anim.swayDeg) rot += Math.sin(t * (node.anim.swayHz ?? 0.9) * Math.PI * 2 + (node.anim.phase ?? 0)) * node.anim.swayDeg;
    if (node.anim.spinDegPerSec) rot += t * node.anim.spinDegPerSec;
    if (node.anim.pulseAmp) {
      const p = 1 + Math.sin(t * (node.anim.pulseHz ?? 2.0) * Math.PI * 2) * node.anim.pulseAmp;
      sx *= p; sy *= p;
    }
    if (node.anim.flickerHz) {
      const f = Math.sin(t * node.anim.flickerHz * Math.PI * 2 + (node.anim.phase ?? 0));
      alpha *= f > 0.3 ? 1.0 : 0.25;
    }
  }

  ctx.save();
  ctx.translate(ox, oy);
  if (rot) ctx.rotate((rot * Math.PI) / 180);
  if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);
  ctx.globalAlpha *= alpha;
  if (node.blendMode) ctx.globalCompositeOperation = node.blendMode;

  drawSingleWithModifiers(ctx, node, assets, t, frameIdx);
  ctx.restore();
}

/**
 * Expand a `point_instancer` descriptor into deterministic placement transforms.
 * Works identically for prop/geometry groups AND actor crowd prototypes!
 */
export function expandInstancer(inst) {
  const count = Math.max(1, inst.count ?? 8);
  const rng = createRng(inst.seed ?? 42);
  const pattern = inst.pattern || 'row';
  const [x0, y0, x1, y1] = inst.bounds || [100, 520, 1180, 560];
  const [sMin, sMax] = inst.scaleRange || [0.9, 1.08];
  const palette = inst.colorPalette || [];
  const results = [];

  const rawResults = [];
  if (pattern === 'explicit_points' && Array.isArray(inst.points)) {
    for (let i = 0; i < inst.points.length; i++) {
      const [px, py] = inst.points[i];
      rawResults.push({
        x: px, y: py,
        scale: lerp(sMin, sMax, rng()),
        phaseOffset: rng() * (inst.phaseJitter ?? 1.0),
        color: palette.length ? palette[i % palette.length] : null,
      });
    }
  } else if (pattern === 'grid') {
    const cols = inst.cols ?? Math.ceil(Math.sqrt(count * 2));
    const rows = Math.ceil(count / cols);
    let idx = 0;
    for (let r = 0; r < rows && idx < count; r++) {
      for (let c = 0; c < cols && idx < count; c++, idx++) {
        const u = cols > 1 ? c / (cols - 1) : 0.5;
        const v = rows > 1 ? r / (rows - 1) : 0.5;
        rawResults.push({
          x: lerp(x0, x1, u) + (rng() - 0.5) * (inst.xJitter ?? 14),
          y: lerp(y0, y1, v) + (rng() - 0.5) * (inst.yJitter ?? 6),
          scale: lerp(0.86, 1.08, v) * lerp(sMin, sMax, rng()),
          phaseOffset: rng() * (inst.phaseJitter ?? 1.0),
          color: palette.length ? palette[Math.floor(rng() * palette.length)] : null,
        });
      }
    }
  } else {
    for (let i = 0; i < count; i++) {
      const u = count > 1 ? i / (count - 1) : 0.5;
      const x = pattern === 'scatter_rect' ? lerp(x0, x1, rng()) : lerp(x0, x1, u) + (rng() - 0.5) * (inst.xJitter ?? 10);
      const y = pattern === 'scatter_rect' ? lerp(y0, y1, rng()) : lerp(y0, y1, rng()) + (rng() - 0.5) * (inst.yJitter ?? 0);
      rawResults.push({
        x, y,
        scale: lerp(sMin, sMax, rng()),
        phaseOffset: rng() * (inst.phaseJitter ?? 1.0),
        color: palette.length ? palette[Math.floor(rng() * palette.length)] : null,
      });
    }
  }
  if (!inst.primvars) return rawResults;
  return rawResults.map((rec, i) =>
    applyPrimvars(rec, inst.primvars, { i, count: rawResults.length, u: rawResults.length > 1 ? i / (rawResults.length - 1) : 0, x: rec.x, y: rec.y, seed: inst.seed ?? 42 })
  );
}
