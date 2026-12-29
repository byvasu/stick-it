// Both players resolve art direction once. Never consume the motion/physics RNG.
export function resolveVisuals(scene, is3D = false) {
  const spec = (is3D ? scene.stage : scene.world) || {};
  const v = scene.visuals || {};
  const enabled = v.enabled !== false;
  const graphic = is3D ? spec.style === 'toon' :
    spec.preset === 'paper_sketchbook' || ['rough_boil', 'ink_brush', 'clean_flat', 'crisp_silhouette', 'bold_vector'].includes(spec.lineStyle);
  const use = key => enabled && (v[key] ?? !graphic);
  const weather = [spec.weather || []].flat();
  const rain = weather.some(w => /rain|drizzle|storm/i.test(w?.type || w));
  const snow = weather.some(w => /snow/i.test(w?.type || w));
  const wet = spec.wet ?? (spec.preset === 'neon_rain_city' || rain);
  const grade = use('grade') ? {
    contrast: v.grade?.contrast ?? 1.035,
    saturation: v.grade?.saturation ?? 1.055,
  } : null;
  return {
    softShadows: enabled && v.softShadows !== false,
    shading: use('shading'),
    fog: use('fog') && spec.fog !== false && spec.fog?.density !== 0,
    precipitation: rain ? 'rain' : snow ? 'snow' : null,
    particles: use('particles') && (is3D || !weather.length) &&
      !spec.nodes?.some(n => n.type === 'ambient_motes'),
    reflections: use('reflections') && (is3D || (spec.reflective ?? wet)),
    wet, grade,
  };
}

export function reflectiveSurface(node, look) {
  if (!look.reflections || node.reflective === false || node.flat || node.hingeAnim ||
      node.horizontal === false || !['water_body','terrain_ground','plane','road_strip'].includes(node.type)) return false;
  const kind = node.surface?.kind || node.surface || node.kind;
  if (node.reflective || node.type === 'water_body' || kind === 'water_ripples') return true;
  if (node.roughness != null) return node.roughness <= 0.25;
  return kind === 'makrana_marble' || (node.wet ?? (look.wet && !['grass','sand','desert_earth'].includes(kind)));
}
