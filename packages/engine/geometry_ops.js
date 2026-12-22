// General-purpose 2D vector geometry & CSG helpers (Paper.js / Blender-inspired).
// Zero external dependencies — deterministic polygon smoothing, offset, centroid,
// bounding box, convex hull, and Canvas even-odd boolean cutout support.

export function polygonCentroid(pts) {
  if (!pts || !pts.length) return [0, 0];
  let cx = 0, cy = 0;
  for (const [x, y] of pts) { cx += x; cy += y; }
  return [cx / pts.length, cy / pts.length];
}

export function polygonBounds(pts) {
  if (!pts || !pts.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/**
 * Chaikin's corner-cutting curve smoothing (1–4 iterations turns sharp polylines/polygons into silky silhouettes).
 */
export function chaikinSmooth(pts, iterations = 2, closed = false) {
  let cur = pts.map(([x, y]) => [x, y]);
  for (let it = 0; it < iterations; it++) {
    if (cur.length < 3) break;
    const next = [];
    const limit = closed ? cur.length : cur.length - 1;
    if (!closed) next.push(cur[0]);
    for (let i = 0; i < limit; i++) {
      const a = cur[i];
      const b = cur[(i + 1) % cur.length];
      next.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]]);
      next.push([0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
    }
    if (!closed) next.push(cur[cur.length - 1]);
    cur = next;
  }
  return cur;
}

/**
 * Radial polygon offset (inset < 0, outset > 0) around centroid.
 */
export function offsetPolygon(pts, deltaPx = 8) {
  const [cx, cy] = polygonCentroid(pts);
  return pts.map(([x, y]) => {
    const dx = x - cx;
    const dy = y - cy;
    const d = Math.hypot(dx, dy) || 1;
    const scale = Math.max(0.05, (d + deltaPx) / d);
    return [cx + dx * scale, cy + dy * scale];
  });
}

/**
 * Monotone-chain 2D Convex Hull (great for silhouette bounds, collision hulls, debris shells).
 */
export function convexHull(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length <= 2) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/**
 * Ray-casting point-in-polygon check (for grounding, click hit-tests, occlusion checks).
 */
export function pointInPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    const hit = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi);
    if (hit) inside = !inside;
  }
  return inside;
}
