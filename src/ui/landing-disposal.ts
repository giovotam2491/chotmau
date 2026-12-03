import { reducedMotionQuery } from './landing-motion';
function disposeObjectSubtree(root: import('three').Object3D) {
  const geometries = new Set<import('three').BufferGeometry>();
  const materials = new Set<import('three').Material>();
  const textures = new Set<import('three').Texture>();

  root.traverse((node) => {
    const obj = node as typeof node & Partial<Pick<import('three').Mesh, 'geometry' | 'material'>> & { dispose?: () => void };
    if (obj.geometry) {
      geometries.add(obj.geometry);
    }
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((mat) => {
        if (!mat) return;
        materials.add(mat);
        for (const val of Object.values(mat)) {
          if (val && val.isTexture) {
            textures.add(val);
          }
        }
      });
    }
    if (typeof obj.dispose === 'function' && obj !== root) {
      obj.dispose();
    }
  });

  textures.forEach((tex) => tex.dispose());
  materials.forEach((mat) => mat.dispose());
  geometries.forEach((geo) => geo.dispose());
}

export function disposeStage(ctx: ReturnType<typeof import('./landing-render').mount3DScene>) {
  ctx.disposing = true;

  ctx.cameraTween?.kill();
  ctx.stampTween?.kill();

  ctx.renderer.setAnimationLoop(null);
  if (ctx.roRaf) cancelAnimationFrame(ctx.roRaf);
  ctx.ro?.disconnect();
  ctx.io?.disconnect();

  document.removeEventListener('visibilitychange', ctx.onVisibilityOrMotion);
  reducedMotionQuery.removeEventListener?.('change', ctx.onVisibilityOrMotion);

  const canvas = ctx.renderer.domElement;
  canvas.removeEventListener('pointermove', ctx.onPointerMove);
  canvas.removeEventListener('pointerdown', ctx.onPointerDown);
  canvas.removeEventListener('pointerup', ctx.onPointerUp);
  canvas.removeEventListener('pointercancel', ctx.onPointerUp);
  canvas.removeEventListener('pointerleave', ctx.onPointerLeave);
  canvas.removeEventListener('webglcontextlost', ctx.onContextLost);

  ctx.timer?.dispose();
  if (ctx.scene) {
    ctx.scene.environment = null;
    disposeObjectSubtree(ctx.scene);
  }
  ctx.envTex?.dispose();
  ctx.renderer.dispose();
  ctx.renderer.forceContextLoss();

  if (canvas.parentNode) {
    canvas.parentNode.removeChild(canvas);
  }
}
