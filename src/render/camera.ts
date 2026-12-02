/**
 * The room camera: fixed pitch (55° down), looking up the room (toward -z), always showing the whole
 * room width, following the player along the room's length with smoothing, clamped so it does not
 * scroll far past the end walls. Shake is added on top as a decaying offset.
 */
import * as THREE from 'three';
import { feel } from '../sim/constants';

const DEG = Math.PI / 180;

export interface RoomCamera {
  camera: THREE.PerspectiveCamera;
  /** Snap to the player (new room). */
  reset(room: { width: number; depth: number }, px: number, pz: number): void;
  /** Per rendered frame: follow (px, pz), dt in seconds. */
  update(room: { width: number; depth: number }, px: number, pz: number, dt: number): void;
  /** Add a camera kick: `amount` in metres, decays over `time` seconds. */
  shake(amount: number, time: number): void;
  setAspect(aspect: number): void;
  /** Ground point (y = 0) under screen point (ndc x, y in -1..1), for picking and tests. */
  groundAt(ndcX: number, ndcY: number, out: THREE.Vector3): THREE.Vector3 | null;
  /** Current shake magnitude, m. */
  readonly shakeLevel: number;
  /** Player setting: scales every shake, 0..1. */
  shakeScale: number;
  /**
   * Shift the picture up by this fraction of the screen height (0 = centred), for screens whose
   * lower part is covered by a panel (the camp).
   */
  setShiftUp(frac: number): void;
}

export function createRoomCamera(): RoomCamera {
  const camera = new THREE.PerspectiveCamera(feel.CAM_FOV_DEG, 0.46, 1, 200);
  let lookZ = 0;
  let shakeAmp = 0;
  let shakeTime = 0.0001;
  let shakeLeft = 0;
  let t = 0;
  let shiftUp = 0;
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const ndc = new THREE.Vector2();

  /** Camera distance so the required width and depth both fit. */
  const distance = (): number => {
    const halfV = (feel.CAM_FOV_DEG * DEG) / 2;
    const tanV = Math.tan(halfV);
    const tanH = tanV * camera.aspect;
    const forWidth = feel.CAM_VIEW_WIDTH / 2 / tanH;
    const forDepth = (feel.CAM_VIEW_DEPTH * Math.sin(feel.CAM_PITCH_DEG * DEG)) / (2 * tanV);
    return Math.max(forWidth, forDepth);
  };

  /** How far the visible floor reaches above (far, -z) and below (near, +z) the look point. */
  const reach = (dist: number): { far: number; near: number } => {
    const pitch = feel.CAM_PITCH_DEG * DEG;
    const halfV = (feel.CAM_FOV_DEG * DEG) / 2;
    const h = dist * Math.sin(pitch);
    const back = dist * Math.cos(pitch);
    const farAngle = Math.max(0.05, pitch - halfV);
    const nearAngle = Math.min(Math.PI / 2 - 0.01, pitch + halfV);
    return { far: h / Math.tan(farAngle) - back, near: back - h / Math.tan(nearAngle) };
  };

  const targetZ = (room: { depth: number }, pz: number, dist: number): number => {
    const want = pz - feel.CAM_LEAD;
    const r = reach(dist);
    // Let the end walls show with a little margin, never more.
    const margin = 1.6;
    const lo = -room.depth / 2 - margin + r.far;
    const hi = room.depth / 2 + margin - r.near;
    if (lo > hi) return (lo + hi) / 2;
    return Math.min(hi, Math.max(lo, want));
  };

  const place = (): void => {
    const dist = distance();
    const pitch = feel.CAM_PITCH_DEG * DEG;
    let sx = 0;
    let sy = 0;
    if (shakeLeft > 0) {
      const k = shakeLeft / shakeTime;
      const a = shakeAmp * k * k;
      sx = Math.sin(t * 91.7) * a;
      sy = Math.cos(t * 77.3) * a * 0.7;
    }
    camera.fov = feel.CAM_FOV_DEG;
    camera.position.set(sx, dist * Math.sin(pitch) + sy, lookZ + dist * Math.cos(pitch));
    camera.lookAt(sx, sy * 0.5, lookZ);
    camera.near = Math.max(0.5, dist * 0.4);
    camera.far = dist * 2.5;
    if (shiftUp !== 0) camera.setViewOffset(1000 * camera.aspect, 1000, 0, shiftUp * 1000, 1000 * camera.aspect, 1000);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  };

  return {
    camera,
    reset(room, _px, pz) {
      lookZ = targetZ(room, pz, distance());
      shakeLeft = 0;
      place();
    },
    update(room, _px, pz, dt) {
      t += dt;
      const want = targetZ(room, pz, distance());
      const k = feel.CAM_FOLLOW_RATE * dt;
      lookZ += (want - lookZ) * (k / (1 + k));
      shakeLeft = Math.max(0, shakeLeft - dt);
      place();
    },
    shakeScale: 1,
    shake(amount, time) {
      amount *= this.shakeScale;
      if (amount <= 0) return;
      const cur = shakeLeft > 0 ? shakeAmp * (shakeLeft / shakeTime) ** 2 : 0;
      if (amount < cur) return;
      shakeAmp = amount;
      shakeTime = Math.max(0.01, time);
      shakeLeft = shakeTime;
    },
    setAspect(aspect) {
      camera.aspect = aspect;
      place();
    },
    setShiftUp(frac) {
      shiftUp = frac;
      place();
    },
    groundAt(ndcX, ndcY, out) {
      ndc.set(ndcX, ndcY);
      ray.setFromCamera(ndc, camera);
      return ray.ray.intersectPlane(plane, out);
    },
    get shakeLevel() {
      return shakeLeft > 0 ? shakeAmp * (shakeLeft / shakeTime) ** 2 : 0;
    },
  };
}
