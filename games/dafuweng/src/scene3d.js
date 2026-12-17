/* 大富翁 3D 棋盘：低多边形人物与建筑。只负责表现，不参与掷骰、购买或结算。 */
import * as THREE from '../vendor/three.module.min.js';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';

const N = 28;
const CELL = 1;
const HALF = 3.5;
const COLORS = [0xe2564a, 0x4f8ef7, 0xf2b544];
const GROUPS = [0x8d6e63, 0x4fa8c7, 0xd85c8b, 0xd99533, 0xd9655c, 0xd4b33f, 0x3b9c91];
const _v = new THREE.Vector3();

function groupColor(price) {
  if (price <= 60) return GROUPS[0];
  if (price <= 120) return GROUPS[1];
  if (price <= 180) return GROUPS[2];
  if (price <= 220) return GROUPS[3];
  if (price <= 260) return GROUPS[4];
  if (price <= 300) return GROUPS[5];
  return GROUPS[6];
}

function cellPosition(index) {
  let r, c;
  if (index <= 7) { r = 7; c = 7 - index; }
  else if (index <= 14) { r = 7 - (index - 7); c = 0; }
  else if (index <= 21) { r = 0; c = index - 14; }
  else { r = index - 21; c = 7; }
  return { x: c - HALF, z: r - HALF };
}

function standard(color, options) {
  return new THREE.MeshStandardMaterial(Object.assign({
    color, roughness: 0.76, metalness: 0.04, flatShading: true,
  }, options || {}));
}

function mesh(geometry, material, parent, x, y, z) {
  const node = new THREE.Mesh(geometry, material);
  node.position.set(x || 0, y || 0, z || 0);
  node.castShadow = true;
  node.receiveShadow = true;
  if (parent) parent.add(node);
  return node;
}

function box(parent, material, w, h, d, x, y, z) {
  return mesh(new THREE.BoxGeometry(w, h, d), material, parent, x, y, z);
}

function dampAngle(current, target, lambda, dt) {
  let delta = (target - current) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return current + delta * (1 - Math.exp(-lambda * dt));
}

function disposeGroup(group) {
  const materials = new Set();
  group.traverse((node) => {
    if (node.geometry) node.geometry.dispose();
    if (node.material) {
      const list = Array.isArray(node.material) ? node.material : [node.material];
      list.forEach((m) => materials.add(m));
    }
  });
  materials.forEach((m) => m.dispose());
}

function createCharacter(index) {
  const root = new THREE.Group();
  const model = new THREE.Group();
  root.add(model);
  const cloth = standard(COLORS[index]);
  const dark = standard(0x172536);
  const skin = standard(index === 1 ? 0xe8b18c : index === 2 ? 0xf0c49b : 0xd99a72);
  const white = standard(0xf4f0df);
  const hair = standard(index === 1 ? 0x263241 : 0x39251f);

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.29, 20),
    new THREE.MeshBasicMaterial({ color: 0x02080d, transparent: true, opacity: 0.32, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.012;
  root.add(shadow);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.29, 0.35, 28),
    new THREE.MeshBasicMaterial({ color: 0xffdc82, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.018;
  ring.visible = false;
  root.add(ring);

  const body = mesh(new THREE.CylinderGeometry(0.14, 0.19, 0.34, 8), cloth, model, 0, 0.43, 0);
  body.name = 'body';
  box(model, white, 0.10, 0.16, 0.025, 0, 0.46, 0.158);
  mesh(new THREE.SphereGeometry(0.155, 12, 9), skin, model, 0, 0.72, 0.015);
  const hairCap = mesh(new THREE.SphereGeometry(0.16, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.52), hair, model, 0, 0.755, 0.005);
  hairCap.scale.set(1.02, 0.72, 1.02);

  // 眼睛朝向棋盘中央；root 的旋转由所在边决定。
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x17202a });
  [-0.052, 0.052].forEach((x) => mesh(new THREE.SphereGeometry(0.017, 6, 5), eyeMat, model, x, 0.73, 0.151));

  const limbs = {};
  [-1, 1].forEach((side) => {
    const prefix = side < 0 ? 'L' : 'R';

    // 手臂以肩为枢轴，肘部再带动前臂，摆臂时不会像一根直棍。
    const arm = new THREE.Group();
    arm.name = `arm${prefix}`;
    arm.position.set(side * 0.18, 0.56, 0);
    model.add(arm);
    mesh(new THREE.CylinderGeometry(0.038, 0.042, 0.15, 6), cloth, arm, 0, -0.07, 0);
    const elbow = new THREE.Group();
    elbow.name = `elbow${prefix}`;
    elbow.position.y = -0.135;
    arm.add(elbow);
    mesh(new THREE.CylinderGeometry(0.033, 0.037, 0.12, 6), cloth, elbow, 0, -0.055, 0);
    mesh(new THREE.SphereGeometry(0.045, 7, 5), skin, elbow, 0, -0.125, 0);
    limbs[`arm${prefix}`] = arm;
    limbs[`elbow${prefix}`] = elbow;

    // 髋部带动大腿，膝盖单独弯曲；脚部放在小腿末端，避免穿地。
    const leg = new THREE.Group();
    leg.name = `leg${prefix}`;
    leg.position.set(side * 0.085, 0.30, 0);
    model.add(leg);
    mesh(new THREE.CylinderGeometry(0.047, 0.052, 0.155, 6), dark, leg, 0, -0.07, 0);
    const knee = new THREE.Group();
    knee.name = `knee${prefix}`;
    knee.position.y = -0.14;
    leg.add(knee);
    mesh(new THREE.CylinderGeometry(0.041, 0.046, 0.135, 6), dark, knee, 0, -0.06, 0);
    const foot = box(knee, dark, 0.105, 0.07, 0.17, 0, -0.135, 0.035);
    foot.name = `foot${prefix}`;
    limbs[`leg${prefix}`] = leg;
    limbs[`knee${prefix}`] = knee;
    limbs[`foot${prefix}`] = foot;
  });

  if (index === 0) {
    // 红色玩家的金色小礼帽。
    mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.035, 12), dark, model, 0, 0.875, 0);
    mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.12, 10), dark, model, 0, 0.945, 0);
    const band = mesh(new THREE.CylinderGeometry(0.097, 0.097, 0.026, 10), standard(0xe9c46a), model, 0, 0.905, 0);
    band.castShadow = false;
  } else if (index === 1) {
    // 蓝色玩家的鸭舌帽。
    mesh(new THREE.SphereGeometry(0.162, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.48), cloth, model, 0, 0.79, 0);
    box(model, cloth, 0.19, 0.025, 0.13, 0, 0.79, 0.13);
  } else {
    // 黄色玩家的双发髻，便于与另外两个角色区分。
    [-1, 1].forEach((side) => mesh(new THREE.SphereGeometry(0.065, 8, 6), hair, model, side * 0.14, 0.80, -0.025));
    box(model, standard(0xe9c46a), 0.05, 0.025, 0.025, -0.14, 0.86, -0.02);
  }

  root.userData.limbs = limbs;
  root.userData.model = model;
  root.userData.ring = ring;
  root.userData.target = new THREE.Vector3();
  root.userData.walkPhase = index * Math.PI * 0.67;
  root.userData.walkBlend = 0;
  root.userData.walkDistance = 0;
  root.userData.moving = false;
  root.userData.heading = root.rotation.y;
  return root;
}

function createBuilding(cell, index) {
  const root = new THREE.Group();
  const price = cell.price || 60;
  const group = groupColor(price);
  const wall = standard(index % 3 === 0 ? 0xd8cfba : index % 3 === 1 ? 0xc4d4d8 : 0xd7dfe2);
  const trim = standard(0xf2e8d2);
  const roofMat = standard(group, { roughness: 0.66 });
  const ownerMat = standard(group, { roughness: 0.58, metalness: 0.08 });
  const glass = standard(0x173d55, { roughness: 0.24, metalness: 0.28, emissive: 0x0a3046, emissiveIntensity: 0.42 });
  const door = standard(0x49352a);
  const dark = standard(0x263746, { roughness: 0.8, metalness: 0.08 });
  const brass = standard(0xd6b25f, { roughness: 0.36, metalness: 0.48 });
  const awning = standard(index % 2 ? 0xf0dfbd : 0xd86658);

  // 所有建筑都沿地块外边布置，给前景人物留出空间。
  root.userData.price = price;
  root.userData.index = index;
  root.userData.group = group;
  root.userData.ownerId = undefined;

  if (price <= 120) {
    const bodyH = 0.30;
    const top = 0.08 + bodyH;
    box(root, wall, 0.52, bodyH, 0.38, 0, 0.08 + bodyH / 2, -0.07);
    box(root, trim, 0.58, 0.055, 0.44, 0, 0.105, -0.07);

    // 双坡屋顶：用三棱柱替代四棱锥，更像住宅而不是帐篷。
    const roofShape = new THREE.Shape();
    roofShape.moveTo(-0.32, 0);
    roofShape.lineTo(0.32, 0);
    roofShape.lineTo(0, 0.235);
    roofShape.closePath();
    const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 0.46, bevelEnabled: false, steps: 1 });
    roofGeo.translate(0, 0, -0.23);
    const roof = mesh(roofGeo, roofMat, root, 0, top, -0.07);
    roof.castShadow = true;
    box(root, dark, 0.075, 0.20, 0.075, 0.17, top + 0.18, -0.13);
    box(root, trim, 0.095, 0.035, 0.095, 0.17, top + 0.285, -0.13);

    // 门、门把手、台阶与两侧百叶窗。
    box(root, door, 0.105, 0.185, 0.028, 0, 0.18, 0.133);
    mesh(new THREE.SphereGeometry(0.012, 6, 5), brass, root, 0.034, 0.18, 0.153);
    box(root, trim, 0.15, 0.025, 0.10, 0, 0.09, 0.17);
    [-0.175, 0.175].forEach((x) => {
      box(root, glass, 0.095, 0.095, 0.026, x, 0.245, 0.128);
      box(root, trim, 0.12, 0.018, 0.035, x, 0.303, 0.135);
      box(root, trim, 0.12, 0.018, 0.035, x, 0.187, 0.135);
      [-1, 1].forEach((side) => box(root, roofMat, 0.025, 0.11, 0.025, x + side * 0.066, 0.245, 0.137));
    });

    // 小花箱与灌木，增加生活气息。
    [-0.175, 0.175].forEach((x) => {
      box(root, door, 0.12, 0.035, 0.055, x, 0.175, 0.158);
      mesh(new THREE.IcosahedronGeometry(0.042, 0), standard(0x4d8a62), root, x - 0.025, 0.208, 0.16);
      mesh(new THREE.IcosahedronGeometry(0.034, 0), standard(0x6aa575), root, x + 0.025, 0.202, 0.16);
    });
  } else if (price <= 220) {
    const bodyH = 0.46;
    const top = 0.08 + bodyH;
    box(root, wall, 0.56, bodyH, 0.42, 0, 0.08 + bodyH / 2, -0.06);
    box(root, trim, 0.60, 0.06, 0.46, 0, 0.11, -0.06);
    box(root, trim, 0.59, 0.035, 0.45, 0, 0.34, -0.06);
    box(root, roofMat, 0.61, 0.085, 0.47, 0, top + 0.04, -0.06);
    box(root, dark, 0.50, 0.055, 0.36, 0, top + 0.105, -0.07);

    // 一层整面橱窗与双开玻璃门，二层为住宅窗。
    [-0.185, 0.185].forEach((x) => {
      box(root, glass, 0.145, 0.17, 0.028, x, 0.225, 0.158);
      box(root, trim, 0.165, 0.022, 0.04, x, 0.32, 0.166);
      box(root, brass, 0.17, 0.018, 0.035, x, 0.137, 0.168);
    });
    box(root, door, 0.125, 0.205, 0.03, 0, 0.19, 0.16);
    box(root, glass, 0.085, 0.12, 0.032, 0, 0.225, 0.178);
    box(root, brass, 0.018, 0.055, 0.018, 0.042, 0.17, 0.183);
    [-0.18, 0, 0.18].forEach((x) => {
      box(root, glass, 0.105, 0.105, 0.026, x, 0.425, 0.158);
      box(root, trim, 0.125, 0.018, 0.035, x, 0.485, 0.166);
    });

    // 条纹遮阳篷，每一条都是独立几何，最后会按材质合并。
    for (let i = 0; i < 7; i++) {
      const x = -0.255 + i * 0.085;
      box(root, i % 2 ? trim : awning, 0.083, 0.035, 0.19, x, 0.335, 0.205).rotation.x = -0.20;
      box(root, i % 2 ? trim : awning, 0.083, 0.065, 0.025, x, 0.302, 0.294);
    }

    // 屋顶招牌与空调外机。
    box(root, dark, 0.30, 0.105, 0.035, 0, top + 0.19, 0.10);
    box(root, brass, 0.22, 0.018, 0.04, 0, top + 0.19, 0.122);
    box(root, trim, 0.16, 0.08, 0.14, 0.18, top + 0.17, -0.12);
  } else {
    const bodyH = price >= 300 ? 0.76 : 0.60;
    const top = 0.08 + bodyH;
    box(root, wall, 0.50, bodyH, 0.40, 0, 0.08 + bodyH / 2, -0.07);
    box(root, dark, 0.40, bodyH - 0.10, 0.026, 0, 0.12 + bodyH / 2, 0.137);

    // 幕墙竖向金属分格与每层横向腰线。
    const cols = [-0.16, -0.053, 0.053, 0.16];
    cols.forEach((x) => box(root, glass, 0.085, bodyH * 0.72, 0.03, x, 0.13 + bodyH * 0.49, 0.153));
    const rows = price >= 300 ? 5 : 4;
    for (let row = 0; row <= rows; row++) {
      const y = 0.17 + row * ((bodyH - 0.15) / rows);
      box(root, trim, 0.53, 0.022, 0.045, 0, y, 0.15);
    }
    [-0.245, 0.245].forEach((x) => box(root, trim, 0.028, bodyH, 0.05, x, 0.08 + bodyH / 2, 0.13));

    // 入口、雨棚与台阶。
    box(root, door, 0.14, 0.20, 0.035, 0, 0.18, 0.165);
    box(root, glass, 0.10, 0.13, 0.04, 0, 0.215, 0.185);
    box(root, ownerMat, 0.30, 0.045, 0.22, 0, 0.30, 0.225);
    [-0.115, 0.115].forEach((x) => mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.20, 6), brass, root, x, 0.18, 0.30));
    box(root, trim, 0.32, 0.025, 0.16, 0, 0.09, 0.20);

    // 屋顶檐口、机房、天线和航空障碍灯。
    box(root, roofMat, 0.56, 0.085, 0.46, 0, top + 0.04, -0.07);
    box(root, dark, 0.23, 0.14, 0.20, 0.08, top + 0.15, -0.08);
    box(root, trim, 0.25, 0.025, 0.22, 0.08, top + 0.23, -0.08);
    mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.25, 6), trim, root, -0.16, top + 0.20, -0.08);
    mesh(new THREE.SphereGeometry(0.025, 6, 5), standard(0xff7766, { emissive: 0xaa2211, emissiveIntensity: 0.8 }), root, -0.16, top + 0.335, -0.08);
    if (price >= 300) {
      box(root, dark, 0.12, 0.07, 0.10, -0.10, top + 0.12, 0.04);
      for (let i = 0; i < 3; i++) box(root, trim, 0.10, 0.008, 0.012, -0.10, top + 0.10 + i * 0.018, 0.096);
    }
  }

  // 产权底座与小旗独立于静态合并，购买后按玩家颜色刷新。
  const base = box(root, ownerMat, 0.68, 0.055, 0.56, 0, 0.055, -0.03);
  base.castShadow = false;
  const flagPole = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.34, 6), brass, root, -0.28, 0.43, 0.20);
  flagPole.castShadow = false;
  const flag = new THREE.Group();
  flag.position.set(-0.19, 0.53, 0.20);
  const flagCloth = box(flag, ownerMat, 0.19, 0.11, 0.018, 0, 0, 0);
  flagCloth.castShadow = false;
  flag.visible = false;
  root.add(flag);
  root.userData.base = base;
  root.userData.ownerMat = ownerMat;
  root.userData.roofMat = roofMat;
  root.userData.trimMat = trim;
  root.userData.flag = flag;

  mergeBuildingDetails(root, [base, flag]);
  return root;
}

function mergeBuildingDetails(root, ownedNodes) {
  // 按材质合并静态 mesh，保留阴影与拾取层级，显著降低每栋建筑的 draw call。
  const keep = new Set([ownedNodes].flat());
  const buckets = new Map();
  root.updateMatrixWorld(true);
  root.children.slice().forEach((child) => {
    if (!child.isMesh || keep.has(child)) return;
    const material = child.material;
    if (Array.isArray(material)) return;
    const key = material.uuid;
    if (!buckets.has(key)) buckets.set(key, { material, geometries: [] });
    let geo = child.geometry.clone();
    if (geo.index) geo = geo.toNonIndexed();
    geo.applyMatrix4(child.matrixWorld);
    // 统一为 mergeGeometries 所需的基础属性。
    for (const name of Object.keys(geo.attributes)) {
      if (name !== 'position' && name !== 'normal') geo.deleteAttribute(name);
    }
    buckets.get(key).geometries.push(geo);
    root.remove(child);
  });

  buckets.forEach(({ material, geometries }) => {
    if (!geometries.length) return;
    let merged = null;
    try {
      merged = mergeGeometries(geometries, false);
      if (merged) {
        const node = new THREE.Mesh(merged, material);
        node.castShadow = true;
        node.receiveShadow = true;
        root.add(node);
      }
    } catch (e) {
      // 合并失败时保留原始几何，不影响建筑显示与游戏流程。
      console.warn('建筑细节合并失败', e);
    }
    geometries.forEach((g) => g.dispose());
  });
}

export class BoardScene3D {
  constructor(container, options) {
    this.container = container;
    this.options = options || {};
    this.reducedMotion = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.players = [];
    this.buildings = new Map();
    this.cellGroups = [];
    this.ready = false;
    this.disposed = false;
    this.lastOwner = '';
    this.clock = new THREE.Clock();
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.onResize = this.resize.bind(this);
    this.onPointerDown = this.pick.bind(this);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.options.mobile ? 1.5 : 1.8));
    this.renderer.setClearColor(0x07121d, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = !this.options.mobile;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    this.renderer.domElement.style.pointerEvents = 'none';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-6, 6, 6, -6, 0.1, 80);
    this.camera.position.set(7.2, 12.2, 8.6);
    this.camera.lookAt(0, 0, 0);

    const hemi = new THREE.HemisphereLight(0xc9e7ff, 0x071018, 2.1);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffe1ad, 3.0);
    key.position.set(-4, 10, 6);
    key.castShadow = !this.options.mobile;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -7;
    key.shadow.camera.right = 7;
    key.shadow.camera.top = 7;
    key.shadow.camera.bottom = -7;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 25;
    key.shadow.bias = -0.0008;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x4f8ef7, 1.1);
    rim.position.set(6, 5, -7);
    this.scene.add(rim);

    this.board = new THREE.Group();
    this.scene.add(this.board);
    this.buildBoard();
    if (this.options.cells && this.options.cells.length === N) this.cellsReady = true;
    for (let i = 0; i < 3; i++) {
      const character = createCharacter(i);
      character.visible = false;
      this.scene.add(character);
      this.players.push(character);
    }

    this.resize();
    window.addEventListener('resize', this.onResize);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown, { passive: true });
    this.ready = true;
    // 渲染由 DFW.UI.update 驱动，与游戏逻辑共用同一帧循环。
    this.renderer.render(this.scene, this.camera);
  }

  buildBoard() {
    const baseMat = standard(0x0a1a27, { roughness: 0.92 });
    const innerMat = standard(0x0d2635, { roughness: 0.88 });
    const goldMat = standard(0xb8934c, { metalness: 0.28, roughness: 0.5 });
    mesh(new THREE.BoxGeometry(8.15, 0.24, 8.15), baseMat, this.board, 0, -0.16, 0);
    mesh(new THREE.BoxGeometry(6.05, 0.10, 6.05), innerMat, this.board, 0, -0.015, 0);

    const ring = new THREE.Mesh(new THREE.RingGeometry(2.15, 2.18, 64), new THREE.MeshBasicMaterial({ color: 0xc7a35b, transparent: true, opacity: 0.34, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.045;
    this.board.add(ring);

    const tileColors = {
      go: 0x1f6b4a, chance: 0x68521a, tax: 0x5d2a26,
      jail: 0x2c3a4b, gotojail: 0x5a2230, parking: 0x1f5560,
    };

    for (let i = 0; i < N; i++) {
      const hasCell = !!(this.options.cells && this.options.cells[i]);
      const cell = (hasCell && this.options.cells[i]) || { t: 'prop', price: 60 };
      const p = cellPosition(i);
      const group = new THREE.Group();
      group.position.set(p.x, 0, p.z);
      // 让建筑正面朝向棋盘中央。
      group.rotation.y = this.rotationForCell(i);
      group.userData.cellIndex = i;
      this.board.add(group);
      this.cellGroups.push(group);

      const color = cell.t === 'prop' ? 0x172e42 : (tileColors[cell.t] || 0x172e42);
      const tileMat = standard(color, { roughness: 0.86 });
      const tile = box(group, tileMat, 0.94, 0.10, 0.94, 0, 0, 0);
      tile.userData.cellIndex = i;
      const inset = box(group, standard(cell.t === 'prop' ? groupColor(cell.price) : color, { roughness: 0.8 }), 0.82, 0.025, 0.12, 0, 0.062, -0.35);
      inset.castShadow = false;

      if (cell.t === 'prop') {
        if (hasCell) {
          const building = createBuilding(cell, i);
          building.position.set(0, 0.03, -0.03);
          // 角落和窄边的建筑略缩小，给棋子留出前景。
          building.scale.setScalar(i === 0 || i === 7 || i === 14 || i === 21 ? 0.86 : 0.92);
          group.add(building);
          this.buildings.set(i, building);
        }
      } else {
        this.createSpecialCell(group, cell, i);
        group.userData.specialBuilt = true;
      }

      if (i === 0) {
        const goRing = mesh(new THREE.TorusGeometry(0.28, 0.025, 6, 24), goldMat, group, 0, 0.12, 0.06);
        goRing.rotation.x = Math.PI / 2;
      }
    }

    // 中央立体金币与骰子雕塑，强化大富翁主题而不遮挡棋盘。
    const coin = mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.10, 32), goldMat, this.board, 0, 0.08, 0);
    coin.receiveShadow = true;
    const coinInner = mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.108, 32), standard(0xd9b65f, { metalness: 0.35, roughness: 0.38 }), this.board, 0, 0.085, 0);
    coinInner.castShadow = false;
    const centerDie = box(this.board, standard(0xf1ecdc), 0.48, 0.48, 0.48, 0, 0.37, 0);
    centerDie.rotation.set(0.24, 0.55, 0.12);
    this.centerDie = centerDie;
  }

  createSpecialCell(group, cell, index) {
    const mat = standard(cell.t === 'chance' ? 0xe0b84f : cell.t === 'tax' ? 0xc76558 : 0x8fb2c4);
    if (cell.t === 'chance') {
      const question = mesh(new THREE.TorusGeometry(0.19, 0.045, 6, 16), mat, group, 0, 0.28, -0.06);
      question.rotation.x = 0;
      box(group, mat, 0.07, 0.18, 0.055, 0, 0.12, -0.06);
    } else if (cell.t === 'tax') {
      box(group, mat, 0.38, 0.24, 0.30, 0, 0.18, -0.08);
      mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.18, 8), mat, group, 0, 0.39, -0.08);
    } else if (cell.t === 'gotojail' || cell.t === 'jail') {
      box(group, standard(0x657789), 0.50, 0.30, 0.38, 0, 0.20, -0.08);
      for (let i = -2; i <= 2; i++) box(group, mat, 0.035, 0.34, 0.045, i * 0.10, 0.26, 0.12);
    } else if (cell.t === 'parking') {
      box(group, mat, 0.38, 0.035, 0.46, 0, 0.09, -0.02);
      box(group, standard(0x152b40), 0.06, 0.04, 0.30, 0, 0.115, -0.02);
    }
  }

  rotationForCell(index) {
    if (index <= 7) return 0;             // 底边，朝向镜头（+Z）
    if (index <= 14) return -Math.PI / 2; // 左边，朝 +X
    if (index <= 21) return Math.PI;      // 顶边，朝 -Z
    return Math.PI / 2;                   // 右边，朝 -X
  }

  resize() {
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    const view = this.options.mobile && height > width ? 12.4 : 11.2;
    const halfH = view / 2;
    this.camera.left = -halfH * aspect;
    this.camera.right = halfH * aspect;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();
  }

  setRegion(rect) {
    // 场景画布覆盖整个游戏；容器矩形使用游戏逻辑坐标换算为 CSS。
    const canvas = this.options.game && this.options.game.canvas;
    const stage = this.options.game;
    if (!canvas || !stage) return;
    const bounds = canvas.getBoundingClientRect();
    const scaleX = bounds.width / stage.screen.width;
    const scaleY = bounds.height / stage.screen.height;
    this.container.style.left = `${bounds.left + rect.x * scaleX}px`;
    this.container.style.top = `${bounds.top + rect.y * scaleY}px`;
    this.container.style.width = `${rect.w * scaleX}px`;
    this.container.style.height = `${rect.h * scaleY}px`;
    this.resize();
  }

  offsetForPlayer(index) {
    const offsets = [[-0.22, 0.26], [0.22, 0.26], [0, 0.34]];
    return offsets[index] || offsets[0];
  }

  movePath(playerId, path) {
    const root = this.players[playerId];
    if (!root || !path || !path.length) return;
    const points = path.filter((idx) => idx >= 0).map((idx) => {
      const p = cellPosition(idx);
      const off = this.offsetForPlayer(playerId);
      return new THREE.Vector3(p.x + off[0], 0.08, p.z + off[1]);
    });
    if (!points.length) return;
    if (this.reducedMotion) {
      root.position.copy(points[points.length - 1]);
      root.userData.target.copy(points[points.length - 1]);
      root.userData.queue = [];
    } else {
      root.userData.queue = points;
    }
  }

  resetPlayers() {
    for (let i = 0; i < this.players.length; i++) {
      const root = this.players[i];
      root.userData.queue = [];
      root.userData.initialized = false;
      root.visible = false;
    }
    this.lastOwner = '';
  }

  setBoardCells(cells) {
    this.setCells(cells);
  }

  setCells(cells) {
    if (!cells || cells.length !== N || !this.cellGroups.length || this.cellsReady) return;
    this.options.cells = cells;
    cells.forEach((cell, i) => {
      const group = this.cellGroups[i];
      if (!group || this.buildings.has(i)) return;
      if (cell.t === 'prop') {
        const building = createBuilding(cell, i);
        building.position.set(0, 0.03, -0.03);
        building.scale.setScalar(i === 0 || i === 7 || i === 14 || i === 21 ? 0.86 : 0.92);
        group.add(building);
        this.buildings.set(i, building);
      } else if (!group.userData.specialBuilt) {
        this.createSpecialCell(group, cell, i);
        group.userData.specialBuilt = true;
      }
    });
    this.cellsReady = true;
    this.lastOwner = '';
  }

  sync(state, ui) {
    if (!this.ready || this.disposed) return;
    if (!this.cellsReady && this.options.cells) this.setCells(this.options.cells);
    this.state = state;
    // 对局中使用 Egret UI 的两枚动态骰子，隐藏中央静止装饰，避免重影。
    if (this.centerDie) this.centerDie.visible = state.phase !== 'playing';
    const players = state.players || [];
    for (let i = 0; i < 3; i++) {
      const p = players[i];
      const root = this.players[i];
      if (!p || !p.alive || p.pos < 0) {
        root.visible = false;
        continue;
      }
      root.visible = true;
      const pos = cellPosition(p.pos);
      const offsets = [[-0.22, 0.26], [0.22, 0.26], [0, 0.34]];
      const off = offsets[i];
      const target = root.userData.target;
      if (!root.userData.queue || !root.userData.queue.length) {
        target.set(pos.x + off[0], 0.08, pos.z + off[1]);
      }
      if (!root.userData.initialized) {
        root.position.copy(target);
        root.userData.initialized = true;
      }
      const current = state.phase === 'playing' && !state.over && state.turn === i;
      root.userData.ring.visible = current;
      // 静止时面向所在边的中心；移动时由 update 根据位移调整朝向。
      if (!root.userData.moving) root.userData.heading = this.rotationForCell(p.pos) + Math.PI;
    }

    const owner = state.owner || {};
    const signature = JSON.stringify(owner);
    if (signature !== this.lastOwner) {
      this.lastOwner = signature;
      this.buildings.forEach((building, index) => {
        if (building.userData.flag.visible) building.userData.flag.quaternion.copy(this.camera.quaternion);
        const ownerId = owner[index];
        const owned = ownerId !== undefined && COLORS[ownerId] !== undefined;
        const color = owned ? COLORS[ownerId] : building.userData.group;
        building.userData.ownerMat.color.setHex(color);
        building.userData.ownerMat.emissive.setHex(owned ? color : 0x000000);
        building.userData.ownerMat.emissiveIntensity = owned ? 0.18 : 0;
        building.userData.flag.visible = owned;
        if (owned) building.userData.flag.quaternion.copy(this.camera.quaternion);
        building.userData.ownerId = ownerId;
      });
    }
  }

  pick(event) {
    if (!this.options.onPick) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.cellGroups, true);
    for (const hit of hits) {
      let node = hit.object;
      while (node && node.userData.cellIndex === undefined) node = node.parent;
      if (node && node.userData.cellIndex !== undefined) {
        this.options.onPick(node.userData.cellIndex);
        return;
      }
    }
  }

  update(dt) {
    if (!this.ready || this.disposed) return;
    const t = this.clock.getElapsedTime();
    for (let i = 0; i < this.players.length; i++) {
      const root = this.players[i];
      if (!root.visible) continue;
      const target = root.userData.target;
      const queue = root.userData.queue;
      if (queue && queue.length) {
        const next = queue[0];
        _v.set(next.x, next.y, next.z);
        if (Math.hypot(_v.x - root.position.x, _v.z - root.position.z) < 0.055) queue.shift();
        if (queue.length) target.copy(queue[0]);
        else target.copy(next);
      }
      const dx = target.x - root.position.x;
      const dz = target.z - root.position.z;
      const distance = Math.sqrt(dx * dx + dz * dz);
      const moving = distance > 0.012 || (queue && queue.length > 0);
      root.userData.moving = moving;
      const travel = Math.sqrt(dx * dx + dz * dz) * Math.min(1, dt * 13);
      const speed = Math.min(1, dt * (moving ? 13 : 8));
      root.position.x += dx * speed;
      root.position.z += dz * speed;

      if (moving && (Math.abs(dx) + Math.abs(dz) > 0.001)) {
        // 模型正面为 +Z；atan2 得到移动方向对应的 Y 轴旋转。
        const desiredHeading = Math.atan2(dx, dz);
        root.userData.heading = dampAngle(root.userData.heading, desiredHeading, 13, dt);
      } else if (!moving) {
        root.userData.heading = dampAngle(root.userData.heading, this.rotationForCell(this.state?.players?.[i]?.pos || 0) + Math.PI, 7, dt);
      }
      root.rotation.y = dampAngle(root.rotation.y, root.userData.heading, 16, dt);

      // 相位随实际前进距离推进，速度变化时不会滑步或突然改节奏。
      const ud = root.userData;
      if (moving && !this.reducedMotion) ud.walkDistance += travel;
      const targetBlend = moving && !this.reducedMotion ? 1 : 0;
      ud.walkBlend += (targetBlend - ud.walkBlend) * (1 - Math.exp(-12 * dt));
      const blend = ud.walkBlend;
      const phase = ud.walkDistance * 10.5 + i * 0.55;
      const sin = Math.sin(phase);
      const cos = Math.cos(phase);
      const stride = sin * 0.48 * blend;
      const opposite = -sin * 0.48 * blend;

      const limbs = ud.limbs;
      // 膝盖只向后弯：摆动相抬起时弯曲更明显，支撑相接近伸直。
      const kneeL = Math.max(0, -sin) * 0.72 + 0.06;
      const kneeR = Math.max(0, sin) * 0.72 + 0.06;
      const elbowL = 0.10 + Math.max(0, sin) * 0.28;
      const elbowR = 0.10 + Math.max(0, -sin) * 0.28;
      limbs.legL.rotation.x = stride;
      limbs.legR.rotation.x = opposite;
      limbs.kneeL.rotation.x = kneeL * blend;
      limbs.kneeR.rotation.x = kneeR * blend;
      limbs.armL.rotation.x = -stride * 0.72;
      limbs.armR.rotation.x = stride * 0.72;
      limbs.elbowL.rotation.x = -elbowL * blend;
      limbs.elbowR.rotation.x = -elbowR * blend;
      // 脚部反向补偿，避免脚尖随小腿插入棋盘。
      limbs.footL.rotation.x = -(stride + kneeL * blend) * 0.55;
      limbs.footR.rotation.x = -(opposite + kneeR * blend) * 0.55;

      const bounce = Math.abs(cos) * 0.035 * blend;
      const sway = Math.sin(phase * 0.5) * 0.018 * blend;
      ud.model.position.y = bounce;
      ud.model.position.x = sway;
      ud.model.rotation.x = 0.055 * blend;
      ud.model.rotation.z = -sin * 0.025 * blend;
      root.position.y = 0.08;
      if (root.userData.ring.visible && !this.reducedMotion) {
        const pulse = 1 + Math.sin(t * 3.2) * 0.07;
        root.userData.ring.scale.setScalar(pulse);
        root.userData.ring.material.opacity = 0.72 + Math.sin(t * 3.2) * 0.2;
      }
    }
    if (this.centerDie && !this.reducedMotion) {
      this.centerDie.rotation.y += dt * 0.16;
      this.centerDie.position.y = 0.37 + Math.sin(t * 1.4) * 0.025;
    }
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('resize', this.onResize);
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    disposeGroup(this.scene);
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
  }
}
