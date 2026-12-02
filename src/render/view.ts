/**
 * The renderer: canvas, scene, the room camera and the ink pass, plus an effects scene that draws
 * after the ink pass (effects and telegraphs are never inked; telegraphs draw last, above all).
 */
import * as THREE from 'three';
import { createInkPass, LOOK, type InkPass } from './look';
import { createRoomCamera, type RoomCamera } from './camera';

/** Device pixels per CSS pixel are capped here: a phone at 3x renders at 2x (GPU and heat). */
export const MAX_PIXEL_RATIO = 2;

export interface View {
  renderer: THREE.WebGLRenderer;
  /** Inked world: room, actors, props. */
  scene: THREE.Scene;
  /** Uninked player effects, drawn over the world. */
  fx: THREE.Scene;
  /** Enemy telegraphs, drawn over everything. */
  telegraphs: THREE.Scene;
  cam: RoomCamera;
  ink: InkPass;
  width: number;
  height: number;
  pixelRatio: number;
  resize(): void;
  /** Cap device pixels per CSS pixel (quality setting) and resize. */
  setMaxPixelRatio(v: number): void;
  render(): void;
  /** Draw calls and triangles of the last frame. */
  info(): { calls: number; triangles: number };
}

export function createView(canvas: HTMLCanvasElement, maxPixelRatioStart = MAX_PIXEL_RATIO): View {
  let maxPixelRatio = maxPixelRatioStart;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false });
  renderer.setClearColor(LOOK.void, 0);
  renderer.autoClear = false;
  const scene = new THREE.Scene();
  const fx = new THREE.Scene();
  const telegraphs = new THREE.Scene();
  const cam = createRoomCamera();
  const ink = createInkPass();
  let calls = 0;
  let triangles = 0;

  const view: View = {
    renderer,
    scene,
    fx,
    telegraphs,
    cam,
    ink,
    width: 1,
    height: 1,
    pixelRatio: 1,
    setMaxPixelRatio(v) {
      maxPixelRatio = v;
      view.resize();
    },
    resize() {
      const w = Math.max(1, canvas.clientWidth || window.innerWidth);
      const h = Math.max(1, canvas.clientHeight || window.innerHeight);
      const pr = Math.min(window.devicePixelRatio || 1, maxPixelRatio);
      view.width = w;
      view.height = h;
      view.pixelRatio = pr;
      renderer.setPixelRatio(pr);
      renderer.setSize(w, h, false);
      ink.setSize(w, h, pr);
      cam.setAspect(w / h);
    },
    render() {
      renderer.info.autoReset = false;
      renderer.info.reset();
      ink.render(renderer, scene, cam.camera);
      renderer.clearDepth();
      renderer.render(fx, cam.camera);
      renderer.clearDepth();
      renderer.render(telegraphs, cam.camera);
      calls = renderer.info.render.calls;
      triangles = renderer.info.render.triangles;
    },
    info() {
      return { calls, triangles };
    },
  };
  view.resize();
  return view;
}
