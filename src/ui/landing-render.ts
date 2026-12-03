import { gsap } from 'gsap';
import { clamp, reducedMotionQuery, finePointerQuery } from './landing-motion';
import { makeCanvas, createStudioEnvironmentTexture, createBrushedMetalMaps, createWatermarkTexture, createApprovedStampTexture, createRoundedRectPath } from './landing-assets';
export function mount3DScene(THREE: typeof import('three'), wrap3D: HTMLElement, stageEl: HTMLElement, artwork: HTMLImageElement, hooks: {
 proofState: {wmOn:boolean; approved:boolean}; isOpen():boolean; isVisible():boolean; close():void; toast(message:string, type:string):void;
}) {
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
  const computeCameraZ = (aspect: number) => {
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
  wmMesh.visible = Boolean(hooks.proofState.wmOn);
  signGroup.add(wmMesh);

  // 6. 3D Extruded Approval Stamp Group ("ĐÃ DUYỆT IN")
  const stampGroup = new THREE.Group();
  stampGroup.position.set(1.48, 0.52, 0.148);
  stampGroup.rotation.z = -0.12;
  stampGroup.visible = Boolean(hooks.proofState.approved);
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

  const registerSatellite = (obj: import('three').Object3D, pos: number[], rot: number[], opts: {depth:number; spinY:number; bobSpeed:number; bobAmp:number; bobPhase:number}) => {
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
    if (stage.disposing) return;
    const shouldRun =
      hooks.isOpen() &&
      !reducedMotionQuery.matches &&
      !document.hidden &&
      inView &&
      hooks.isVisible();

    if (shouldRun) {
      renderer.setAnimationLoop(animate);
    } else {
      renderer.setAnimationLoop(null);
      if (hooks.isOpen()) {
        renderOnce();
      }
    }
  };

  const updatePointerTarget = (clientX: number, clientY: number) => {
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

  const onPointerDown = (e: PointerEvent) => {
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

  const onPointerMove = (e: PointerEvent) => {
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

  const onPointerUp = (e: PointerEvent) => {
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

  const onContextLost = (e: Event) => {
    if (stage.disposing) return;
    e.preventDefault();
    hooks.close();
    hooks.toast('Ngữ cảnh đồ họa 3D bị gián đoạn — đang hiển thị bản ghim 2D.', 'error');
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
    if (stage.disposing) return;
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
    if (!stage.cameraTween?.isActive()) {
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

  const stage = {
    handleResize,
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
    stampTween: null as gsap.core.Tween | null,
    renderOnce,
    syncLoop,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerLeave,
    onContextLost,
    onVisibilityOrMotion: syncLoop,
  };

  return stage;
}
