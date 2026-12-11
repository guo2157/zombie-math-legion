import { CanvasTexture, CircleGeometry, Color, InstancedMesh, MeshBasicMaterial } from 'three';

/**
 * Soft contact shadows, one draw call per crowd.
 *
 * A skinned mesh costs one draw call per character, so enabling `castShadow` on sixty men would
 * double the whole pass; a radial gradient disc under each pair of boots costs one instanced
 * draw call instead. Without it dense ranks read as figures hovering over the road — the single
 * cheapest cue that makes them look like they are standing on something.
 */
export function shadowDisc(count: number, radius: number): InstancedMesh {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
    g.addColorStop(0, 'rgba(0,0,0,0.95)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.55)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  const texture = new CanvasTexture(canvas);
  texture.needsUpdate = true;

  const mesh = new InstancedMesh(
    new CircleGeometry(radius, 16),
    new MeshBasicMaterial({
      map: texture,
      color: new Color(0x05030f),
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    }),
    count,
  );
  // No mesh-level rotation or position: an InstancedMesh composes `instanceMatrix` in the mesh's
  // LOCAL space, so rotating the mesh also rotated every instance translation — the discs ended
  // up at y = −6 m, buried under the ground, which is why none of them ever showed. The
  // horizontal orientation is baked into each instance matrix instead (see `shadowMatrix`).
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.name = 'contact-shadow';
  return mesh;
}
