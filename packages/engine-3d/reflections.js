import * as THREE from './vendor/three.module.js';
import { reflectiveSurface } from '../engine/visuals.js';

// Share a single half-resolution mirror across coplanar receivers. Other levels
// retain the existing environment reflections, never a projection at the wrong height.
export class PlanarReflections {
  constructor(width, height) {
    const scale = Math.min(0.5, 640 / Math.max(width, height));
    this.width = Math.max(1, Math.round(width * scale));
    this.height = Math.max(1, Math.round(height * scale));
    this.receivers = [];
    this.mirror = new THREE.PerspectiveCamera();
    this.project = new THREE.Matrix4();
    this.frustum = new THREE.Frustum();
    this.viewProjection = new THREE.Matrix4();
  }

  add(node, obj, look) {
    if (!reflectiveSurface(node, look)) return;
    const mesh = obj.isMesh ? obj : obj.children[0];
    const road = node.type === 'road_strip';
    const normal = new THREE.Vector3(0, road ? 1 : 0, road ? 0 : 1).transformDirection(mesh.matrixWorld);
    if (normal.y < 0.99999) return;
    const bounds = new THREE.Box3().setFromObject(mesh);
    const strength = { value: 0 };
    const water = node.type === 'water_body';
    this.receivers.push({ mesh, bounds, strength, weight: water ? 0.48 : 0.23 });
    this.target ??= new THREE.WebGLRenderTarget(this.width, this.height, { type: THREE.HalfFloatType });
    // Isolate from the shared material cache. Preserve the original PBR and normal maps.
    const material = mesh.material = mesh.material.clone();
    material.customProgramCacheKey = () => 'stick-it-planar';
    material.onBeforeCompile = shader => {
      shader.uniforms.mirrorProjection = { value: this.project };
      shader.uniforms.mirrorMap = { value: this.target.texture };
      shader.uniforms.mirrorWeight = strength;
      shader.vertexShader = 'uniform mat4 mirrorProjection; varying vec4 mirrorCoord;\n' +
        shader.vertexShader.replace('#include <project_vertex>', `
          #include <project_vertex>
          mirrorCoord = mirrorProjection * modelMatrix * vec4(transformed, 1.0);
        `);
      shader.fragmentShader = 'uniform sampler2D mirrorMap; uniform float mirrorWeight; varying vec4 mirrorCoord;\n' +
        shader.fragmentShader.replace('#include <opaque_fragment>', `
          if (mirrorWeight > 0.0 && mirrorCoord.w > 0.0) {
            vec2 uvMirror = mirrorCoord.xy / mirrorCoord.w * 0.5 + 0.5;
            #ifdef USE_NORMALMAP
              uvMirror += (normal.xy - nonPerturbedNormal.xy) * 0.012;
            #endif
            vec2 border = min(uvMirror, 1.0 - uvMirror);
            float fade = smoothstep(0.0, 0.025, min(border.x, border.y));
            float grazing = 1.0 - abs(dot(normal, normalize(vViewPosition)));
            outgoingLight = mix(outgoingLight, texture2D(mirrorMap, uvMirror).rgb,
              fade * mirrorWeight * (0.55 + 0.45 * grazing));
          }
          #include <opaque_fragment>
        `);
    };
  }

  render(renderer, scene, camera) {
    if (!this.target) return;
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let nearest = Infinity, y;
    for (const r of this.receivers) {
      r.strength.value = 0;
      if (!r.mesh.visible || camera.position.y <= r.bounds.max.y || !this.frustum.intersectsBox(r.bounds)) continue;
      const distance = r.bounds.distanceToPoint(camera.position);
      if (distance < nearest) { nearest = distance; y = r.bounds.max.y; }
    }
    if (y == null) return;
    const mirror = this.mirror;
    mirror.copy(camera, false);
    mirror.position.y = 2 * y - camera.position.y;
    const direction = camera.getWorldDirection(new THREE.Vector3());
    direction.y *= -1;
    mirror.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    mirror.up.y *= -1;
    mirror.lookAt(direction.add(mirror.position));
    mirror.updateMatrixWorld();

    // Oblique near plane clips submerged geometry without changing scene shaders.
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y).applyMatrix4(mirror.matrixWorldInverse);
    const clip = new THREE.Vector4(...plane.normal, plane.constant);
    const corner = new THREE.Vector4(Math.sign(clip.x), Math.sign(clip.y), 1, 1).applyMatrix4(mirror.projectionMatrixInverse);
    const denominator = clip.dot(corner);
    if (denominator < 1e-5) return;
    clip.multiplyScalar(2 / denominator);
    const p = mirror.projectionMatrix.elements;
    p[2] = clip.x; p[6] = clip.y; p[10] = clip.z + 1; p[14] = clip.w;
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
    this.project.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);

    const previous = renderer.getRenderTarget();
    const visible = this.receivers.filter(r => r.mesh.visible);
    for (const r of visible) {
      r.mesh.visible = false; // no render-target feedback
      r.strength.value = Math.abs(r.bounds.max.y - y) < 0.001 ? r.weight : 0;
    }
    try {
      renderer.setRenderTarget(this.target);
      renderer.render(scene, mirror);
    } finally {
      renderer.setRenderTarget(previous);
      for (const r of visible) r.mesh.visible = true;
    }
    // The light-space maps also cover the main camera, unless a hidden
    // receiver was itself a shadow caster. Never reuse a previous frame.
    return !visible.some(r => r.mesh.castShadow);
  }
}
