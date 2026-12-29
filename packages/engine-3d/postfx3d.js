// stick-it v4.0 — Real-Time WebGL Post-Processing Composer:
//   1. Linear Half-Float HDR Offscreen Scene Pass + Hardware DepthTexture
//   2. Screen-Space Ambient Occlusion (SSAO) with Golden-Angle Spiral Kernel & Depth-Discontinuity Guard
//   3. Bilateral Depth-Preserving SSAO Blur
//   4. Multi-Scale HDR Bright-Pass & Separable Gaussian Bloom (eliminates fake sphere halos!)
//   5. ACES Filmic Tone Mapping + Vignette + sRGB Transfer + Edge-Preserving FXAA + Blue-Noise Dither

import * as THREE from './vendor/three.module.js';

const FULLSCREEN_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Pass 1: Depth-Reconstructed Screen-Space Ambient Occlusion (SSAO)
const SSAO_FRAG = `
  precision highp float;
  uniform sampler2D tDepth;
  uniform mat4 uProj;
  uniform mat4 uInvProj;
  uniform vec2 uTexel;
  uniform float uRadius;
  uniform float uBias;
  uniform float uIntensity;
  uniform float uNear;
  uniform float uFar;
  varying vec2 vUv;

  vec3 getViewPos(vec2 uv) {
    float d = texture2D(tDepth, uv).x;
    vec4 clip = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    vec4 view = uInvProj * clip;
    return view.xyz / max(1e-6, view.w);
  }

  float ign(vec2 p) {
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
  }

  vec3 safeNorm(vec3 v) {
    float l = length(v);
    return l > 1e-6 ? (v / l) : vec3(0.0, 0.0, 1.0);
  }

  void main() {
    float rawD = texture2D(tDepth, vUv).x;
    if (rawD >= 0.9998) {
      gl_FragColor = vec4(1.0);
      return;
    }
    vec3 P = getViewPos(vUv);

    // Min-gradient normal reconstruction prevents dark halos on object silhouettes!
    vec3 Pr = getViewPos(vUv + vec2(uTexel.x, 0.0)) - P;
    vec3 Pl = P - getViewPos(vUv - vec2(uTexel.x, 0.0));
    vec3 Pt = getViewPos(vUv + vec2(0.0, uTexel.y)) - P;
    vec3 Pb = P - getViewPos(vUv - vec2(0.0, uTexel.y));
    vec3 dPdx = (abs(Pr.z) < abs(Pl.z)) ? Pr : Pl;
    vec3 dPdy = (abs(Pt.z) < abs(Pb.z)) ? Pt : Pb;
    vec3 N = safeNorm(cross(dPdx, dPdy));

    float rot = ign(gl_FragCoord.xy) * 6.2831853;
    float occ = 0.0;
    const int SAMPLES = 16;

    // Scale world radius gently with distance so both close-ups and street vistas get crisp contact AO
    float dist = max(0.5, -P.z);
    float rad = uRadius * clamp(dist * 0.14, 0.55, 2.6);

    for (int i = 0; i < SAMPLES; i++) {
      float fi = float(i) + 0.5;
      float rFrac = sqrt(fi / float(SAMPLES));
      float theta = fi * 2.3999632 + rot; // Golden-angle spiral
      vec3 offsetView = vec3(cos(theta) * rFrac, sin(theta) * rFrac, sqrt(max(0.0, 1.0 - rFrac * rFrac)));
      // Orient hemisphere roughly toward N
      if (dot(offsetView, N) < 0.0) offsetView = -offsetView;
      vec3 sampleP = P + safeNorm(offsetView + N * 0.55) * (rad * (0.2 + 0.8 * rFrac));

      vec4 clipS = uProj * vec4(sampleP, 1.0);
      vec2 sUv = (clipS.xy / max(1e-5, clipS.w)) * 0.5 + 0.5;
      if (sUv.x < 0.001 || sUv.x > 0.999 || sUv.y < 0.001 || sUv.y > 0.999) continue;

      float sdRaw = texture2D(tDepth, sUv).x;
      if (sdRaw >= 0.9998) continue;
      vec3 actualP = getViewPos(sUv);

      float dz = actualP.z - sampleP.z; // In Three.js view space, camera looks along -Z (closer has LARGER z)
      float rangeCheck = smoothstep(0.0, 1.0, (rad * 1.55) / max(1e-4, abs(P.z - actualP.z)));
      occ += (dz >= uBias ? 1.0 : 0.0) * rangeCheck;
    }

    float ao = 1.0 - (occ / float(SAMPLES)) * uIntensity;
    ao = clamp(pow(clamp(ao, 0.0, 1.0), 1.25), 0.15, 1.0);
    gl_FragColor = vec4(ao, ao, ao, 1.0);
  }
`;

// Pass 2: Edge-Preserving Bilateral Blur for SSAO
const BILATERAL_FRAG = `
  precision highp float;
  uniform sampler2D tAo;
  uniform sampler2D tDepth;
  uniform vec2 uTexel;
  varying vec2 vUv;

  void main() {
    float cDepth = texture2D(tDepth, vUv).x;
    if (cDepth >= 0.9998) {
      gl_FragColor = vec4(1.0);
      return;
    }
    float sum = 0.0;
    float wSum = 0.0;
    for (int y = -2; y <= 2; y++) {
      for (int x = -2; x <= 2; x++) {
        vec2 uv = vUv + vec2(float(x), float(y)) * uTexel;
        float d = texture2D(tDepth, uv).x;
        float a = texture2D(tAo, uv).r;
        float spatialW = exp(-float(x * x + y * y) / 4.5);
        float depthW = exp(-abs(d - cDepth) * 900.0);
        float w = spatialW * depthW;
        sum += a * w;
        wSum += w;
      }
    }
    float ao = sum / max(1e-5, wSum);
    gl_FragColor = vec4(ao, ao, ao, 1.0);
  }
`;

// Pass 3a: Soft-Knee HDR Bright-Pass Extraction
const BRIGHT_PASS_FRAG = `
  precision highp float;
  uniform sampler2D tColor;
  uniform float uThreshold;
  uniform float uKnee;
  varying vec2 vUv;

  void main() {
    vec3 c = texture2D(tColor, vUv).rgb;
    float br = max(c.r, max(c.g, c.b));
    float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    soft = (soft * soft) / max(1e-4, 4.0 * uKnee);
    float contrib = max(soft, br - uThreshold) / max(1e-4, br);
    gl_FragColor = vec4(min(c * contrib, vec3(14.0)), 1.0);
  }
`;

// Pass 3b: Separable 9-Tap Gaussian Blur
const GAUSS_BLUR_FRAG = `
  precision highp float;
  uniform sampler2D tTex;
  uniform vec2 uDir;
  varying vec2 vUv;

  void main() {
    vec3 sum = texture2D(tTex, vUv).rgb * 0.227027;
    sum += texture2D(tTex, vUv + uDir * 1.384615).rgb * 0.316216;
    sum += texture2D(tTex, vUv - uDir * 1.384615).rgb * 0.316216;
    sum += texture2D(tTex, vUv + uDir * 3.230769).rgb * 0.070270;
    sum += texture2D(tTex, vUv - uDir * 3.230769).rgb * 0.070270;
    gl_FragColor = vec4(sum, 1.0);
  }
`;

// Pass 4: Master Composite (HDR + SSAO + Dual-Scale Bloom + ACES Filmic RRT/ODT + Vignette + sRGB)
const COMPOSITE_ACES_FRAG = `
  precision highp float;
  uniform sampler2D tColor;
  uniform sampler2D tAo;
  uniform sampler2D tBloomTight;
  uniform sampler2D tBloomWide;
  uniform float uExposure;
  uniform float uBloomStrength;
  uniform float uAoMix;
  uniform float uVignette;
  uniform sampler2D tDepth;
  uniform mat4 uInvProj;
  uniform mat4 uCameraWorld;
  uniform vec3 uFogColor;
  uniform float uDensity;
  uniform float uGround;
  uniform vec2 uGrade;
  varying vec2 vUv;

  // Integrate exponential height fog along the camera ray to the first surface.
  // The horizontal limit avoids division by zero for level shots.
  vec3 scatter(vec3 radiance) {
    float depth = texture2D(tDepth, vUv).r;
    vec4 view = uInvProj * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec3 ray = mat3(uCameraWorld) * (view.xyz / view.w);
    float distanceToSurface = length(ray);
    float start = clamp((uCameraWorld[3].y - uGround) * 0.13, -0.5, 12.0);
    float endHeight = clamp((uCameraWorld[3].y + ray.y - uGround) * 0.13, -0.5, 12.0);
    float delta = endHeight - start;
    float meanDensity = abs(delta) < 0.001 ? exp(-start) : (exp(-start) - exp(-endHeight)) / delta;
    float opticalDepth = uDensity * meanDensity * distanceToSurface;
    return mix(radiance, uFogColor, 1.0 - exp(-min(opticalDepth, 0.6)));
  }

  vec3 RRTAndODTFit(vec3 v) {
    vec3 a = v * (v + 0.0245786) - 0.000090537;
    vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
    return a / b;
  }

  vec3 ACESFilmic(vec3 color) {
    const mat3 ACESInputMat = mat3(
      vec3(0.59719, 0.07600, 0.02840),
      vec3(0.35458, 0.90834, 0.13383),
      vec3(0.04823, 0.01566, 0.83777)
    );
    const mat3 ACESOutputMat = mat3(
      vec3( 1.60475, -0.10208, -0.00327),
      vec3(-0.53108,  1.10813, -0.07276),
      vec3(-0.07367, -0.00605,  1.07602)
    );
    color *= uExposure / 0.6;
    color = ACESInputMat * color;
    color = RRTAndODTFit(color);
    color = ACESOutputMat * color;
    return clamp(color, 0.0, 1.0);
  }

  vec3 linearToSrgb(vec3 c) {
    vec3 lo = c * 12.92;
    vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
    return mix(lo, hi, step(vec3(0.0031308), c));
  }

  void main() {
    vec3 hdr = texture2D(tColor, vUv).rgb;
    float ao = texture2D(tAo, vUv).r;
    float lum = dot(hdr, vec3(0.2126, 0.7152, 0.0722));
    // Protect bright emissive lights/flames from being dimmed by ambient occlusion
    float aoWeight = uAoMix * (1.0 - smoothstep(0.95, 2.2, lum));
    hdr *= mix(1.0, ao, aoWeight);

    vec3 bloom = texture2D(tBloomTight, vUv).rgb * 0.65 + texture2D(tBloomWide, vUv).rgb * 0.55;
    hdr += bloom * uBloomStrength;
    if (uDensity > 0.0) hdr = scatter(hdr);

    // Subtle cinema optical vignette
    vec2 centered = vUv - 0.5;
    float vig = clamp(1.0 - dot(centered, centered) * uVignette, 0.55, 1.0);
    hdr *= vig;

    vec3 mapped = ACESFilmic(hdr);
    vec3 srgb = linearToSrgb(mapped);
    float gray = dot(srgb, vec3(0.2126, 0.7152, 0.0722));
    srgb = clamp((mix(vec3(gray), srgb, uGrade.y) - 0.5) * uGrade.x + 0.5, 0.0, 1.0);
    float luma = dot(srgb, vec3(0.299, 0.587, 0.114));
    gl_FragColor = vec4(srgb, luma); // Store luma in alpha for fast Pass-5 FXAA!
  }
`;

// Pass 5: Fast Luma-Driven FXAA + Micro-Dither (crisp diagonal edges, outlines & chrome highlights!)
const FXAA_FRAG = `
  precision highp float;
  uniform sampler2D tLumaColor;
  uniform vec2 uTexel;
  varying vec2 vUv;

  float ign(vec2 p) {
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
  }

  void main() {
    vec4 rgbM = texture2D(tLumaColor, vUv);
    float lM  = rgbM.a;
    float lNW = texture2D(tLumaColor, vUv + vec2(-uTexel.x, -uTexel.y)).a;
    float lNE = texture2D(tLumaColor, vUv + vec2( uTexel.x, -uTexel.y)).a;
    float lSW = texture2D(tLumaColor, vUv + vec2(-uTexel.x,  uTexel.y)).a;
    float lSE = texture2D(tLumaColor, vUv + vec2( uTexel.x,  uTexel.y)).a;

    float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
    float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
    float range = lMax - lMin;

    vec3 outCol = rgbM.rgb;
    if (range >= max(0.0312, lMax * 0.125)) {
      vec2 dir;
      dir.x = -((lNW + lNE) - (lSW + lSE));
      dir.y =  ((lNW + lSW) - (lNE + lSE));
      float dirReduce = max((lNW + lNE + lSW + lSE) * (0.25 * 0.125), 1.0 / 128.0);
      float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
      dir = clamp(dir * rcpDirMin, vec2(-8.0), vec2(8.0)) * uTexel;

      vec3 rgbA = 0.5 * (
        texture2D(tLumaColor, vUv + dir * (1.0 / 3.0 - 0.5)).rgb +
        texture2D(tLumaColor, vUv + dir * (2.0 / 3.0 - 0.5)).rgb
      );
      vec3 rgbB = rgbA * 0.5 + 0.25 * (
        texture2D(tLumaColor, vUv + dir * -0.5).rgb +
        texture2D(tLumaColor, vUv + dir *  0.5).rgb
      );
      float lB = dot(rgbB, vec3(0.299, 0.587, 0.114));
      outCol = (lB < lMin || lB > lMax) ? rgbA : rgbB;
    }

    // 0.6-LSB dither eliminates sky gradient banding in H.264 8-bit MP4 encoding
    float dither = (ign(gl_FragCoord.xy) - 0.5) / 255.0;
    gl_FragColor = vec4(clamp(outCol + dither, 0.0, 1.0), 1.0);
  }
`;

export class StickItPostComposer {
  constructor(renderer, width, height, postSpec = {}) {
    this.renderer = renderer;
    this.w = width;
    this.h = height;
    this.cfg = {
      enabled: postSpec.enabled !== false,
      exposure: postSpec.exposure ?? 1.08,
      ssaoRadius: postSpec.ssaoRadius ?? 0.68,
      ssaoBias: postSpec.ssaoBias ?? 0.028,
      ssaoIntensity: postSpec.ssaoIntensity ?? 1.05,
      aoMix: postSpec.aoMix ?? 0.88,
      bloomThreshold: postSpec.bloomThreshold ?? 0.92,
      bloomKnee: postSpec.bloomKnee ?? 0.35,
      bloomStrength: postSpec.bloomStrength ?? 0.44,
      vignette: postSpec.vignette ?? 0.28,
      fogDensity: Math.max(0, postSpec.fogDensity ?? 0),
    };

    this.orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);
    this.quadScene = new THREE.Scene();
    this.quadMesh = new THREE.Mesh(this.quadGeo, null);
    this.quadMesh.frustumCulled = false;
    this.quadScene.add(this.quadMesh);

    const depthTex = new THREE.DepthTexture(width, height);
    depthTex.format = THREE.DepthFormat;
    depthTex.type = THREE.UnsignedIntType;
    depthTex.minFilter = THREE.NearestFilter;
    depthTex.magFilter = THREE.NearestFilter;

    this.rtScene = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      depthTexture: depthTex,
    });

    const hw = Math.max(1, width >> 1), hh = Math.max(1, height >> 1);
    const qw = Math.max(1, width >> 2), qh = Math.max(1, height >> 2);
    const ew = Math.max(1, width >> 3), eh = Math.max(1, height >> 3);

    const mkRt = (rw, rh, type = THREE.UnsignedByteType) => new THREE.WebGLRenderTarget(rw, rh, {
      type,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });

    this.rtAoRaw = mkRt(hw, hh, THREE.UnsignedByteType);
    this.rtAoBlur = mkRt(hw, hh, THREE.UnsignedByteType);
    this.rtBright = mkRt(qw, qh, THREE.HalfFloatType);
    this.rtBloomTightA = mkRt(qw, qh, THREE.HalfFloatType);
    this.rtBloomTightB = mkRt(qw, qh, THREE.HalfFloatType);
    this.rtBloomWideA = mkRt(ew, eh, THREE.HalfFloatType);
    this.rtBloomWideB = mkRt(ew, eh, THREE.HalfFloatType);
    this.rtLumaSrgb = mkRt(width, height, THREE.UnsignedByteType);

    this.matSsao = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: SSAO_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDepth: { value: depthTex },
        uProj: { value: new THREE.Matrix4() },
        uInvProj: { value: new THREE.Matrix4() },
        uTexel: { value: new THREE.Vector2(1 / width, 1 / height) },
        uRadius: { value: this.cfg.ssaoRadius },
        uBias: { value: this.cfg.ssaoBias },
        uIntensity: { value: this.cfg.ssaoIntensity },
        uNear: { value: 0.12 },
        uFar: { value: 300 },
      },
    });

    this.matBilateral = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BILATERAL_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tAo: { value: this.rtAoRaw.texture },
        tDepth: { value: depthTex },
        uTexel: { value: new THREE.Vector2(1 / hw, 1 / hh) },
      },
    });

    this.matBright = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BRIGHT_PASS_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: this.rtScene.texture },
        uThreshold: { value: this.cfg.bloomThreshold },
        uKnee: { value: this.cfg.bloomKnee },
      },
    });

    this.matBlur = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: GAUSS_BLUR_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tTex: { value: null },
        uDir: { value: new THREE.Vector2() },
      },
    });

    this.matComposite = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOSITE_ACES_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: this.rtScene.texture },
        tAo: { value: this.rtAoBlur.texture },
        tBloomTight: { value: this.rtBloomTightB.texture },
        tBloomWide: { value: this.rtBloomWideB.texture },
        uExposure: { value: this.cfg.exposure },
        uBloomStrength: { value: this.cfg.bloomStrength },
        uAoMix: { value: this.cfg.aoMix },
        uVignette: { value: this.cfg.vignette },
        tDepth: { value: depthTex },
        uInvProj: this.matSsao.uniforms.uInvProj,
        uCameraWorld: { value: new THREE.Matrix4() },
        uDensity: { value: this.cfg.fogDensity },
        uFogColor: { value: new THREE.Color(postSpec.fogColor ?? '#8090a0') },
        uGround: { value: postSpec.groundY ?? 0 },
        uGrade: { value: new THREE.Vector2(postSpec.grade?.contrast ?? 1, postSpec.grade?.saturation ?? 1) },
      },
    });

    this.matFxaa = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: FXAA_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tLumaColor: { value: this.rtLumaSrgb.texture },
        uTexel: { value: new THREE.Vector2(1 / width, 1 / height) },
      },
    });

    this._qw = qw; this._qh = qh; this._ew = ew; this._eh = eh;
  }

  _runQuad(mat, target) {
    this.quadMesh.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.orthoCam);
  }

  render(scene, camera) {
    if (!this.cfg.enabled) {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = this.cfg.exposure;
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.setRenderTarget(null);
      this.renderer.render(scene, camera);
      return;
    }

    // 1. Linear HDR Scene + Depth Pass (no premature clamping!)
    const prevTm = this.renderer.toneMapping;
    const prevCs = this.renderer.outputColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setRenderTarget(this.rtScene);
    this.renderer.clear(true, true, true);
    this.renderer.render(scene, camera);

    // 2. Screen-Space Ambient Occlusion + Bilateral Blur
    this.matSsao.uniforms.uProj.value.copy(camera.projectionMatrix);
    this.matSsao.uniforms.uInvProj.value.copy(camera.projectionMatrixInverse);
    this.matSsao.uniforms.uNear.value = camera.near;
    this.matSsao.uniforms.uFar.value = camera.far;
    this._runQuad(this.matSsao, this.rtAoRaw);
    this._runQuad(this.matBilateral, this.rtAoBlur);

    // 3. Dual-Scale HDR Bloom Pyramid
    this._runQuad(this.matBright, this.rtBright);

    this.matBlur.uniforms.tTex.value = this.rtBright.texture;
    this.matBlur.uniforms.uDir.value.set(1 / this._qw, 0);
    this._runQuad(this.matBlur, this.rtBloomTightA);
    this.matBlur.uniforms.tTex.value = this.rtBloomTightA.texture;
    this.matBlur.uniforms.uDir.value.set(0, 1 / this._qh);
    this._runQuad(this.matBlur, this.rtBloomTightB);

    this.matBlur.uniforms.tTex.value = this.rtBloomTightB.texture;
    this.matBlur.uniforms.uDir.value.set(1.5 / this._ew, 0);
    this._runQuad(this.matBlur, this.rtBloomWideA);
    this.matBlur.uniforms.tTex.value = this.rtBloomWideA.texture;
    this.matBlur.uniforms.uDir.value.set(0, 1.5 / this._eh);
    this._runQuad(this.matBlur, this.rtBloomWideB);

    // 4. ACES Filmic Composite -> Pass 5 FXAA + Dither straight to output canvas!
    this.matComposite.uniforms.uCameraWorld.value.copy(camera.matrixWorld);
    this._runQuad(this.matComposite, this.rtLumaSrgb);
    this._runQuad(this.matFxaa, null);

    this.renderer.toneMapping = prevTm;
    this.renderer.outputColorSpace = prevCs;
  }
}
