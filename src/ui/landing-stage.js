// ChốtMẫu Landing Stage Controller v15
// - Cobalt/Slate Prepress Canvas with gsap.quickTo reticle
// - Lazy-loaded Three.js 3D Signboard Proof + CMYK Satellites
// - GSAP 3 + ScrollTrigger + Flip choreography (gpu-only, zero card tilt)

const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const finePointerQuery = window.matchMedia('(hover: hover) and (pointer: fine)');

import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Flip } from 'gsap/Flip';


if (gsap && ScrollTrigger && Flip) {
  gsap.registerPlugin(ScrollTrigger, Flip);
}

const proofState = {
  wmOn: true,
  approved: false,
};

let isAuthViewVisibleFn = () => true;
let showToastFn = () => {};
let threePromise = null;
let stage3D = null;
let is3DOpen = false;
let is3DBusy = false;
let userChose2D = true;
let pendingMountToken = 0;
let gsapMM = null;


function shouldAutoMount3D() {
  return false;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function hasWebGLSupport() {
  try {
    const probe = document.createElement('canvas');
    return Boolean(
      probe.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
        probe.getContext('webgl', { failIfMajorPerformanceCaveat: false }) ||
        probe.getContext('experimental-webgl')
    );
  } catch {
    return false;
  }
}

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  return { canvas, ctx };
}

function createStudioEnvironmentTexture(THREE) {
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

function createBrushedMetalMaps(THREE) {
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

function createWatermarkTexture(THREE) {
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

function createApprovedStampTexture(THREE) {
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

function createRoundedRectPath(THREE, width, height, radius) {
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

function disposeObjectSubtree(root) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();

  root.traverse((obj) => {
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

function dispose3D() {
  if (!stage3D) return;
  const ctx = stage3D;
  stage3D = null;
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

function set2DBoardVisibility(visible) {
  const board2D = document.getElementById('hero-proof-board');
  const wrap3D = document.getElementById('hero-3d-wrap');
  const toggleBtn = document.getElementById('hero-toggle-3d');
  const hintEl = document.getElementById('hero-proof-hint');

  if (visible) {
    if (board2D) {
      board2D.removeAttribute('inert');
      board2D.removeAttribute('aria-hidden');
      board2D.classList.remove('is-hidden-stage');
    }
    if (wrap3D) wrap3D.hidden = true;
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', 'false');
      toggleBtn.textContent = '3D';
    }
    if (hintEl) {
      hintEl.textContent = 'Chạm ghim #1, #2 hoặc bấm lên bảng để ghim thử';
    }
    is3DOpen = false;
  } else {
    if (board2D) {
      board2D.setAttribute('inert', '');
      board2D.setAttribute('aria-hidden', 'true');
      board2D.classList.add('is-hidden-stage');
    }
    if (wrap3D) wrap3D.hidden = false;
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', 'true');
      toggleBtn.textContent = '2D';
    }
    if (hintEl) {
      hintEl.textContent = 'Di chuột soi ánh sáng 3D hoặc bấm "2D" để quay lại ghim phẳng';
    }
    is3DOpen = true;
  }
}

function close3DMode() {
  is3DBusy = false;
  const toggleBtn = document.getElementById('hero-toggle-3d');
  if (toggleBtn) {
    toggleBtn.disabled = false;
    toggleBtn.removeAttribute('aria-busy');
  }
  dispose3D();
  set2DBoardVisibility(true);
}

function mount3DScene(THREE, wrap3D, stageEl, artwork) {
  const measureRect = (stageEl || wrap3D).getBoundingClientRect();
  const initW = Math.max(240, Math.round(measureRect.width || 420));
  const initH = Math.max(224, Math.round(measureRect.height || 240));

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(initW, initH, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.96;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setClearColor(0x000000, 0);

  const canvas = renderer.domElement;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('tabindex', '-1');
  canvas.setAttribute(
    'aria-label',
    'Mô hình 3D bảng hiệu Alu Trà Sữa Mây 4.5m x 1.8m với chữ nổi Mica đèn LED hắt hậu'
  );

  const scene = new THREE.Scene();
  const envTex = createStudioEnvironmentTexture(THREE);
  scene.environment = envTex;
  scene.environmentIntensity = 0.72;

  const camera = new THREE.PerspectiveCamera(36, initW / initH, 0.1, 40);
  const computeCameraZ = (aspect) => {
    const halfTan = Math.tan(THREE.MathUtils.degToRad(36 / 2));
    const safeAspect = Math.max(0.85, aspect || 1.6);
    const distW = 3.16 / (halfTan * safeAspect);
    const distH = 1.44 / halfTan;
    return Math.max(4.95, distW, distH);
  };
  let baseCamZ = computeCameraZ(initW / initH);
  camera.position.set(0, 0, baseCamZ);

  // Lights (5-point studio rig)
  const hemiLight = new THREE.HemisphereLight(0xe6fffa, 0x0f172a, 1.05);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xffffff, 1.85);
  keyLight.position.set(3.2, 4.2, 5.4);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.left = -3.2;
  keyLight.shadow.camera.right = 3.2;
  keyLight.shadow.camera.top = 2.2;
  keyLight.shadow.camera.bottom = -2.2;
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 14;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.25);
  rimLight.position.set(-4.0, 2.0, -2.5);
  scene.add(rimLight);

  const pointerLight = new THREE.PointLight(0xfde68a, 7.5, 11, 2);
  pointerLight.position.set(0, 0.15, 2.65);
  scene.add(pointerLight);

  const accentLight = new THREE.PointLight(0x22d3ee, 5.5, 10, 2);
  accentLight.position.set(0, -0.15, 2.45);
  scene.add(accentLight);

  // Signboard Hierarchy
  const signGroup = new THREE.Group();
  scene.add(signGroup);

  const maxAniso = renderer.capabilities.getMaxAnisotropy?.() || 1;
  const { bumpMap, roughnessMap } = createBrushedMetalMaps(THREE);

  // 1. Brushed Aluminum Frame (ExtrudeGeometry with hollow center) + backing plate
  const outerShape = createRoundedRectPath(THREE, 4.66, 1.96, 0.12);
  const innerHole = createRoundedRectPath(THREE, 4.46, 1.76, 0.06);
  outerShape.holes.push(innerHole);

  const frameGeo = new THREE.ExtrudeGeometry(outerShape, {
    depth: 0.18,
    bevelEnabled: true,
    bevelThickness: 0.024,
    bevelSize: 0.02,
    bevelSegments: 3,
    curveSegments: 12,
  });
  frameGeo.translate(0, 0, -0.09);

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0xd1d5db,
    metalness: 0.88,
    roughness: 0.28,
    bumpMap,
    roughnessMap,
    bumpScale: 0.008,
  });
  const frameMesh = new THREE.Mesh(frameGeo, frameMat);
  frameMesh.castShadow = true;
  frameMesh.receiveShadow = true;
  signGroup.add(frameMesh);

  const backPlateMesh = new THREE.Mesh(
    new THREE.BoxGeometry(4.50, 1.80, 0.06),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.6, roughness: 0.5 })
  );
  backPlateMesh.position.z = -0.045;
  signGroup.add(backPlateMesh);

  // Both previews use the decoded image from the flat proof.
  // Rasterize at the SVG's intrinsic size, independent of the responsive 2D preview.
  const { canvas: faceCanvas, ctx: faceContext } = makeCanvas(artwork.naturalWidth, artwork.naturalHeight);
  faceContext.drawImage(artwork, 0, 0, faceCanvas.width, faceCanvas.height);
  const faceTexture = new THREE.CanvasTexture(faceCanvas);
  faceTexture.colorSpace = THREE.SRGBColorSpace;
  faceTexture.anisotropy = maxAniso;
  faceTexture.needsUpdate = true;
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(4.5, 1.8),
    new THREE.MeshBasicMaterial({ map: faceTexture, toneMapped: false })
  );
  face.position.z = 0.06;
  signGroup.add(face);

  // 5. Watermark Overlay ("MẪU DUYỆT" at -24deg)
  const wmTex = createWatermarkTexture(THREE);
  const wmMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(4.44, 1.74),
    new THREE.MeshBasicMaterial({
      map: wmTex,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    })
  );
  wmMesh.position.z = 0.128;
  wmMesh.visible = Boolean(proofState.wmOn);
  signGroup.add(wmMesh);

  // 6. 3D Extruded Approval Stamp Group ("ĐÃ DUYỆT IN")
  const stampGroup = new THREE.Group();
  stampGroup.position.set(1.48, 0.52, 0.148);
  stampGroup.rotation.z = -0.12;
  stampGroup.visible = Boolean(proofState.approved);
  signGroup.add(stampGroup);

  const stampBaseShape = createRoundedRectPath(THREE, 1.20, 0.48, 0.06);
  const stampBaseGeo = new THREE.ExtrudeGeometry(stampBaseShape, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 8,
  });
  const stampBaseMat = new THREE.MeshPhysicalMaterial({
    color: 0xdcfce7,
    roughness: 0.2,
    metalness: 0.08,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
  });
  const stampBaseMesh = new THREE.Mesh(stampBaseGeo, stampBaseMat);
  stampBaseMesh.castShadow = true;
  stampGroup.add(stampBaseMesh);

  const stampTex = createApprovedStampTexture(THREE);
  const stampFaceMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.14, 0.43),
    new THREE.MeshBasicMaterial({
      map: stampTex,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    })
  );
  stampFaceMesh.position.z = 0.023;
  stampGroup.add(stampFaceMesh);

  // 7. Orbiting Print-Craft Satellites (4 CMYK Cubes + Seal + Die-Cut Tag) outside signboard bounds
  const satelliteGroup = new THREE.Group();
  scene.add(satelliteGroup);

  const cubeShape = createRoundedRectPath(THREE, 0.19, 0.19, 0.032);
  const cubeGeo = new THREE.ExtrudeGeometry(cubeShape, {
    depth: 0.15,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 3,
    curveSegments: 6,
  });
  cubeGeo.center();

  const registerSatellite = (obj, pos, rot, opts) => {
    obj.position.set(pos[0], pos[1], pos[2]);
    obj.rotation.set(rot[0], rot[1], rot[2]);
    obj.userData = {
      basePos: { x: pos[0], y: pos[1], z: pos[2] },
      baseRot: { x: rot[0], y: rot[1], z: rot[2] },
      depth: opts.depth,
      spinY: opts.spinY,
      bobSpeed: opts.bobSpeed,
      bobAmp: opts.bobAmp,
      bobPhase: opts.bobPhase,
    };
    satelliteGroup.add(obj);
  };

  const cmykSpecs = [
    { color: 0x06b6d4, metalness: 0.08, pos: [-2.62, 1.16, 0.28], rot: [0.35, 0.45, 0.12], depth: 0.22, spinY: 0.36, bobSpeed: 1.25, bobAmp: 0.045, bobPhase: 0.2 },
    { color: 0xec4899, metalness: 0.08, pos: [2.64, 1.14, -0.34], rot: [-0.28, 0.65, 0.22], depth: 0.12, spinY: -0.32, bobSpeed: 1.4, bobAmp: 0.04, bobPhase: 1.7 },
    { color: 0xeab308, metalness: 0.08, pos: [-2.60, -1.16, -0.26], rot: [0.22, -0.5, -0.18], depth: 0.14, spinY: 0.3, bobSpeed: 1.15, bobAmp: 0.042, bobPhase: 3.1 },
    { color: 0x111827, metalness: 0.26, pos: [2.62, -1.14, 0.24], rot: [-0.32, -0.4, 0.25], depth: 0.20, spinY: -0.38, bobSpeed: 1.35, bobAmp: 0.045, bobPhase: 4.5 },
  ];

  cmykSpecs.forEach((spec) => {
    const mat = new THREE.MeshPhysicalMaterial({
      color: spec.color,
      roughness: 0.16,
      metalness: spec.metalness,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    const mesh = new THREE.Mesh(cubeGeo, mat);
    registerSatellite(mesh, spec.pos, spec.rot, spec);
  });

  // Raised Round Vermilion Seal
  const sealGroup = new THREE.Group();
  const sealBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.17, 0.18, 0.08, 32),
    new THREE.MeshPhysicalMaterial({
      color: 0xb91c1c,
      roughness: 0.22,
      metalness: 0.1,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
    })
  );
  sealBody.rotation.x = Math.PI / 2;
  sealGroup.add(sealBody);

  const sealRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.175, 0.022, 16, 36),
    new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      metalness: 0.88,
      roughness: 0.22,
    })
  );
  sealRim.position.z = 0.036;
  sealGroup.add(sealRim);

  const sealCore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.125, 0.024, 24),
    new THREE.MeshPhysicalMaterial({
      color: 0xdc2626,
      roughness: 0.26,
      clearcoat: 0.78,
      clearcoatRoughness: 0.12,
    })
  );
  sealCore.rotation.x = Math.PI / 2;
  sealCore.position.z = 0.044;
  sealGroup.add(sealCore);

  registerSatellite(sealGroup, [2.68, -0.02, 0.12], [0.18, -0.28, -0.14], {
    depth: 0.18,
    spinY: 0.28,
    bobSpeed: 1.2,
    bobAmp: 0.04,
    bobPhase: 2.3,
  });

  // Rounded Die-Cut Tag Blank
  const tagShape = createRoundedRectPath(THREE, 0.34, 0.22, 0.045);
  const tagGeo = new THREE.ExtrudeGeometry(tagShape, {
    depth: 0.025,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
    curveSegments: 8,
  });
  tagGeo.center();
  const tagMesh = new THREE.Mesh(
    tagGeo,
    new THREE.MeshPhysicalMaterial({
      color: 0xf8fafc,
      roughness: 0.18,
      metalness: 0.04,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
    })
  );
  registerSatellite(tagMesh, [-2.68, 0.02, -0.16], [0.18, 0.25, -0.22], {
    depth: 0.16,
    spinY: -0.26,
    bobSpeed: 1.3,
    bobAmp: 0.038,
    bobPhase: 0.9,
  });

  // Interaction & animation state
  const restRotX = 0.04;
  const restRotY = -0.08;
  let targetRotX = restRotX;
  let targetRotY = restRotY;
  let targetLightX = 0;
  let targetLightY = 0.1;
  let targetAccentX = 0;
  let targetAccentY = -0.1;
  let pointerNormX = 0;
  let pointerNormY = 0;
  let smoothNormX = 0;
  let smoothNormY = 0;
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragBaseRotX = restRotX;
  let dragBaseRotY = restRotY;
  let inView = true;

  const timer = new THREE.Timer();
  timer.connect(document);

  const renderOnce = () => {
    renderer.render(scene, camera);
  };

  const applyImmediateSceneState = () => {
    signGroup.rotation.x = targetRotX;
    signGroup.rotation.y = targetRotY;
    pointerLight.position.x = targetLightX;
    pointerLight.position.y = targetLightY;
    accentLight.position.x = targetAccentX;
    accentLight.position.y = targetAccentY;
    smoothNormX = pointerNormX;
    smoothNormY = pointerNormY;
    satelliteGroup.children.forEach((sat) => {
      const d = sat.userData.depth || 0.15;
      const base = sat.userData.basePos;
      sat.position.x = base.x + smoothNormX * d * 0.55;
      sat.position.y = base.y + smoothNormY * d * 0.45;
    });
    renderOnce();
  };

  const animate = () => {
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.05);
    const alpha = 1 - Math.exp(-8.5 * dt);
    const elapsed = timer.getElapsed();

    signGroup.rotation.x += (targetRotX - signGroup.rotation.x) * alpha;
    signGroup.rotation.y += (targetRotY - signGroup.rotation.y) * alpha;
    pointerLight.position.x += (targetLightX - pointerLight.position.x) * alpha;
    pointerLight.position.y += (targetLightY - pointerLight.position.y) * alpha;
    accentLight.position.x += (targetAccentX - accentLight.position.x) * alpha;
    accentLight.position.y += (targetAccentY - accentLight.position.y) * alpha;

    smoothNormX += (pointerNormX - smoothNormX) * alpha;
    smoothNormY += (pointerNormY - smoothNormY) * alpha;

    if (!isDragging && !reducedMotionQuery.matches) {
      signGroup.position.y = Math.sin(elapsed * 1.45) * 0.022;
    }

    satelliteGroup.children.forEach((sat) => {
      const d = sat.userData.depth || 0.15;
      const base = sat.userData.basePos;
      const bob = !reducedMotionQuery.matches
        ? Math.sin(elapsed * (sat.userData.bobSpeed || 1.3) + (sat.userData.bobPhase || 0)) * (sat.userData.bobAmp || 0.04)
        : 0;
      const targetX = base.x + smoothNormX * d * 0.55;
      const targetY = base.y + smoothNormY * d * 0.45 + bob;
      sat.position.x += (targetX - sat.position.x) * alpha;
      sat.position.y += (targetY - sat.position.y) * alpha;

      if (!reducedMotionQuery.matches) {
        sat.rotation.x = sat.userData.baseRot.x + Math.sin(elapsed * 0.7 + (sat.userData.bobPhase || 0)) * 0.16;
        sat.rotation.y += (sat.userData.spinY || 0.3) * dt;
      }
    });

    renderer.render(scene, camera);
  };

  const syncLoop = () => {
    if (!stage3D) return;
    const shouldRun =
      is3DOpen &&
      !reducedMotionQuery.matches &&
      !document.hidden &&
      inView &&
      (!isAuthViewVisibleFn || isAuthViewVisibleFn());

    if (shouldRun) {
      renderer.setAnimationLoop(animate);
    } else {
      renderer.setAnimationLoop(null);
      if (is3DOpen) {
        renderOnce();
      }
    }
  };

  const updatePointerTarget = (clientX, clientY) => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = clamp((clientX - rect.left) / rect.width, 0, 1);
    const ny = clamp((clientY - rect.top) / rect.height, 0, 1);
    pointerNormX = nx - 0.5;
    pointerNormY = 0.5 - ny;
    targetLightX = pointerNormX * 3.8;
    targetLightY = pointerNormY * 1.6;
    targetAccentX = -targetLightX;
    targetAccentY = -targetLightY;
    if (!isDragging) {
      targetRotY = clamp(restRotY + pointerNormX * 0.42, -0.34, 0.28);
      targetRotX = clamp(restRotX + pointerNormY * 0.28, -0.20, 0.22);
    }
  };

  const onPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    isDragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragBaseRotX = targetRotX;
    dragBaseRotY = targetRotY;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // ignore if synthetic event
    }
  };

  const onPointerMove = (e) => {
    if (isDragging) {
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;
      targetRotY = clamp(dragBaseRotY + dx * 0.0055, -0.52, 0.52);
      // On touch, keep vertical scroll smooth by only applying small vertical tilt when mostly horizontal
      if (e.pointerType !== 'touch' || Math.abs(dx) > Math.abs(dy)) {
        targetRotX = clamp(dragBaseRotX + dy * 0.004, -0.30, 0.30);
      }
      updatePointerTarget(e.clientX, e.clientY);
      if (reducedMotionQuery.matches) {
        applyImmediateSceneState();
      }
      return;
    }

    if (e.pointerType !== 'touch' && finePointerQuery.matches) {
      updatePointerTarget(e.clientX, e.clientY);
      if (reducedMotionQuery.matches) {
        applyImmediateSceneState();
      }
    }
  };

  const onPointerUp = (e) => {
    if (!isDragging) return;
    isDragging = false;
    try {
      if (canvas.hasPointerCapture?.(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  const onPointerLeave = () => {
    if (isDragging) return;
    targetRotX = restRotX;
    targetRotY = restRotY;
    targetLightX = 0;
    targetLightY = 0.1;
    targetAccentX = 0;
    targetAccentY = -0.1;
    pointerNormX = 0;
    pointerNormY = 0;
    if (reducedMotionQuery.matches) {
      applyImmediateSceneState();
    }
  };

  const onContextLost = (e) => {
    if (stage3D?.disposing) return;
    e.preventDefault();
    close3DMode();
    showToastFn('Ngữ cảnh đồ họa 3D bị gián đoạn — đang hiển thị bản ghim 2D.', 'error');
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('webglcontextlost', onContextLost);

  let lastResizeW = initW;
  let lastResizeH = initH;
  let lastResizeDpr = Math.min(window.devicePixelRatio || 1, 2);
  let roRaf = 0;

  const handleResize = () => {
    if (!stage3D) return;
    const rect = (wrap3D.hidden ? stageEl || wrap3D : wrap3D).getBoundingClientRect();
    const w = Math.max(200, Math.round(rect.width || initW));
    const h = Math.max(200, Math.round(rect.height || initH));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w === lastResizeW && h === lastResizeH && dpr === lastResizeDpr) {
      return;
    }
    lastResizeW = w;
    lastResizeH = h;
    lastResizeDpr = dpr;
    const aspect = w / h;
    baseCamZ = computeCameraZ(aspect);
    camera.aspect = aspect;
    if (!stage3D.cameraTween?.isActive()) {
      camera.position.z = baseCamZ;
    }
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    renderOnce();
  };

  let ro = null;
  if ('ResizeObserver' in window) {
    ro = new ResizeObserver(() => {
      if (roRaf) return;
      roRaf = requestAnimationFrame(() => {
        roRaf = 0;
        handleResize();
      });
    });
    ro.observe(wrap3D);
  }

  let io = null;
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver(
      (entries) => {
        inView = entries.some((entry) => entry.isIntersecting);
        syncLoop();
      },
      { threshold: 0.01 }
    );
    io.observe(stageEl || wrap3D);
  }

  document.addEventListener('visibilitychange', syncLoop);
  reducedMotionQuery.addEventListener?.('change', syncLoop);

  wrap3D.innerHTML = '';
  wrap3D.appendChild(canvas);

  let cameraTween = null;
  if (!reducedMotionQuery.matches && gsap) {
    camera.position.set(-0.52, 0.28, baseCamZ + 0.95);
    signGroup.rotation.set(-0.06, 0.22, 0);
    cameraTween = gsap.to(camera.position, {
      x: 0,
      y: 0,
      z: baseCamZ,
      duration: 0.5,
      ease: 'power3.out',
      onUpdate: () => camera.lookAt(0, 0, 0),
    });
  } else {
    signGroup.rotation.set(restRotX, restRotY, 0);
    camera.lookAt(0, 0, 0);
  }

  stage3D = {
    disposing: false,
    renderer,
    scene,
    camera,
    envTex,
    timer,
    signGroup,
    wmMesh,
    stampGroup,
    ro,
    get roRaf() { return roRaf; },
    io,
    cameraTween,
    stampTween: null,
    renderOnce,
    syncLoop,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerLeave,
    onContextLost,
    onVisibilityOrMotion: syncLoop,
  };

  set2DBoardVisibility(false);
  handleResize();
  syncLoop();
}

async function open3DScene({ isAuto = false } = {}) {
  if (is3DBusy || is3DOpen) return false;
  const toggleBtn = document.getElementById('hero-toggle-3d');
  const wrap3D = document.getElementById('hero-3d-wrap');
  const stageEl = document.getElementById('hero-proof-stage');
  if (!toggleBtn || !wrap3D || !stageEl) return false;

  if (!hasWebGLSupport()) {
    if (!isAuto) {
      close3DMode();
      showToastFn('Trình duyệt chưa hỗ trợ WebGL 3D — đang hiển thị bản ghim 2D.', 'error');
    }
    return false;
  }

  const mountToken = ++pendingMountToken;
  is3DBusy = true;
  toggleBtn.disabled = true;
  toggleBtn.setAttribute('aria-busy', 'true');
  toggleBtn.textContent = 'Đang mở 3D...';

  try {
    if (!threePromise) {
      threePromise = import('three');
    }
    const artwork = document.getElementById('hero-sign-face');
    const [THREE] = await Promise.all([threePromise, artwork.decode()]);
    if (
      mountToken !== pendingMountToken ||
      userChose2D ||
      (isAuthViewVisibleFn && !isAuthViewVisibleFn()) ||
      (isAuto && reducedMotionQuery.matches)
    ) {
      if (mountToken === pendingMountToken) {
        set2DBoardVisibility(true);
      }
      return false;
    }
    mount3DScene(THREE, wrap3D, stageEl, artwork);
    return true;
  } catch {
    threePromise = null;
    if (mountToken === pendingMountToken) {
      close3DMode();
      if (!isAuto) {
        showToastFn('Trình duyệt chưa hỗ trợ WebGL 3D — đang hiển thị bản ghim 2D.', 'error');
      }
    }
    return false;
  } finally {
    if (mountToken === pendingMountToken) {
      is3DBusy = false;
      toggleBtn.disabled = false;
      toggleBtn.removeAttribute('aria-busy');
      if (!is3DOpen && toggleBtn.getAttribute('aria-pressed') !== 'true') {
        toggleBtn.textContent = '3D';
      }
    }
  }
}

function handleToggle3DClick() {
  if (is3DBusy) return;
  if (is3DOpen) {
    userChose2D = true;
    pendingMountToken += 1;
    close3DMode();
    return;
  }
  userChose2D = false;
  open3DScene({ isAuto: false });
}

function initWorkflowHoverSync(signal) {
  const diagram = document.getElementById('workflow-diagram');
  if (!diagram) return;


  const setActiveStep = (idx, active) => {
    const node = diagram.querySelector(`.workflow-node[data-step-index="${idx}"]`);
    if (node) node.classList.toggle('is-active', active);
  };

  document.querySelectorAll('.step-card[data-step-index]').forEach((card) => {
    const idx = card.dataset.stepIndex;
    card.addEventListener('mouseenter', () => setActiveStep(idx, true), { signal });
    card.addEventListener('mouseleave', () => setActiveStep(idx, false), { signal });
    card.addEventListener('focusin', () => setActiveStep(idx, true), { signal });
    card.addEventListener('focusout', () => setActiveStep(idx, false), { signal });
  });
}

export function initHeroPrepressCanvas(board, isAuthVisible = isAuthViewVisibleFn) {
  const canvas = document.getElementById('hero-prepress-canvas');
  if (!canvas || !board) return { syncState() {}, dispose() {} };
  const ctx = canvas.getContext('2d');
  if (!ctx) return { syncState() {}, dispose() {} };

  const bindings = new AbortController();
  const observers = [];
  let disposed = false;
  let roRaf = 0;
  let width = 0;
  let height = 0;
  let lastCanvasW = 0;
  let lastCanvasH = 0;
  let rafId = 0;
  let inView = true;
  let phase = 0.25;
  let lastTime = 0;
  const reticle = { x: 0, y: 0, alpha: 0 };

  const qx = gsap ? gsap.quickTo(reticle, 'x', { duration: 0.22, ease: 'power3.out' }) : null;
  const qy = gsap ? gsap.quickTo(reticle, 'y', { duration: 0.22, ease: 'power3.out' }) : null;
  const qa = gsap ? gsap.quickTo(reticle, 'alpha', { duration: 0.18, ease: 'power2.out' }) : null;

  const resize = () => {
    const rect = board.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width || board.clientWidth || 320));
    const h = Math.max(1, Math.round(rect.height || board.clientHeight || 236));
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const pxW = Math.round(w * dpr);
    const pxH = Math.round(h * dpr);
    width = w;
    height = h;
    if (pxW !== lastCanvasW || pxH !== lastCanvasH) {
      lastCanvasW = pxW;
      lastCanvasH = pxH;
      canvas.width = pxW;
      canvas.height = pxH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!reticle.x && !reticle.y) {
      reticle.x = w * 0.5;
      reticle.y = h * 0.5;
    }
  };

  const drawFrame = (sheenPhase) => {
    if (!width || !height) resize();
    ctx.clearRect(0, 0, width, height);

    // Cobalt + Slate prepress grid
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.085)';
    ctx.lineWidth = 1;
    const step = 28;
    ctx.beginPath();
    for (let x = step; x < width; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
    }
    for (let y = step; y < height; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();

    // Top & left prepress ruler ticks
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.26)';
    ctx.beginPath();
    for (let x = 8; x < width - 8; x += 8) {
      const len = x % 28 === 0 ? 7 : 3.5;
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, len);
    }
    for (let y = 8; y < height - 8; y += 8) {
      const len = y % 28 === 0 ? 7 : 3.5;
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(len, y + 0.5);
    }
    ctx.stroke();

    // 4 Corner registration targets
    const targets = [
      [18, 18],
      [width - 18, 18],
      [18, height - 18],
      [width - 18, height - 18],
    ];
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.34)';
    targets.forEach(([cx, cy]) => {
      ctx.beginPath();
      ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      ctx.moveTo(cx - 8, cy);
      ctx.lineTo(cx + 8, cy);
      ctx.moveTo(cx, cy - 8);
      ctx.lineTo(cx, cy + 8);
      ctx.stroke();
    });

    // Gentle Cobalt lightfield sweep
    const sweepX = ((sheenPhase % 1) * (width + 240)) - 120;
    const grad = ctx.createLinearGradient(sweepX - 90, 0, sweepX + 90, height);
    grad.addColorStop(0, 'rgba(15, 98, 254, 0)');
    grad.addColorStop(0.5, 'rgba(59, 130, 246, 0.08)');
    grad.addColorStop(1, 'rgba(15, 98, 254, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Coordinate reticle tracking pointer via gsap.quickTo
    if (reticle.alpha > 0.02) {
      const rx = clamp(reticle.x, 8, width - 8);
      const ry = clamp(reticle.y, 8, height - 8);
      ctx.save();
      ctx.globalAlpha = reticle.alpha;
      ctx.strokeStyle = 'rgba(96, 165, 250, 0.32)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(rx, 0);
      ctx.lineTo(rx, height);
      ctx.moveTo(0, ry);
      ctx.lineTo(width, ry);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = '#3B82F6';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(rx, ry, 7, 0, Math.PI * 2);
      ctx.stroke();

      const mmX = Math.round((rx / Math.max(1, width)) * 4500);
      const mmY = Math.round((ry / Math.max(1, height)) * 1800);
      const label = `${mmX}×${mmY}mm`;
      ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
      const tx = rx > width - 92 ? rx - 78 : rx + 11;
      const ty = ry < 24 ? ry + 18 : ry - 9;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
      ctx.fillRect(tx - 4, ty - 10, 72, 14);
      ctx.fillStyle = '#93C5FD';
      ctx.fillText(label, tx, ty);
      ctx.restore();
    }
  };

  const stopLoop = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastTime = 0;
  };

  const tick = (now) => {
    if (!lastTime) lastTime = now;
    const dt = Math.min(64, now - lastTime);
    lastTime = now;
    phase = (phase + dt * 0.00012) % 1;
    drawFrame(phase);
    rafId = requestAnimationFrame(tick);
  };

  const syncState = () => {
    if (disposed) return;
    const isBoardInert = board.hasAttribute('inert');
    const authOk = typeof isAuthVisible === 'function' ? isAuthVisible() : true;
    const canAnimate =
      !reducedMotionQuery.matches &&
      !document.hidden &&
      inView &&
      !isBoardInert &&
      authOk;
    if (!canAnimate) {
      stopLoop();
      if (authOk && !isBoardInert) drawFrame(0.32);
      return;
    }
    if (!rafId) {
      rafId = requestAnimationFrame(tick);
    }
  };

  board.addEventListener('pointermove', (e) => {
    if (reducedMotionQuery.matches || e.pointerType === 'touch' || !finePointerQuery.matches) return;
    const rect = board.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = e.clientX - rect.left;
    const ny = e.clientY - rect.top;
    if (qx && qy && qa) {
      qx(nx);
      qy(ny);
      qa(1);
    } else {
      reticle.x = nx;
      reticle.y = ny;
      reticle.alpha = 1;
    }
  }, {signal: bindings.signal});

  board.addEventListener('pointerleave', () => {
    if (qa) qa(0);
    else reticle.alpha = 0;
  }, {signal: bindings.signal});

  if ('MutationObserver' in window) {
    const mo = new MutationObserver(() => syncState());
    observers.push(mo);
    mo.observe(board, { attributes: true, attributeFilter: ['inert'] });
  }

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        inView = entries.some((entry) => entry.isIntersecting);
        syncState();
      },
      { threshold: 0.01 }
    );
    observers.push(io);
    io.observe(board);
  }

  if ('ResizeObserver' in window) {

    const ro = new ResizeObserver(() => {
      if (roRaf) return;
      roRaf = requestAnimationFrame(() => {
        roRaf = 0;
        if (board.hasAttribute('inert')) return;
        resize();
        if (!rafId) drawFrame(reducedMotionQuery.matches ? 0.32 : phase);
      });
    });
    observers.push(ro);
    ro.observe(board);
  }

  document.addEventListener('visibilitychange', syncState, {signal: bindings.signal});
  reducedMotionQuery.addEventListener?.('change', syncState, {signal: bindings.signal});

  resize();
  drawFrame(0.32);
  syncState();
  return {
    syncState,
    dispose() {
      disposed = true;
      bindings.abort();
      observers.forEach(observer => observer.disconnect());
      stopLoop();
      cancelAnimationFrame(roRaf);
      gsap.killTweensOf(reticle);
    },
  };
}

function teardownGsapLanding() {
  if (gsapMM) {
    gsapMM.revert();
    gsapMM = null;
  }
  document.documentElement.classList.remove('gsap-stage');
}

function setupGsapLanding() {
  teardownGsapLanding();
  if (!gsap || !ScrollTrigger || !Flip) return;
  if (isAuthViewVisibleFn && !isAuthViewVisibleFn()) return;

  gsapMM = gsap.matchMedia();
  gsapMM.add(
    {
      reduceMotion: '(prefers-reduced-motion: reduce)',
      allowMotion: '(prefers-reduced-motion: no-preference)',
    },
    (context) => {
      const { reduceMotion } = context.conditions;
      const diagram = document.getElementById('workflow-diagram');

      if (reduceMotion) {
        document.documentElement.classList.remove('gsap-stage');
        gsap.set('#auth-view [data-enter], #auth-view .bento-card, #auth-view .u424', {
          autoAlpha: 1,
          y: 0,
          clearProps: 'transform,opacity,visibility',
        });
        diagram?.classList.add('is-drawn');
        return undefined;
      }

      document.documentElement.classList.add('gsap-stage');

      // 1. Hero entrance timeline (settles within 480ms, guaranteed clearProps)
      const heroItems = gsap.utils.toArray('#auth-view .landing-hero > div:first-child [data-enter]');
      const sampleTicket = document.querySelector('#auth-view .sample-ticket');
      if (heroItems.length || sampleTicket) {
        const heroTl = gsap.timeline({
          defaults: { ease: 'power3.out' },
          onComplete: () => {
            gsap.set([...heroItems, sampleTicket].filter(Boolean), {
              clearProps: 'transform,opacity,visibility',
            });
          },
        });
        if (heroItems.length) {
          heroTl.fromTo(
            heroItems,
            { autoAlpha: 0, y: 12 },
            { autoAlpha: 1, y: 0, duration: 0.34, stagger: 0.045 },
            0
          );
        }
        if (sampleTicket) {
          heroTl.fromTo(
            sampleTicket,
            { autoAlpha: 0, y: 14 },
            { autoAlpha: 1, y: 0, duration: 0.40 },
            0.06
          );
        }
      }

      // 2. Scroll CMYK progress bar
      const progressBar = document.getElementById('scroll-cmyk-progress');
      const authView = document.getElementById('auth-view');
      if (progressBar && authView) {
        gsap.fromTo(
          progressBar,
          { scaleX: 0, transformOrigin: 'left center' },
          {
            scaleX: 1,
            ease: 'none',
            scrollTrigger: {
              trigger: authView,
              start: 'top top',
              end: 'bottom bottom',
              scrub: true,
            },
          }
        );
      }

      // 3. Workflow SVG draw + sequential node highlight
      if (diagram) {
        const drawLines = diagram.querySelectorAll('.flow-draw-line');
        const nodes = diagram.querySelectorAll('.workflow-node[data-step-index]');
        const wfTl = gsap.timeline({
          scrollTrigger: {
            trigger: diagram,
            start: 'top 86%',
            once: true,
          },
          onComplete: () => diagram.classList.add('is-drawn'),
        });
        if (drawLines.length) {
          wfTl.to(drawLines, {
            strokeDashoffset: 0,
            duration: 0.40,
            stagger: 0.12,
            ease: 'power2.out',
          });
        }
        if (nodes.length) {
          wfTl.fromTo(
            nodes,
            { y: 8, autoAlpha: 0.65 },
            {
              y: 0,
              autoAlpha: 1,
              duration: 0.26,
              stagger: 0.09,
              ease: 'power2.out',
              clearProps: 'transform,opacity,visibility',
            },
            0.05
          );
        }
      }

      // 4. Batched scroll reveals (once: true, never leave scrolled/jumped sections hidden)
      const batchTargets = gsap.utils.toArray(
        '#auth-view .section-head[data-enter], #auth-view .bento-card, #auth-view .compare-card, #auth-view .step-card, #auth-view .security-item, #auth-view .pricing-card, #auth-view .u424'
      );
      if (batchTargets.length) {
        const revealedSet = new WeakSet();
        const revealBatch = (batch) => {
          const fresh = batch.filter((el) => !revealedSet.has(el));
          if (!fresh.length) return;
          fresh.forEach((el) => revealedSet.add(el));
          gsap.to(fresh, {
            autoAlpha: 1,
            y: 0,
            duration: 0.32,
            stagger: 0.04,
            ease: 'power2.out',
            overwrite: 'auto',
            onComplete: () => {
              gsap.set(fresh, { clearProps: 'transform,opacity,visibility' });
            },
          });
        };
        const revealVisibleOrPassed = () => {
          const vh = window.innerHeight || 800;
          const due = batchTargets.filter((el) => {
            if (revealedSet.has(el)) return false;
            const rect = el.getBoundingClientRect();
            return rect.height > 0 && rect.top <= vh * 0.98;
          });
          if (due.length) revealBatch(due);
        };
        gsap.set(batchTargets, { autoAlpha: 0, y: 12 });
        ScrollTrigger.batch(batchTargets, {
          start: 'top 96%',
          once: true,
          onEnter: revealBatch,
          onEnterBack: revealBatch,
        });
        const onScrollCatchup = () => revealVisibleOrPassed();
        window.addEventListener('scroll', onScrollCatchup, { passive: true });
        window.addEventListener('hashchange', onScrollCatchup, { passive: true });
        revealVisibleOrPassed();
        context.add(() => {
          window.removeEventListener('scroll', onScrollCatchup);
          window.removeEventListener('hashchange', onScrollCatchup);
        });
      }

      return () => {
        document.documentElement.classList.remove('gsap-stage');
      };
    }
  );

  ScrollTrigger.refresh();
}

export function exit3DFor2DPins() {
  userChose2D = true;
  pendingMountToken += 1;
  if (is3DOpen || stage3D || is3DBusy) {
    close3DMode();
    return true;
  }
  return false;
}

export function initLandingStage({ isAuthViewVisible, showToast } = {}) {
  if (typeof isAuthViewVisible === 'function') {
    isAuthViewVisibleFn = isAuthViewVisible;
  }
  if (typeof showToast === 'function') {
    showToastFn = showToast;
  }

  const toggleBtn = document.getElementById('hero-toggle-3d');
  if (toggleBtn && !toggleBtn.dataset.bound3d) {
    toggleBtn.dataset.bound3d = '1';
    toggleBtn.addEventListener('click', handleToggle3DClick);
  }

  const bindings = new AbortController();
  initWorkflowHoverSync(bindings.signal);

  const hasGsap = Boolean(gsap && ScrollTrigger && Flip);
  if (hasGsap && isAuthViewVisibleFn()) {
    setupGsapLanding();
  }

  if (shouldAutoMount3D()) {
    open3DScene({ isAuto: true });
  }

  return {
    hasGsap,
    dispose() {
      bindings.abort();
      toggleBtn?.removeEventListener('click', handleToggle3DClick);
      if (toggleBtn) delete toggleBtn.dataset.bound3d;
      syncLandingStage(false);
      isAuthViewVisibleFn = () => false;
      showToastFn = () => {};
    },
  };
}

export function syncLandingStage(authVisible) {
  if (!authVisible) {
    pendingMountToken += 1;
    if (is3DOpen || stage3D || is3DBusy) {
      close3DMode();
    }
    teardownGsapLanding();
    return;
  }

  if (gsap && ScrollTrigger && Flip) {
    if (!gsapMM) {
      setupGsapLanding();
    } else {
      ScrollTrigger.refresh();
    }
  }
  if (shouldAutoMount3D()) {
    open3DScene({ isAuto: true });
  }
  stage3D?.syncLoop?.();
}

export function notifyProofState({ wmOn, approved } = {}) {
  const prevApproved = proofState.approved;
  if (typeof wmOn === 'boolean') proofState.wmOn = wmOn;
  if (typeof approved === 'boolean') proofState.approved = approved;

  const miniQr = document.getElementById('hero-mini-qr');
  if (miniQr) {
    miniQr.hidden = !proofState.approved;
    if (proofState.approved && !prevApproved && gsap && !reducedMotionQuery.matches) {
      gsap.fromTo(
        miniQr,
        { y: 8, autoAlpha: 0 },
        { y: 0, autoAlpha: 1, duration: 0.24, ease: 'power2.out', clearProps: 'transform,opacity,visibility' }
      );
    }
  }

  if (!stage3D) return;
  stage3D.wmMesh.visible = proofState.wmOn;
  stage3D.stampGroup.visible = proofState.approved;

  if (proofState.approved && !prevApproved && !reducedMotionQuery.matches && gsap) {
    stage3D.stampTween?.kill();
    stage3D.stampTween = gsap.fromTo(
      stage3D.stampGroup.scale,
      { x: 1.35, y: 1.35, z: 1.35 },
      { x: 1, y: 1, z: 1, duration: 0.24, ease: 'back.out(1.7)' }
    );
  }

  if (reducedMotionQuery.matches || !stage3D.renderer.xr?.isPresenting) {
    stage3D.renderOnce();
  }
}

export function animatePriceSwap(activeBtn, priceEl) {
  const tabsWrap = document.getElementById('landing-price-tabs');
  const useLucianThumb = Boolean(tabsWrap?.classList.contains('u416-ready'));
  const indicator = !useLucianThumb ? (tabsWrap?.querySelector('.tab-flip-indicator') || null) : null;
  const buttons = tabsWrap ? Array.from(tabsWrap.querySelectorAll('[data-lp-term]')) : [];

  if (indicator && activeBtn && gsap && Flip && !reducedMotionQuery.matches) {
    const state = Flip.getState(indicator);
    buttons.forEach((b) => b.classList.toggle('active', b === activeBtn));
    activeBtn.appendChild(indicator);
    Flip.from(state, {
      duration: 0.22,
      ease: 'power3.out',
      onComplete: () => gsap.set(indicator, { clearProps: 'transform' }),
    });
  } else if (activeBtn) {
    buttons.forEach((b) => b.classList.toggle('active', b === activeBtn));
    if (indicator && indicator.parentElement !== activeBtn) {
      activeBtn.appendChild(indicator);
    }
  }

  if (priceEl) {
    if (gsap && !reducedMotionQuery.matches) {
      gsap.fromTo(
        priceEl,
        { y: 6, autoAlpha: 0 },
        {
          y: 0,
          autoAlpha: 1,
          duration: 0.2,
          ease: 'power2.out',
          overwrite: true,
          clearProps: 'transform,opacity,visibility',
        }
      );
    } else if (!reducedMotionQuery.matches) {
      priceEl.classList.remove('is-swapping');
      void priceEl.offsetWidth;
      priceEl.classList.add('is-swapping');
    }
  }
}

export const animatePricingTerm = animatePriceSwap;
