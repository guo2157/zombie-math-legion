// z3d.js — 3D sprite baker for Zombie Math Legion.
// Loads the procedural zombie GLB (Draco-compressed, from zombie-3d) and renders
// each enemy type + the soldier into off-screen transparent sprites with three.js.
// The game keeps its 2D canvas compositor; when WebGL or the GLB is unavailable,
// z3d.ready stays false and the original pixel sprites are used instead.
import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { DRACOLoader } from './vendor/DRACOLoader.js';

const RW = 144, RH = 180;          // baked sprite resolution (drawn scaled down in-game)
const FRAMES = 2;                  // walk-cycle sway frames per state

export const z3d = {
  ready: false,
  failed: false,
  sprites: Object.create(null),
  // get(type, hurt, t) -> canvas | null. t is a time value used to pick a sway frame.
  get(type, hurt, t) {
    if (!this.ready) return null;
    const f = FRAMES > 1 ? ((t * 4) | 0) % FRAMES : 0;
    return this.sprites[`${type}_${f}_${hurt ? 1 : 0}`] || this.sprites[`${type}_0_0`] || null;
  },
  async load() {
    try {
      await bakeAll(this.sprites);
      this.ready = true;
    } catch (err) {
      this.failed = true;
      console.warn('[z3d] 3D sprites unavailable, falling back to pixel sprites:', err);
    }
    return this.ready;
  },
};

let renderer = null, camera = null;

function makeRenderer() {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(RW, RH);
  r.setClearColor(0x000000, 0);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.18;
  return r;
}

function makeLights(scene) {
  scene.add(new THREE.AmbientLight(0x8890b8, 0.55));
  scene.add(new THREE.HemisphereLight(0xbdd0ff, 0x3a2f4a, 0.9));
  const key = new THREE.DirectionalLight(0xfff1d6, 3.1);
  key.position.set(2.4, 4.2, 3.0);
  scene.add(key);
  const rimG = new THREE.PointLight(0x4ee08a, 6.0, 12); rimG.position.set(-2.2, 1.6, -1.6); scene.add(rimG);
  const rimB = new THREE.PointLight(0x4a86ff, 5.0, 12); rimB.position.set(2.2, 1.2, -1.8); scene.add(rimB);
}

// Split the single multi-material ZombieGrunt mesh into one sub-mesh per material,
// keyed by material name, so the bucket helmet can be toggled per type.
function splitParts(gltf) {
  let src = null;
  gltf.scene.traverse(o => { if (o.isMesh && !src) src = o; });
  if (!src) throw new Error('no mesh in GLB');
  const geo = src.geometry;
  const mats = Array.isArray(src.material) ? src.material : [src.material];
  const parts = Object.create(null);
  if (geo.groups && geo.groups.length) {
    for (const grp of geo.groups) {
      const m = mats[grp.materialIndex];
      if (!m || parts[m.name]) continue;
      const g2 = geo.clone();
      g2.setDrawRange(grp.start, grp.count);
      const sub = new THREE.Mesh(g2, m.clone());
      sub.name = m.name;
      parts[m.name || `mat${grp.materialIndex}`] = sub;
    }
  } else {
    const sub = new THREE.Mesh(geo.clone(), mats[0].clone());
    parts[mats[0].name || 'body'] = sub;
  }
  return parts;
}

const TINTS = {
  walker:  null,
  runner:  0xd07a4a,
  brute:   0x7a5aa0,
  bucket:  null,
  shooter: 0x9a5a80,
  soldier: 0x3f8fd0,
};

function tintMesh(mesh, hex, eyeKeep) {
  if (hex == null) return;
  const target = new THREE.Color(hex);
  if (mesh.name === 'eye' && eyeKeep) return;
  if (mesh.material.color) mesh.material.color.lerp(target, 0.42);
}

function buildInstance(parts, type) {
  const root = new THREE.Group();
  const isSoldier = type === 'soldier';
  const wantHelmet = type === 'bucket';
  for (const name in parts) {
    if (name === 'bucket' && !wantHelmet) continue;
    const m = parts[name].clone();
    m.material = parts[name].material.clone();
    tintMesh(m, TINTS[type], true);
    root.add(m);
  }
  if (type === 'brute') root.scale.setScalar(1.38);
  if (type === 'runner') root.rotation.x = 0.30;
  if (type === 'bucket') {
    const helm = root.children.find(o => o.name === 'bucket');
    if (helm) { helm.scale.setScalar(1.18); helm.position.z += 0.02; }
  }
  if (type === 'shooter') {
    const gun = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 0.55, 10),
      new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.4, metalness: 0.8 })
    );
    gun.rotation.x = Math.PI / 2;
    gun.position.set(0.46, 1.30, 0.42);
    root.add(gun);
  }
  if (isSoldier) {
    root.rotation.y = Math.PI; // soldier faces away (up-road), we see his back
    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.16, 0.5),
      new THREE.MeshStandardMaterial({ color: 0x8fd0ff, roughness: 0.6 })
    );
    cap.position.set(0, 2.02, 0);
    root.add(cap);
  }
  return root;
}

function fitCamera(root) {
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const fovV = THREE.MathUtils.degToRad(camera.fov);
  const fovH = 2 * Math.atan(Math.tan(fovV / 2) * camera.aspect);
  const dist = Math.max(size.y / 2 / Math.tan(fovV / 2), size.x / 2 / Math.tan(fovH / 2)) * 1.32;
  camera.position.set(center.x + 0.25, center.y + 0.12, center.z + dist);
  camera.lookAt(center.x, center.y + 0.02, center.z);
}

function snapshot() {
  const s = document.createElement('canvas');
  s.width = RW; s.height = RH;
  s.getContext('2d').drawImage(renderer.domElement, 0, 0);
  return s;
}

function setHurt(root, on) {
  root.traverse(o => {
    if (!o.isMesh || o.name === 'eye') return;
    const m = o.material;
    if (!m || !m.emissive) return;
    m.emissive.setHex(on ? 0xa01808 : 0x000000);
    m.emissiveIntensity = on ? 1.0 : 1.0;
  });
}

async function bakeAll(store) {
  renderer = makeRenderer();
  camera = new THREE.PerspectiveCamera(38, RW / RH, 0.1, 100);

  const draco = new DRACOLoader().setDecoderPath('./vendor/').setDecoderConfig({ type: 'js' });
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const gltf = await loader.loadAsync('./models/zombie_lo_draco.glb');
  const parts = splitParts(gltf);

  const scene = new THREE.Scene();
  makeLights(scene);

  const types = ['walker', 'runner', 'brute', 'bucket', 'shooter', 'soldier'];
  for (const type of types) {
    const root = buildInstance(parts, type);
    scene.add(root);
    fitCamera(root);
    const states = type === 'soldier' ? [0] : [0, 1];
    for (const hurt of states) {
      setHurt(root, hurt === 1);
      for (let f = 0; f < FRAMES; f++) {
        root.rotation.z = f === 0 ? -0.055 : 0.055;
        root.position.y = f === 0 ? 0 : 0.03;
        renderer.render(scene, camera);
        store[`${type}_${f}_${hurt}`] = snapshot();
      }
    }
    scene.remove(root);
  }
  draco.dispose();
}
