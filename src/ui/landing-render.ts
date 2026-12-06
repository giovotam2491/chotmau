import * as THREE from 'three';
import { createRoundedRectPath, createStudioEnvironmentTexture, makeCanvas } from './landing-assets';

export function mountProofScene(host: HTMLElement, image: HTMLImageElement, kind: 'round' | 'tea' | 'sign', watermark: string) {
  const width = kind === 'tea' ? 1.45 : kind === 'round' ? 2.2 : 4.5;
  const height = width * image.naturalHeight / image.naturalWidth;
  const depth = kind === 'tea' ? 0.65 : 0.12;
  const round = kind === 'round';
  const outline = round ? new THREE.Shape() : createRoundedRectPath(THREE, width + 0.07, height + 0.07, 0.045);
  if (round) outline.absarc(0, 0, width / 2 + 0.035, 0, 2 * Math.PI, false);
  const print = makeCanvas(image.naturalWidth, image.naturalHeight);
  print.ctx.drawImage(image, 0, 0);
  if (watermark) {
    print.ctx.save();
    print.ctx.translate(print.canvas.width / 2, print.canvas.height * 0.7);
    print.ctx.rotate(-0.16);
    print.ctx.font = 'bold ' + Math.round(print.canvas.width / 38) + 'px sans-serif';
    print.ctx.textAlign = 'center';
    print.ctx.fillStyle = 'rgba(100,100,100,.35)';
    print.ctx.fillText(watermark, 0, 0, print.canvas.width * 0.85);
    print.ctx.restore();
  }
  const renderer = new THREE.WebGLRenderer({alpha:true, antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.domElement.setAttribute('aria-hidden','true');
  const scene = new THREE.Scene();
  const environment = createStudioEnvironmentTexture(THREE);
  scene.environment = environment;
  const camera = new THREE.PerspectiveCamera(34,1,0.1,40);
  const model = new THREE.Group();
  const casing = new THREE.ExtrudeGeometry(outline, {depth, bevelEnabled:false, curveSegments:48});
  casing.translate(0,0,-depth);
  const casingMaterial = new THREE.MeshStandardMaterial({color:kind === 'tea' ? 0x37574b : 0x9ba5a6, metalness:kind === 'tea' ? 0.05 : 0.74, roughness:0.35});
  model.add(new THREE.Mesh(casing, casingMaterial));
  const texture = new THREE.CanvasTexture(print.canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const face = round ? new THREE.CircleGeometry(width / 2,96) : new THREE.PlaneGeometry(width,height);
  const ink = new THREE.MeshBasicMaterial({map:texture, toneMapped:false});
  const artwork = new THREE.Mesh(face,ink);
  artwork.position.z = 0.003;
  model.add(artwork);
  scene.add(model, new THREE.HemisphereLight(0xffffff,0x68726e,2));
  host.appendChild(renderer.domElement);
  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w,h,false);
    camera.aspect = w/h;
    camera.position.z = Math.max(height/0.76,width/(camera.aspect*0.84)) / (2*Math.tan(THREE.MathUtils.degToRad(17))) + depth;
    camera.updateProjectionMatrix();
    renderer.render(scene,camera);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();
  return {
    rotate(angle: number) {
      model.rotation.set(THREE.MathUtils.degToRad(5),THREE.MathUtils.degToRad(angle),0);
      renderer.render(scene,camera);
    },
    dispose() {
      observer.disconnect();
      casing.dispose(); casingMaterial.dispose(); face.dispose(); ink.dispose();
      texture.dispose(); environment.dispose(); renderer.dispose(); renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
