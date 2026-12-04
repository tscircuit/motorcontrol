import * as THREE from "three";
import { OrbitControls } from "./vendor/three/OrbitControls.js";
import { STLLoader } from "./vendor/three/STLLoader.js";

const stage = document.getElementById("model");
const status = document.getElementById("viewer-status");
const viewControls = document.querySelector("fieldset");
const views = [...viewControls.querySelectorAll('input[name="view"]')];
const initialView = views.find((input) => input.value === location.hash.slice(1));
if (initialView) initialView.checked = true;
viewControls.addEventListener("change", (event) => {
  history.replaceState(null, "", "#" + event.target.value);
});

async function stencilTexture(url) {
  const artwork = new Image();
  artwork.src = url;
  await artwork.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 2048;
  const context = canvas.getContext("2d");
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(artwork, 0, 0, canvas.width, canvas.height);
  return new THREE.CanvasTexture(canvas);
}

function capScrews() {
  const metal = new THREE.MeshStandardMaterial({ color: 0x697178, metalness: 0.5, roughness: 0.43 });
  const circle = (radius) => new THREE.Shape().absarc(0, 0, radius, 0, Math.PI * 2, false);
  const head = circle(2.75);
  const hex = new THREE.Path();
  for (let i = 0; i < 6; i++) {
    const theta = i * Math.PI / 3;
    const radius = 1.25 / Math.cos(Math.PI / 6);
    const x = radius * Math.cos(theta), y = radius * Math.sin(theta);
    if (i === 0) hex.moveTo(x, y);
    else hex.lineTo(x, y);
  }
  hex.closePath();
  head.holes.push(hex);
  // Only the part of the nominal M3 screw inside this enclosure is shown.
  const screw = new THREE.Group();
  for (const [outline, bottom, height] of [[circle(1.5), 0, 8.6], [circle(2.75), 8.6, 1.6], [head, 10.2, 1.4]]) {
    const geometry = new THREE.ExtrudeGeometry(outline, { depth: height, bevelEnabled: false, curveSegments: 32 });
    const mesh = new THREE.Mesh(geometry, metal);
    mesh.position.z = bottom;
    screw.add(mesh);
  }
  const hardware = new THREE.Group();
  for (const x of [-15.5, 15.5]) for (const y of [-15.5, 15.5]) {
    const copy = screw.clone();
    copy.position.set(x, y, 0);
    hardware.add(copy);
  }
  return hardware;
}

async function preview() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.domElement.setAttribute("role", "img");
  renderer.domElement.setAttribute("aria-label", "Rotatable NEMA17 enclosure CAD assembly");
  const scene = new THREE.Scene();
  const dark = new THREE.MeshStandardMaterial({ color: 0x32373b, roughness: 0.7 });
  const ivory = new THREE.MeshStandardMaterial({ color: 0xf7f7f4, roughness: 0.8 });
  const loader = new STLLoader();
  const loadMesh = async (url, material) => new THREE.Mesh(await loader.loadAsync(url), material);
  const [tray, body, inlay, face, texture] = await Promise.all([
    loadMesh(stage.dataset.tray, dark), loadMesh(stage.dataset.body, dark),
    loadMesh(stage.dataset.inlay, ivory), loadMesh(stage.dataset.face, dark),
    stencilTexture(stage.dataset.artwork),
  ]);
  // The stencil page and the CAD share the envelope centre. Alpha testing the
  // black face lets the camera see the real white spacer mesh below each mark.
  const engraved = dark.clone();
  engraved.alphaMap = texture;
  engraved.alphaTest = 0.5;
  const vertices = face.geometry.getAttribute("position");
  face.geometry.computeBoundingBox();
  const bounds = face.geometry.boundingBox;
  const size = bounds.getSize(new THREE.Vector3());
  const uv = new Float32Array(vertices.count * 2);
  for (let i = 0; i < vertices.count; i++) {
    uv[i * 2] = (vertices.getX(i) - bounds.min.x) / size.x;
    uv[i * 2 + 1] = (vertices.getY(i) - bounds.min.y) / size.y;
  }
  face.geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  const spacer = new THREE.Group();
  spacer.add(body, inlay);
  const screws = capScrews();
  scene.add(tray, spacer, face, screws);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x87949b, 2.0));
  const light = new THREE.DirectionalLight(0xffffff, 2.3);
  light.position.set(-48, 25, 86);
  scene.add(light);
  const fill = new THREE.DirectionalLight(0xe2ebff, 0.85);
  fill.position.set(65, -52, 26);
  scene.add(fill);

  const camera = new THREE.OrthographicCamera(-40, 40, 40, -40, 0.1, 500);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.minZoom = 0.65;
  controls.maxZoom = 5;
  const render = () => renderer.render(scene, camera);
  controls.addEventListener("change", render);
  let frameHeight;

  function resize() {
    const width = stage.clientWidth, height = stage.clientHeight;
    const aspect = width / height;
    camera.top = frameHeight / 2;
    camera.bottom = -camera.top;
    camera.right = camera.top * aspect;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    render();
  }

  function showView() {
    const view = document.querySelector('input[name="view"]:checked').value;
    const separated = view === "exploded";
    face.position.z = separated ? 39 : 0;
    spacer.position.z = separated ? 16 : 0;
    face.material = view === "engraved" ? engraved : dark;
    screws.visible = !separated;
    const bounds = new THREE.Box3().setFromObject(face).expandByObject(spacer).expandByObject(tray);
    bounds.getCenter(controls.target);
    const direction = view === "engraved" ? [8, -30, 115] : [74, 95, separated ? 62 : 78];
    camera.position.copy(controls.target).add(new THREE.Vector3(...direction));
    camera.zoom = 1;
    camera.lookAt(controls.target);
    camera.updateMatrixWorld();
    // Frame the actual model vertices, including the separated screw seats.
    let halfWidth = 0, halfHeight = 0;
    const point = new THREE.Vector3();
    for (const mesh of [tray, body, inlay, face]) {
      const positions = mesh.geometry.getAttribute("position");
      for (let i = 0; i < positions.count; i++) {
        point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
        halfWidth = Math.max(halfWidth, Math.abs(point.x));
        halfHeight = Math.max(halfHeight, Math.abs(point.y));
      }
    }
    frameHeight = 2.25 * Math.max(halfHeight, halfWidth * stage.clientHeight / stage.clientWidth);
    controls.update();
    resize();
  }

  stage.append(renderer.domElement);
  showView();
  stage.classList.add("ready");
  status.textContent = "Drag to rotate · Scroll or pinch to zoom · Engraving is simulated";
  viewControls.addEventListener("change", showView);
  new ResizeObserver(showView).observe(stage);
}

preview().catch((error) => {
  status.textContent = "Static CAD views · Engraving is simulated";
  console.error(error);
});
