import * as THREE from 'three';
import {
  BALL_RADIUS,
  CUSHION_HEIGHT,
  FLOOR_Y,
  HEAD_STRING_Z,
  POCKETS,
  POWERUP_META,
  PowerupType,
  RAIL_OUTER_L,
  RAIL_OUTER_W,
  TABLE_HALF_L,
  TABLE_HALF_W,
  TABLE_LENGTH,
  TABLE_WIDTH,
} from '../config.ts';
import { AimPreview, BallBody, ShotSpin } from '../physics/PhysicsEngine.ts';
import {
  createBallTexture,
  createContactShadowTexture,
  createFeltTexture,
  createFloorTexture,
  createWoodTexture,
} from './ProceduralTextures.ts';
import { VfxSystem } from './VfxSystem.ts';

export class TableScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly vfx: VfxSystem;

  // Camera state
  aimYaw = 0; // 0 = shooting toward -Z (into the rack)
  orbitYawOffset = 0; // independent right-mouse camera orbit around cue ball
  zoomDist = 1.48;
  cameraPitch = 0.50;
  overheadMode = false;
  private camPosCurrent = new THREE.Vector3(0, 1.4, 2.2);
  private camLookCurrent = new THREE.Vector3(0, 0, 0);
  private targetPosTmp = new THREE.Vector3();
  private targetLookTmp = new THREE.Vector3();
  private shadowDummy = new THREE.Object3D();
  private shadowColorTmp = new THREE.Color();
  private shakeTrauma = 0;
  private hitstopTimer = 0;

  // Balls, contact shadows & cue
  private ballGeo = new THREE.SphereGeometry(BALL_RADIUS, 20, 14);
  private ballMaterials = new Map<number, THREE.MeshPhongMaterial>();
  private phantomMat: THREE.MeshPhongMaterial;
  private ballMeshes = new Map<number, THREE.Mesh>();
  private ballShadows: THREE.InstancedMesh;
  private readonly maxBallShadows = 24;
  private cueAuraRing: THREE.Mesh;
  private lampGroup = new THREE.Group();
  private cueGroup = new THREE.Group();
  private cuePullback = 0;

  // Aim guide visuals
  private aimGroup = new THREE.Group();
  private aimLine: THREE.Line;
  private ghostBall: THREE.Mesh;
  private objectArrow: THREE.Line;
  private cueDeflectLine: THREE.Line;
  private splitLines: THREE.Line[] = [];
  private wellPreviewRing: THREE.Mesh;

  // Cue-ball-in-hand zone highlight
  private kitchenZone: THREE.Mesh;
  private handMarker: THREE.Mesh;

  // Raycaster for direct mouse aiming & ball-in-hand placement
  private raycaster = new THREE.Raycaster();
  private feltPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BALL_RADIUS);

  private elapsed = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.applyRendererSize();
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    // Shadow maps disabled for silky-smooth fullscreen FPS; replaced by soft instanced contact shadows
    this.renderer.shadowMap.enabled = false;

    this.scene.background = new THREE.Color(0x0b0814);
    this.scene.fog = new THREE.FogExp2(0x0b0814, 0.08);

    this.camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.05, 30);
    this.camera.position.copy(this.camPosCurrent);

    this.phantomMat = new THREE.MeshPhongMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.55,
      specular: 0xe0f2fe,
      shininess: 120,
      transparent: true,
      opacity: 0.72,
    });

    // Instanced soft contact shadows beneath every ball on the felt
    const shadowGeo = new THREE.PlaneGeometry(BALL_RADIUS * 2.55, BALL_RADIUS * 2.55);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
    });
    this.ballShadows = new THREE.InstancedMesh(shadowGeo, shadowMat, this.maxBallShadows);
    this.ballShadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ballShadows.frustumCulled = false;
    this.shadowDummy.scale.set(0, 0, 0);
    this.shadowDummy.updateMatrix();
    for (let i = 0; i < this.maxBallShadows; i++) {
      this.ballShadows.setMatrixAt(i, this.shadowDummy.matrix);
      this.ballShadows.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.scene.add(this.ballShadows);

    this.buildLights();
    this.buildRoomAndTable();

    // Cue ball armed powerup aura ring
    const auraGeo = new THREE.RingGeometry(BALL_RADIUS * 1.18, BALL_RADIUS * 1.56, 36);
    auraGeo.rotateX(-Math.PI / 2);
    this.cueAuraRing = new THREE.Mesh(
      auraGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff6a2b,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.cueAuraRing.position.y = 0.004;
    this.cueAuraRing.visible = false;
    this.scene.add(this.cueAuraRing);

    // Cue stick
    this.buildCueStick();

    // Aim guide objects
    const lineMat = new THREE.LineDashedMaterial({ color: 0xfef08a, dashSize: 0.032, gapSize: 0.022, transparent: true, opacity: 0.88 });
    this.aimLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), lineMat);
    this.aimGroup.add(this.aimLine);

    this.ghostBall = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_RADIUS, 18, 12),
      new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.45 }),
    );
    this.aimGroup.add(this.ghostBall);

    this.objectArrow = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.92 }),
    );
    this.aimGroup.add(this.objectArrow);

    this.cueDeflectLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: 0xfda4af, transparent: true, opacity: 0.65 }),
    );
    this.aimGroup.add(this.cueDeflectLine);

    for (let i = 0; i < 2; i++) {
      const sl = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
        new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.85 }),
      );
      sl.visible = false;
      this.splitLines.push(sl);
      this.aimGroup.add(sl);
    }

    const wellPrevGeo = new THREE.RingGeometry(0.59, 0.62, 64);
    wellPrevGeo.rotateX(-Math.PI / 2);
    this.wellPreviewRing = new THREE.Mesh(
      wellPrevGeo,
      new THREE.MeshBasicMaterial({
        color: 0xa855f7,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.wellPreviewRing.visible = false;
    this.aimGroup.add(this.wellPreviewRing);
    this.scene.add(this.aimGroup);

    // Ball-in-hand placement guides
    const kitchenGeo = new THREE.PlaneGeometry(TABLE_WIDTH - 0.04, TABLE_HALF_L - HEAD_STRING_Z - 0.02);
    kitchenGeo.rotateX(-Math.PI / 2);
    this.kitchenZone = new THREE.Mesh(
      kitchenGeo,
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.14, depthWrite: false }),
    );
    this.kitchenZone.position.set(0, 0.0025, (HEAD_STRING_Z + TABLE_HALF_L) * 0.5);
    this.kitchenZone.visible = false;
    this.scene.add(this.kitchenZone);

    const hmGeo = new THREE.RingGeometry(BALL_RADIUS * 1.15, BALL_RADIUS * 1.5, 32);
    hmGeo.rotateX(-Math.PI / 2);
    this.handMarker = new THREE.Mesh(
      hmGeo,
      new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.88, depthWrite: false }),
    );
    this.handMarker.position.y = 0.005;
    this.handMarker.visible = false;
    this.scene.add(this.handMarker);

    // VFX system
    this.vfx = new VfxSystem();
    this.scene.add(this.vfx.group);

    // Pre-generate crisp glossy Phong ball materials 0..15 (~5x cheaper than clearcoat Physical)
    for (let num = 0; num <= 15; num++) {
      this.ballMaterials.set(
        num,
        new THREE.MeshPhongMaterial({
          map: createBallTexture(num),
          specular: 0xffffff,
          shininess: 140,
        }),
      );
    }

    // Pre-compile all shaders upfront so the first explosion never stalls a frame
    this.renderer.compile(this.scene, this.camera);

    window.addEventListener('resize', this.handleResize);
  }

  private buildLights(): void {
    // Fast 2-light setup: warm overhead + purple lounge bounce hemisphere + 1 crisp directional specular light
    const hemi = new THREE.HemisphereLight(0xfff5e0, 0x2c163a, 1.08);
    this.scene.add(hemi);

    const keyDir = new THREE.DirectionalLight(0xfff6e4, 1.38);
    keyDir.position.set(0.4, 3.2, 0.5);
    this.scene.add(keyDir);

    // Overhead hanging lamp shade mesh (auto-hidden when overhead/zoomed-out)
    const shadeGeo = new THREE.CylinderGeometry(0.18, 0.42, 0.16, 16, 1, true);
    const shadeMat = new THREE.MeshPhongMaterial({ color: 0x111827, specular: 0x64748b, shininess: 60, side: THREE.DoubleSide });
    const shade1 = new THREE.Mesh(shadeGeo, shadeMat);
    shade1.position.set(0, 2.15, -0.58);
    const shade2 = new THREE.Mesh(shadeGeo, shadeMat);
    shade2.position.set(0, 2.15, 0.58);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 1.35), new THREE.MeshPhongMaterial({ color: 0xd4af37, specular: 0xfff3c4, shininess: 90 }));
    bar.position.set(0, 2.26, 0);
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
    const bulbGeo = new THREE.SphereGeometry(0.07, 10, 6);
    const b1 = new THREE.Mesh(bulbGeo, bulbMat);
    b1.position.set(0, 2.11, -0.58);
    const b2 = new THREE.Mesh(bulbGeo, bulbMat);
    b2.position.set(0, 2.11, 0.58);
    this.lampGroup.add(shade1, shade2, bar, b1, b2);
    this.scene.add(this.lampGroup);
  }

  private buildRoomAndTable(): void {
    // Lounge floor (fast Lambert material, no huge wall box overdraw)
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 14),
      new THREE.MeshLambertMaterial({ map: createFloorTexture() }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR_Y;
    this.scene.add(floor);

    // Subtle soft table drop shadow on lounge floor
    const tableFloorShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(RAIL_OUTER_W * 2.55, RAIL_OUTER_L * 2.45),
      new THREE.MeshBasicMaterial({ map: createContactShadowTexture(), transparent: true, opacity: 0.72, depthWrite: false }),
    );
    tableFloorShadow.rotation.x = -Math.PI / 2;
    tableFloorShadow.position.y = FLOOR_Y + 0.004;
    this.scene.add(tableFloorShadow);

    // Felt playing bed
    const feltMat = new THREE.MeshLambertMaterial({ map: createFeltTexture() });
    const bed = new THREE.Mesh(new THREE.BoxGeometry(TABLE_WIDTH + 0.14, 0.08, TABLE_LENGTH + 0.14), feltMat);
    bed.position.y = -0.04;
    this.scene.add(bed);

    const woodTex = createWoodTexture('#4c2016', '#250d08');
    const woodMat = new THREE.MeshPhongMaterial({ map: woodTex, specular: 0x4a2c1d, shininess: 48 });
    const cushionMat = new THREE.MeshLambertMaterial({ color: 0x0a5e39 });
    const brassMat = new THREE.MeshPhongMaterial({ color: 0xd4af37, specular: 0xfff3c4, shininess: 95 });

    // Rail construction: top, bottom, and 4 side rail sections meeting pocket housings seamlessly
    const railH = 0.072;
    const railTopY = railH - 0.004; // 0.068
    const railT = RAIL_OUTER_W - TABLE_HALF_W; // 0.10
    const endRailLen = TABLE_WIDTH - 0.136; // 1.104 (x in [-0.552, +0.552])
    const sideRailLen = TABLE_HALF_L - 0.140; // 1.100 (z in [0.068, 1.168] & mirror)

    const addRail = (w: number, d: number, x: number, z: number, cushionOffsetX = 0, cushionOffsetZ = 0, cw = 0, cd = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, railH, d), woodMat);
      m.position.set(x, railH * 0.5 - 0.004, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
      if (cw > 0 && cd > 0) {
        const cm = new THREE.Mesh(new THREE.BoxGeometry(cw, CUSHION_HEIGHT, cd), cushionMat);
        cm.position.set(x + cushionOffsetX, CUSHION_HEIGHT * 0.5, z + cushionOffsetZ);
        cm.castShadow = true;
        cm.receiveShadow = true;
        this.scene.add(cm);
      }
    };

    // Top & bottom rails
    addRail(endRailLen, railT, 0, -TABLE_HALF_L - railT * 0.5 - 0.005, 0, railT * 0.5 - 0.008, endRailLen - 0.01, 0.026);
    addRail(endRailLen, railT, 0, TABLE_HALF_L + railT * 0.5 + 0.005, 0, -railT * 0.5 + 0.008, endRailLen - 0.01, 0.026);

    // 4 side rails (centered at z = ±0.618 -> span [0.068, 1.168])
    addRail(railT, sideRailLen, -TABLE_HALF_W - railT * 0.5 - 0.005, -0.618, railT * 0.5 - 0.008, 0, 0.026, sideRailLen - 0.01);
    addRail(railT, sideRailLen, -TABLE_HALF_W - railT * 0.5 - 0.005, 0.618, railT * 0.5 - 0.008, 0, 0.026, sideRailLen - 0.01);
    addRail(railT, sideRailLen, TABLE_HALF_W + railT * 0.5 + 0.005, -0.618, -railT * 0.5 + 0.008, 0, 0.026, sideRailLen - 0.01);
    addRail(railT, sideRailLen, TABLE_HALF_W + railT * 0.5 + 0.005, 0.618, -railT * 0.5 + 0.008, 0, 0.026, sideRailLen - 0.01);

    // Brass diamond sights on rails
    const sightGeo = new THREE.OctahedronGeometry(0.009, 0);
    for (const f of [-0.5, 0, 0.5]) {
      const s1 = new THREE.Mesh(sightGeo, brassMat);
      s1.position.set(f * 0.72, railTopY + 0.002, -TABLE_HALF_L - railT * 0.5);
      const s2 = new THREE.Mesh(sightGeo, brassMat);
      s2.position.set(f * 0.72, railTopY + 0.002, TABLE_HALF_L + railT * 0.5);
      this.scene.add(s1, s2);
    }
    for (const z of [-0.92, -0.64, -0.36, 0.36, 0.64, 0.92]) {
      const s1 = new THREE.Mesh(sightGeo, brassMat);
      s1.position.set(-TABLE_HALF_W - railT * 0.5, railTopY + 0.002, z);
      const s2 = new THREE.Mesh(sightGeo, brassMat);
      s2.position.set(TABLE_HALF_W + railT * 0.5, railTopY + 0.002, z);
      this.scene.add(s1, s2);
    }

    // Integrated recessed pockets: flush dark holes + deep drop wells + solid machined corner/side castings
    const leatherMat = new THREE.MeshLambertMaterial({ color: 0x15151e, side: THREE.DoubleSide });
    const brassCapMat = new THREE.MeshPhongMaterial({ color: 0xc9a23b, specular: 0xfff3c4, shininess: 92, side: THREE.DoubleSide });
    const holeMat = new THREE.MeshBasicMaterial({ color: 0x040407 });
    const rimMat = new THREE.MeshLambertMaterial({ color: 0x14141d });

    // Helper: create solid bottom-right corner casting shape (x, z) with concave circular pocket cutout
    const makeCornerCastingShape = (px: number, pz: number, pr: number): THREE.Shape => {
      const outerX = RAIL_OUTER_W + 0.014; // proud 9mm wrap over outer rail edge (0.725)
      const outerZ = RAIL_OUTER_L + 0.014; // 1.354
      const endOverlapX = 0.520;           // overlaps end rail (ends at 0.552)
      const sideOverlapZ = 1.135;          // overlaps side rail (ends at 1.168)
      const fillet = 0.042;
      const shape = new THREE.Shape();
      shape.moveTo(endOverlapX, 1.245);
      shape.lineTo(endOverlapX, outerZ);
      shape.lineTo(outerX - fillet, outerZ);
      shape.quadraticCurveTo(outerX, outerZ, outerX, outerZ - fillet);
      shape.lineTo(outerX, sideOverlapZ);
      shape.lineTo(0.625, sideOverlapZ);
      shape.lineTo(px, pz - pr);
      // Concave arc sweeping outward from (px, pz-pr) through (+1,+1) to (px-pr, pz)
      shape.absarc(px, pz, pr, -Math.PI / 2, Math.PI, false);
      shape.lineTo(endOverlapX, 1.245);
      return shape;
    };

    // Helper: create solid right-side pocket bridge shape (x, z) with semicircular concave cutout
    const makeSideCastingShape = (px: number, pr: number): THREE.Shape => {
      const outerX = RAIL_OUTER_W + 0.014;
      const innerX = 0.625;
      const halfSpan = 0.095; // overlaps upper/lower side rails (start at ±0.068)
      const dx = innerX - px; // negative
      const lipZ = Math.sqrt(Math.max(0.0001, pr * pr - dx * dx));
      const aSouth = Math.atan2(lipZ, dx);
      const aNorth = Math.atan2(-lipZ, dx);
      const shape = new THREE.Shape();
      shape.moveTo(innerX, -halfSpan);
      shape.lineTo(outerX, -halfSpan);
      shape.lineTo(outerX, halfSpan);
      shape.lineTo(innerX, halfSpan);
      shape.lineTo(innerX, lipZ);
      // Concave arc sweeping clockwise through +X (outer rail side) from south lip to north lip
      shape.absarc(px, 0, pr, aSouth, aNorth, true);
      shape.lineTo(innerX, -halfSpan);
      return shape;
    };

    const cornerBodyH = railH - 0.005;
    const capThickness = 0.007;
    const cornerShape = makeCornerCastingShape(0.625, 1.245, 0.068);
    const cornerBodyGeo = new THREE.ExtrudeGeometry(cornerShape, {
      depth: cornerBodyH,
      bevelEnabled: false,
      curveSegments: 14,
    });
    cornerBodyGeo.rotateX(Math.PI / 2); // maps shape (x, z) -> world (x, z), depth -> -Y

    const cornerCapGeo = new THREE.ExtrudeGeometry(cornerShape, {
      depth: capThickness,
      bevelEnabled: true,
      bevelSize: 0.002,
      bevelThickness: 0.002,
      bevelSegments: 1,
      curveSegments: 14,
    });
    cornerCapGeo.rotateX(Math.PI / 2);

    const sideShape = makeSideCastingShape(0.648, 0.064);
    const sideBodyGeo = new THREE.ExtrudeGeometry(sideShape, {
      depth: cornerBodyH,
      bevelEnabled: false,
      curveSegments: 14,
    });
    sideBodyGeo.rotateX(Math.PI / 2);

    const sideCapGeo = new THREE.ExtrudeGeometry(sideShape, {
      depth: capThickness,
      bevelEnabled: true,
      bevelSize: 0.002,
      bevelThickness: 0.002,
      bevelSegments: 1,
      curveSegments: 14,
    });
    sideCapGeo.rotateX(Math.PI / 2);

    // Place the 4 corner castings seamlessly wrapping the ends of the rails
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const cg = new THREE.Group();
      cg.scale.set(sx, 1, sz);

      const body = new THREE.Mesh(cornerBodyGeo, leatherMat);
      body.position.y = railTopY - capThickness;
      body.castShadow = true;
      body.receiveShadow = true;
      cg.add(body);

      const cap = new THREE.Mesh(cornerCapGeo, brassCapMat);
      cap.position.y = railTopY + 0.001;
      cap.castShadow = true;
      cap.receiveShadow = true;
      cg.add(cap);

      this.scene.add(cg);
    }

    // Place the 2 side pocket bridges seamlessly joining upper & lower side rails
    for (const sx of [1, -1]) {
      const sg = new THREE.Group();
      sg.scale.set(sx, 1, 1);

      const body = new THREE.Mesh(sideBodyGeo, leatherMat);
      body.position.y = railTopY - capThickness;
      body.castShadow = true;
      body.receiveShadow = true;
      sg.add(body);

      const cap = new THREE.Mesh(sideCapGeo, brassCapMat);
      cap.position.y = railTopY + 0.001;
      cap.castShadow = true;
      cap.receiveShadow = true;
      sg.add(cap);

      this.scene.add(sg);
    }

    // Flush dark recessed pocket holes & deep drop wells beneath the felt
    for (const p of POCKETS) {
      const holeGroup = new THREE.Group();
      holeGroup.position.set(p.x, 0, p.z);

      const opening = new THREE.Mesh(new THREE.CircleGeometry(p.radius * 1.02, 28), holeMat);
      opening.rotation.x = -Math.PI / 2;
      opening.position.y = 0.0016;
      holeGroup.add(opening);

      const flushRim = new THREE.Mesh(new THREE.RingGeometry(p.radius * 0.96, p.radius * 1.08, 28), rimMat);
      flushRim.rotation.x = -Math.PI / 2;
      flushRim.position.y = 0.0019;
      holeGroup.add(flushRim);

      const well = new THREE.Mesh(
        new THREE.CylinderGeometry(p.radius * 1.02, p.radius * 0.84, 0.14, 24, 1, true),
        leatherMat,
      );
      well.position.y = -0.07;
      holeGroup.add(well);

      const wellBottom = new THREE.Mesh(new THREE.CircleGeometry(p.radius * 0.84, 20), holeMat);
      wellBottom.rotation.x = -Math.PI / 2;
      wellBottom.position.y = -0.139;
      holeGroup.add(wellBottom);

      this.scene.add(holeGroup);
    }

    // Under-table apron skirt & turned legs
    const apron = new THREE.Mesh(new THREE.BoxGeometry(RAIL_OUTER_W * 1.94, 0.19, RAIL_OUTER_L * 1.94), woodMat);
    apron.position.y = -0.15;
    apron.castShadow = true;
    this.scene.add(apron);

    const legGeo = new THREE.CylinderGeometry(0.07, 0.055, Math.abs(FLOOR_Y) - 0.18, 16);
    const legPos = [
      [-RAIL_OUTER_W + 0.12, -RAIL_OUTER_L + 0.16],
      [RAIL_OUTER_W - 0.12, -RAIL_OUTER_L + 0.16],
      [-RAIL_OUTER_W + 0.12, RAIL_OUTER_L - 0.16],
      [RAIL_OUTER_W - 0.12, RAIL_OUTER_L - 0.16],
    ];
    for (const [lx, lz] of legPos) {
      const leg = new THREE.Mesh(legGeo, woodMat);
      leg.position.set(lx, FLOOR_Y + (Math.abs(FLOOR_Y) - 0.18) * 0.5, lz);
      leg.castShadow = true;
      this.scene.add(leg);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.074, 0.04, 16), brassMat);
      foot.position.set(lx, FLOOR_Y + 0.02, lz);
      this.scene.add(foot);
    }
  }

  private buildCueStick(): void {
    // Continuous linear taper from tip (d = 0, radius 0.0058m) to butt (d = 1.485m, radius 0.0155m)
    const tipStartZ = BALL_RADIUS + 0.006;
    const totalLen = 1.485;
    const rAt = (d: number) => 0.0058 + (d / totalLen) * (0.0155 - 0.0058);

    // Note: CylinderGeometry(rTop, rBot) rotated +PI/2 around X puts +Y (rTop) at +Z (butt) and -Y (rBot) at -Z (tip)
    const addSeg = (dStart: number, dEnd: number, mat: THREE.Material, castShadow = true) => {
      const len = dEnd - dStart;
      const geo = new THREE.CylinderGeometry(rAt(dEnd), rAt(dStart), len, 20);
      geo.rotateX(Math.PI / 2);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.z = tipStartZ + dStart + len * 0.5;
      mesh.castShadow = castShadow;
      this.cueGroup.add(mesh);
    };

    const tipMat = new THREE.MeshLambertMaterial({ color: 0x38bdf8 });
    const ferruleMat = new THREE.MeshPhongMaterial({ color: 0xf8fafc, specular: 0xffffff, shininess: 80 });
    const shaftMat = new THREE.MeshPhongMaterial({ color: 0xf1d6a7, specular: 0xffe8c2, shininess: 40 });
    const bandMat = new THREE.MeshPhongMaterial({ color: 0xec4899, specular: 0xfbcfe8, shininess: 90 });
    const buttMat = new THREE.MeshPhongMaterial({ color: 0x3b1313, specular: 0x6b3b3b, shininess: 65 });
    const bumperMat = new THREE.MeshLambertMaterial({ color: 0x111827 });

    // Subtle chalk dome cap at the very front of the tip
    const domeGeo = new THREE.SphereGeometry(rAt(0), 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    domeGeo.rotateX(-Math.PI / 2);
    const dome = new THREE.Mesh(domeGeo, tipMat);
    dome.position.z = tipStartZ;
    this.cueGroup.add(dome);

    addSeg(0.0, 0.012, tipMat, false);     // Blue chalk tip
    addSeg(0.012, 0.034, ferruleMat, false); // White ferrule
    addSeg(0.034, 0.930, shaftMat, true);    // Maple shaft
    addSeg(0.930, 0.960, bandMat, true);     // PINP pink accent collar
    addSeg(0.960, 1.465, buttMat, true);     // Mahogany butt
    addSeg(1.465, totalLen, bumperMat, true); // Rubber butt bumper

    this.scene.add(this.cueGroup);
  }

  addShake(amount: number): void {
    this.shakeTrauma = Math.min(1, this.shakeTrauma + amount);
  }

  triggerHitstop(seconds: number): void {
    this.hitstopTimer = Math.max(this.hitstopTimer, seconds);
  }

  consumeHitstop(dt: number): boolean {
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      return true;
    }
    return false;
  }

  toggleOverhead(): void {
    this.overheadMode = !this.overheadMode;
  }

  screenPointToFelt(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.feltPlane, hit)) {
      return { x: hit.x, z: hit.z };
    }
    return null;
  }

  syncBalls(balls: BallBody[], armedPowerup: PowerupType | null): void {
    const aliveIds = new Set<number>();
    // Sync balls & soft instanced contact shadows underneath every on-table ball
    let shadowIdx = 0;
    for (const b of balls) {
      aliveIds.add(b.id);
      let mesh = this.ballMeshes.get(b.id);
      if (!mesh) {
        const mat = b.ballType === 'phantom'
          ? this.phantomMat
          : (this.ballMaterials.get(b.number) ?? this.ballMaterials.get(0)!);
        mesh = new THREE.Mesh(this.ballGeo, mat);
        this.scene.add(mesh);
        this.ballMeshes.set(b.id, mesh);
      }
      mesh.visible = b.state !== 'pocketed';
      mesh.position.set(b.pos.x, b.pos.y, b.pos.z);
      mesh.quaternion.set(b.quat.x, b.quat.y, b.quat.z, b.quat.w);

      // Soft contact shadow scales & fades smoothly as ball jumps airborne during explosions
      if (
        shadowIdx < this.maxBallShadows &&
        b.state === 'on_table' &&
        Math.abs(b.pos.x) <= TABLE_HALF_W + 0.04 &&
        Math.abs(b.pos.z) <= TABLE_HALF_L + 0.04
      ) {
        const heightAbove = Math.max(0, b.pos.y - BALL_RADIUS);
        const scale = Math.max(0.45, 1.0 - heightAbove * 0.9);
        const shade = Math.max(0.2, 1.0 - heightAbove * 1.4);
        this.shadowDummy.position.set(b.pos.x, 0.001, b.pos.z);
        this.shadowDummy.rotation.set(0, 0, 0);
        this.shadowDummy.scale.set(scale, 1, scale);
        this.shadowDummy.updateMatrix();
        this.ballShadows.setMatrixAt(shadowIdx, this.shadowDummy.matrix);
        this.shadowColorTmp.setRGB(shade, shade, shade);
        this.ballShadows.setColorAt(shadowIdx, this.shadowColorTmp);
        shadowIdx++;
      }
    }
    for (let i = shadowIdx; i < this.maxBallShadows; i++) {
      this.shadowDummy.scale.set(0, 0, 0);
      this.shadowDummy.updateMatrix();
      this.ballShadows.setMatrixAt(i, this.shadowDummy.matrix);
    }
    this.ballShadows.instanceMatrix.needsUpdate = true;
    if (this.ballShadows.instanceColor) this.ballShadows.instanceColor.needsUpdate = true;

    for (const [id, mesh] of this.ballMeshes) {
      if (!aliveIds.has(id)) {
        this.scene.remove(mesh);
        this.ballMeshes.delete(id);
      }
    }

    // Cue aura ring when a powerup is armed
    const cue = balls[0];
    if (cue && cue.state === 'on_table' && armedPowerup) {
      const meta = POWERUP_META[armedPowerup];
      this.cueAuraRing.visible = true;
      this.cueAuraRing.position.set(cue.pos.x, Math.max(0.004, cue.pos.y - BALL_RADIUS + 0.005), cue.pos.z);
      const pulse = 1 + Math.sin(this.elapsed * 9) * 0.14;
      this.cueAuraRing.scale.set(pulse, pulse, 1);
      (this.cueAuraRing.material as THREE.MeshBasicMaterial).color.setHex(meta.colorHex);
    } else {
      this.cueAuraRing.visible = false;
    }
  }

  private setLineEndpoints(
    line: THREE.Line,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
  ): void {
    const pos = line.geometry.getAttribute('position') as THREE.BufferAttribute;
    pos.setXYZ(0, x1, y1, z1);
    pos.setXYZ(1, x2, y2, z2);
    pos.needsUpdate = true;
  }

  updateCueAndAim(
    cue: BallBody,
    visible: boolean,
    pullbackAmount: number,
    preview: AimPreview | null,
    armedPowerup: PowerupType | null,
    placingCue: boolean,
    restrictToKitchen: boolean,
    placementValid: boolean,
    spin: ShotSpin = { top: 0, side: 0 },
  ): void {
    this.cuePullback = pullbackAmount;

    if (placingCue && cue.state === 'on_table') {
      this.kitchenZone.visible = restrictToKitchen;
      this.handMarker.visible = true;
      this.handMarker.position.set(cue.pos.x, 0.005, cue.pos.z);
      (this.handMarker.material as THREE.MeshBasicMaterial).color.setHex(placementValid ? 0x34d399 : 0xf43f5e);
    } else {
      this.kitchenZone.visible = false;
      this.handMarker.visible = false;
    }

    if (!visible || cue.state !== 'on_table') {
      this.cueGroup.visible = false;
      this.aimGroup.visible = false;
      return;
    }

    // Cue stick position behind cue ball along opposite of aimYaw, offset to match Spin / English selector
    const dirX = Math.sin(this.aimYaw);
    const dirZ = -Math.cos(this.aimYaw);
    const rightX = -dirZ;
    const rightZ = dirX;
    const sideOffset = spin.side * (BALL_RADIUS * 0.72);
    const topOffset = spin.top * (BALL_RADIUS * 0.68);
    // Keep elevation low so the cue shaft never clips the felt at full bottom spin
    const cueElev = spin.top < 0 ? 0.035 : 0.065;

    this.cueGroup.visible = true;
    this.cueGroup.position.set(
      cue.pos.x + rightX * sideOffset - dirX * this.cuePullback,
      Math.max(0.009, cue.pos.y + topOffset) + this.cuePullback * Math.sin(cueElev),
      cue.pos.z + rightZ * sideOffset - dirZ * this.cuePullback,
    );
    this.cueGroup.rotation.set(-cueElev, -this.aimYaw, 0, 'YXZ');

    // Aim guide
    if (!preview) {
      this.aimGroup.visible = false;
      return;
    }
    this.aimGroup.visible = true;

    this.setLineEndpoints(
      this.aimLine,
      cue.pos.x, BALL_RADIUS, cue.pos.z,
      preview.ghostCenter.x, BALL_RADIUS, preview.ghostCenter.z,
    );
    this.aimLine.computeLineDistances();

    this.ghostBall.position.set(preview.ghostCenter.x, BALL_RADIUS, preview.ghostCenter.z);
    this.ghostBall.visible = preview.hitKind !== 'none';
    const gMat = this.ghostBall.material as THREE.MeshBasicMaterial;
    gMat.color.setHex(
      preview.hitKind === 'tnt' ? 0xff4500 : armedPowerup ? POWERUP_META[armedPowerup].colorHex : 0xffffff,
    );

    if (preview.objectDir && (preview.hitKind === 'ball' || preview.hitKind === 'cushion')) {
      this.objectArrow.visible = true;
      const len = preview.hitKind === 'ball' ? 0.34 : 0.28;
      this.setLineEndpoints(
        this.objectArrow,
        preview.hitPoint.x, BALL_RADIUS, preview.hitPoint.z,
        preview.hitPoint.x + preview.objectDir.x * len, BALL_RADIUS, preview.hitPoint.z + preview.objectDir.z * len,
      );
    } else {
      this.objectArrow.visible = false;
    }

    if (preview.cueDeflectDir && preview.hitKind === 'ball') {
      this.cueDeflectLine.visible = true;
      this.setLineEndpoints(
        this.cueDeflectLine,
        preview.ghostCenter.x, BALL_RADIUS, preview.ghostCenter.z,
        preview.ghostCenter.x + preview.cueDeflectDir.x * 0.22, BALL_RADIUS, preview.ghostCenter.z + preview.cueDeflectDir.z * 0.22,
      );
    } else {
      this.cueDeflectLine.visible = false;
    }

    // Split shot ±18° fan preview (always extend cleanly through the cluster for clear readability)
    for (let i = 0; i < 2; i++) {
      const sr = preview.splitRays?.[i];
      if (sr) {
        this.splitLines[i].visible = true;
        const fx = preview.ghostCenter.x + sr.dir.x * 0.44;
        const fz = preview.ghostCenter.z + sr.dir.z * 0.44;
        this.setLineEndpoints(
          this.splitLines[i],
          preview.ghostCenter.x, BALL_RADIUS + 0.012, preview.ghostCenter.z,
          fx, BALL_RADIUS + 0.012, fz,
        );
      } else {
        this.splitLines[i].visible = false;
      }
    }

    // Gravity Well preview circle
    if (preview.wellRadius) {
      this.wellPreviewRing.visible = true;
      this.wellPreviewRing.position.set(preview.hitPoint.x, 0.006, preview.hitPoint.z);
    } else {
      this.wellPreviewRing.visible = false;
    }
  }

  updateCamera(dt: number, cue: BallBody, isAiming: boolean, inMenu: boolean): void {
    this.elapsed += dt;
    const targetPos = this.targetPosTmp;
    const targetLook = this.targetLookTmp;

    if (inMenu) {
      // Smooth cinematic slow orbit around the gleaming table
      const a = this.elapsed * 0.22;
      targetPos.set(Math.sin(a) * 2.55, 1.48, Math.cos(a) * 2.55);
      targetLook.set(0, 0.02, -0.05);
    } else if (this.overheadMode) {
      targetPos.set(0, 3.05, 0.001);
      targetLook.set(0, 0, 0);
    } else if (isAiming && cue.state === 'on_table') {
      const viewYaw = this.aimYaw + this.orbitYawOffset;
      const dirX = Math.sin(viewYaw);
      const dirZ = -Math.cos(viewYaw);
      const horiz = Math.cos(this.cameraPitch) * this.zoomDist;
      const vert = Math.sin(this.cameraPitch) * this.zoomDist;
      targetPos.set(cue.pos.x - dirX * horiz, Math.max(0.28, vert), cue.pos.z - dirZ * horiz);
      targetLook.set(cue.pos.x + dirX * 0.22, BALL_RADIUS, cue.pos.z + dirZ * 0.22);
    } else {
      // Fast elevated full-table broadcast view right after striking so all 6 pockets are clearly visible
      const viewYaw = this.aimYaw + this.orbitYawOffset;
      const dirX = Math.sin(viewYaw);
      const dirZ = -Math.cos(viewYaw);
      targetPos.set(-dirX * 1.15, 2.65, -dirZ * 1.15);
      targetLook.set(0, 0.0, 0);
    }

    const lerpRate = inMenu ? 1.8 : isAiming ? 6.5 : 9.5;
    const t = 1 - Math.exp(-lerpRate * dt);
    this.camPosCurrent.lerp(targetPos, t);
    this.camLookCurrent.lerp(targetLook, t);

    // Trauma-based camera shake
    let shakeX = 0;
    let shakeY = 0;
    let shakeZ = 0;
    if (this.shakeTrauma > 0) {
      const s = this.shakeTrauma * this.shakeTrauma;
      shakeX = (Math.random() - 0.5) * 0.11 * s;
      shakeY = (Math.random() - 0.5) * 0.11 * s;
      shakeZ = (Math.random() - 0.5) * 0.07 * s;
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 1.9);
    }

    this.camera.position.set(
      this.camPosCurrent.x + shakeX,
      this.camPosCurrent.y + shakeY,
      this.camPosCurrent.z + shakeZ,
    );
    this.camera.lookAt(this.camLookCurrent);

    // Hide hanging lamp fixture whenever overhead view is active or camera climbs near it
    this.lampGroup.visible = !this.overheadMode && this.camera.position.y < 1.85;
  }

  render(dt: number): void {
    this.vfx.update(dt, this.camera.quaternion);
    this.renderer.render(this.scene, this.camera);
  }

  private applyRendererSize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    // Cap total rendered pixels to ~1080p budget so fullscreen 4K / HiDPI stays silky smooth
    const MAX_PIXELS = 2_073_600;
    if (w * h * dpr * dpr > MAX_PIXELS) {
      dpr = Math.max(0.75, Math.sqrt(MAX_PIXELS / (w * h)));
    }
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.applyRendererSize();
  };

  dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
  }
}
