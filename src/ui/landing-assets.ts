export function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');
  return { canvas, ctx };
}

export function createStudioEnvironmentTexture(THREE: typeof import('three')) {
  const { canvas, ctx } = makeCanvas(512, 256);
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#f8fafc');
  grad.addColorStop(0.32, '#cbd5e1');
  grad.addColorStop(0.54, '#1e293b');
  grad.addColorStop(1, '#090d16');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Softbox highlights for realistic brushed metal & clearcoat reflections
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.fillRect(60, 24, 150, 42);
  ctx.fillStyle = 'rgba(254, 243, 199, 0.85)';
  ctx.fillRect(300, 32, 130, 34);
  ctx.fillStyle = 'rgba(167, 243, 208, 0.55)';
  ctx.fillRect(150, 178, 220, 28);

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createBrushedMetalMaps(THREE: typeof import('three')) {
  const w = 512;
  const h = 256;
  const { canvas: bumpCanvas, ctx: bCtx } = makeCanvas(w, h);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, w, h);

  for (let y = 0; y < h; y += 2) {
    const shade = 112 + ((y * 37) % 36);
    bCtx.fillStyle = `rgb(${shade},${shade},${shade})`;
    bCtx.fillRect(0, y, w, 1);
  }
  for (let i = 0; i < 420; i += 1) {
    const x = (i * 73) % w;
    const y = (i * 29) % h;
    const len = 30 + ((i * 19) % 90);
    const v = i % 2 === 0 ? 152 : 104;
    bCtx.fillStyle = `rgba(${v},${v},${v},0.45)`;
    bCtx.fillRect(x, y, len, 1);
  }

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2);

  const roughnessMap = new THREE.CanvasTexture(bumpCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 2);

  return { bumpMap, roughnessMap };
}

export function createWatermarkTexture(THREE: typeof import('three')) {
  const w = 1024;
  const h = 410;
  const { canvas, ctx } = makeCanvas(w, h);
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate((-24 * Math.PI) / 180);
  ctx.font = '800 44px "Be Vietnam Pro", "Noto Sans", sans-serif';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let row = -2; row <= 2; row += 1) {
    for (let col = -2; col <= 2; col += 1) {
      ctx.fillText('MẪU DUYỆT', col * 320, row * 128);
    }
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createApprovedStampTexture(THREE: typeof import('three')) {
  const w = 512;
  const h = 192;
  const { canvas, ctx } = makeCanvas(w, h);
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(240, 253, 244, 0.96)';
  ctx.strokeStyle = '#15803d';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.roundRect(12, 12, w - 24, h - 24, 18);
  ctx.fill();
  ctx.stroke();

  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(26, 26, w - 52, h - 52, 12);
  ctx.stroke();

  ctx.fillStyle = '#15803d';
  ctx.font = '800 48px "JetBrains Mono", ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ĐÃ DUYỆT IN', w / 2, h / 2 + 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createRoundedRectPath(THREE: typeof import('three'), width: number, height: number, radius: number) {
  const hw = width / 2;
  const hh = height / 2;
  const r = Math.min(radius, hw, hh);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return shape;
}
