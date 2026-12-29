import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bakeScene } from '../packages/engine/renderer.js';
import { resolveVisuals, reflectiveSurface } from '../packages/engine/visuals.js';
import { PlanarReflections } from '../packages/engine-3d/reflections.js';
import * as THREE from '../packages/engine-3d/vendor/three.module.js';

const scene = JSON.parse(readFileSync(new URL('../examples/neon-rooftop-run.json', import.meta.url)));
scene.meta.durationSec = 0.5;
const rain = bakeScene(scene);
assert.equal(rain.qa.renderQuality.shadedActors, 1);
assert.equal(rain.look.reflections, true);
assert.equal(rain.motes.length, 0);
const dry = { ...scene, world: { preset: 'dusk_rooftops' } };
const a = bakeScene(dry);
const b = bakeScene(dry);
assert.equal(a.look.reflections, false);
assert.ok(a.look.fog && a.look.grade && a.motes.length);
assert.deepEqual(a.motes, b.motes);
const off = bakeScene({ ...dry, visuals: { enabled: false } });
assert.equal(off.qa.renderQuality.shadedActors, 0);
assert.equal(off.look.grade, null);
assert.equal(off.motes.length, 0);
assert.deepEqual(a.events, off.events);
assert.deepEqual(a.frames.map(f => f.actors[0].rig), off.frames.map(f => f.actors[0].rig));
assert.equal(resolveVisuals({ world: { lineStyle: 'clean_flat' } }).shading, false);
assert.equal(resolveVisuals({ world: { preset: 'paper_sketchbook' } }).grade, null);

const look = resolveVisuals({ stage: { weather: ['rain'] } }, true);
assert.ok(look.softShadows && look.particles && look.fog && look.grade);
assert.equal(look.precipitation, 'rain');
assert.equal(resolveVisuals({ stage: { style: 'toon' } }, true).shading, false);
assert.equal(resolveVisuals({ stage: { nodes: [{ type: 'ambient_motes' }] } }, true).particles, false);
assert.equal(resolveVisuals({ stage: { fog: { density: 0 } } }, true).fog, false);
assert.equal(reflectiveSurface({ type: 'water_body' }, look), true);
assert.equal(reflectiveSurface({ type: 'road_strip' }, look), true);
assert.equal(reflectiveSurface({ type: 'plane', reflective: false }, look), false);
assert.equal(reflectiveSurface({ type: 'terrain_ground', surface: 'grass' }, look), false);
assert.equal(reflectiveSurface({ type: 'plane', horizontal: false }, look), false);
assert.equal(reflectiveSurface({ type: 'plane' }, resolveVisuals({}, true)), false);

const mirror = new PlanarReflections(3840, 2160);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshStandardMaterial());
floor.rotation.x = -Math.PI / 2;
floor.updateMatrixWorld();
mirror.add({ type: 'plane' }, floor, resolveVisuals({}, true));
assert.equal(mirror.receivers.length, 0);
mirror.add({ type: 'plane' }, floor, look);
assert.equal(mirror.width, 640);
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
camera.position.set(0, 2, 4);
camera.lookAt(0, 0, 0);
let target = null, passes = 0;
const renderer = {
  getRenderTarget: () => target,
  setRenderTarget: rt => { target = rt; },
  render: (_, cam) => {
    passes++;
    assert.ok(target && !floor.visible);
    assert.ok(Math.abs(cam.position.y + 2) < 1e-6);
    assert.ok(new THREE.Vector3(0, 1, 0).project(cam).z > -1);
    assert.ok(new THREE.Vector3(0, -1, 0).project(cam).z < -1);
  },
};
assert.equal(mirror.render(renderer, {}, camera), true);
assert.equal(passes, 1);
assert.ok(floor.visible && !target);
floor.castShadow = true;
assert.equal(mirror.render(renderer, {}, camera), false);
renderer.render = () => { throw Error('interrupted'); };
assert.throws(() => mirror.render(renderer, {}, camera), /interrupted/);
assert.ok(floor.visible && !target);
console.log('Visual defaults, motion isolation and mirrored camera checks passed.');
