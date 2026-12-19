import * as THREE from 'three';
import {
  MineEntity,
  GravityWellEntity,
  PickupOrb,
  TntCrateEntity,
} from '../physics/PhysicsEngine.ts';
import { POWERUP_LIST, POWERUP_META, PowerupType } from '../config.ts';
import {
  createContactShadowTexture,
  createFireballPuffTexture,
  createFlashStarTexture,
  createHoloPadTexture,
  createPowerupBadgeTexture,
  createScorchTexture,
  createShockwaveTexture,
  createSparkStreakTexture,
  createTntTexture,
} from './ProceduralTextures.ts';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  sizeStart: number;
  sizeEnd: number;
  rot: number;
  rotSpeed: number;
  color: THREE.Color;
  gravity: number;
  drag: number;
}

interface Shockwave {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  maxScale: number;
  active: boolean;
}

interface FlashSprite {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  age: number;
  life: number;
  maxScale: number;
  active: boolean;
}

interface ScorchDecal {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  active: boolean;
}

interface FlashLight {
  light: THREE.PointLight;
  age: number;
  life: number;
  peakIntensity: number;
}

const MAX_FIRE_PARTICLES = 84;
const MAX_SMOKE_PARTICLES = 64;
const MAX_SPARK_PARTICLES = 140;
const MAX_SHOCKWAVES = 8;
const MAX_FLASHES = 4;
const MAX_SCORCHES = 12;
const MAX_FLASH_LIGHTS = 1;

export class VfxSystem {
  readonly group = new THREE.Group();

  private fireMesh: THREE.InstancedMesh;
  private firePool: Particle[] = [];
  private fireCursor = 0;
  private activeFireCount = 0;

  private smokeMesh: THREE.InstancedMesh;
  private smokePool: Particle[] = [];
  private smokeCursor = 0;
  private activeSmokeCount = 0;

  private sparkMesh: THREE.InstancedMesh;
  private sparkPool: Particle[] = [];
  private sparkCursor = 0;
  private activeSparkCount = 0;

  private shockwaves: Shockwave[] = [];
  private flashes: FlashSprite[] = [];
  private flashSpriteCursor = 0;
  private scorches: ScorchDecal[] = [];
  private scorchCursor = 0;
  private flashLights: FlashLight[] = [];
  private flashLightCursor = 0;

  // Dynamic entity visual maps
  private mineMeshes = new Map<number, THREE.Group>();
  private wellMeshes = new Map<number, THREE.Group>();
  private pickupMeshes = new Map<number, THREE.Group>();
  private tntMeshes = new Map<number, THREE.Group>();

  // Shared geometries & pre-cached procedural textures/materials (zero GC!)
  private dummy = new THREE.Object3D();
  private zAxis = new THREE.Vector3(0, 0, 1);
  private spinQuat = new THREE.Quaternion();
  private tmpColor = new THREE.Color();
  private colorHot = new THREE.Color(0xfff7cc);
  private colorOrange = new THREE.Color(0xff6b1a);
  private colorEmber = new THREE.Color(0x991b1b);
  private colorSmokeDark = new THREE.Color(0x26242c);
  private colorSmokeMid = new THREE.Color(0x4b4652);

  private scorchTex: THREE.CanvasTexture;
  private shockwaveTex: THREE.CanvasTexture;
  private flashStarTex: THREE.CanvasTexture;
  private badgeMats = new Map<PowerupType, THREE.SpriteMaterial>();
  private holoPadMats = new Map<PowerupType, THREE.MeshBasicMaterial>();
  private contactShadowMat: THREE.MeshBasicMaterial;
  private contactShadowGeo = new THREE.PlaneGeometry(0.115, 0.115);
  private holoPadGeo = new THREE.PlaneGeometry(0.135, 0.135);
  private tntMat: THREE.MeshLambertMaterial;
  private tntGeo = new THREE.BoxGeometry(0.084, 0.084, 0.084);
  private mineBodyGeo = new THREE.CylinderGeometry(0.028, 0.032, 0.022, 12);
  private mineCapGeo = new THREE.SphereGeometry(0.011, 8, 6);
  private mineRingGeo = new THREE.RingGeometry(0.056, 0.068, 22);
  private mineBodyMat = new THREE.MeshPhongMaterial({ color: 0x1e293b, specular: 0x64748b, shininess: 60 });
  private wellRingGeo = new THREE.TorusGeometry(0.18, 0.014, 6, 28);
  private wellCoreGeo = new THREE.SphereGeometry(0.048, 12, 8);
  private wellFieldGeo = new THREE.RingGeometry(0.06, 0.62, 32);
  private pickupRingGeo = new THREE.TorusGeometry(0.052, 0.0028, 6, 26);
  private elapsed = 0;

  constructor() {
    this.scorchTex = createScorchTexture();
    this.shockwaveTex = createShockwaveTexture();
    this.flashStarTex = createFlashStarTexture();
    const firePuffTex = createFireballPuffTexture();
    const sparkStreakTex = createSparkStreakTexture();

    this.contactShadowGeo.rotateX(-Math.PI / 2);
    this.holoPadGeo.rotateX(-Math.PI / 2);
    this.contactShadowMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
    });
    this.tntMat = new THREE.MeshLambertMaterial({
      map: createTntTexture(),
    });

    // Pre-cache crisp floating powerup medallion & holo-pad materials
    for (const type of POWERUP_LIST) {
      const meta = POWERUP_META[type];
      this.badgeMats.set(
        type,
        new THREE.SpriteMaterial({
          map: createPowerupBadgeTexture(type),
          transparent: true,
          depthWrite: false,
        }),
      );
      this.holoPadMats.set(
        type,
        new THREE.MeshBasicMaterial({
          map: createHoloPadTexture(meta.color),
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
    }

    const quadGeo = new THREE.PlaneGeometry(1, 1);

    // 1. Dark billowing smoke layer (drawn beneath additive flames)
    const smokeMat = new THREE.MeshBasicMaterial({
      map: firePuffTex,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    this.smokeMesh = new THREE.InstancedMesh(quadGeo, smokeMat, MAX_SMOKE_PARTICLES);
    this.smokeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.smokeMesh.frustumCulled = false;
    this.smokeMesh.renderOrder = 2;
    for (let i = 0; i < MAX_SMOKE_PARTICLES; i++) {
      this.smokePool.push(this.makeDeadParticle());
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.smokeMesh.setMatrixAt(i, this.dummy.matrix);
      this.smokeMesh.setColorAt(i, new THREE.Color(0x2a2630));
    }
    this.group.add(this.smokeMesh);

    // 2. Volumetric additive billowing fire layer
    const fireMat = new THREE.MeshBasicMaterial({
      map: firePuffTex,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.fireMesh = new THREE.InstancedMesh(quadGeo, fireMat, MAX_FIRE_PARTICLES);
    this.fireMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.fireMesh.frustumCulled = false;
    this.fireMesh.renderOrder = 3;
    for (let i = 0; i < MAX_FIRE_PARTICLES; i++) {
      this.firePool.push(this.makeDeadParticle());
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.fireMesh.setMatrixAt(i, this.dummy.matrix);
      this.fireMesh.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.group.add(this.fireMesh);

    // 3. Glowing spark streak billboards
    const sparkMat = new THREE.MeshBasicMaterial({
      map: sparkStreakTex,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkMesh = new THREE.InstancedMesh(quadGeo, sparkMat, MAX_SPARK_PARTICLES);
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.renderOrder = 4;
    for (let i = 0; i < MAX_SPARK_PARTICLES; i++) {
      this.sparkPool.push(this.makeDeadParticle());
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
      this.sparkMesh.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.group.add(this.sparkMesh);

    // 4. Crisp initial detonation flash sprites
    for (let i = 0; i < MAX_FLASHES; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.flashStarTex,
        color: 0xfff5d6,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 5;
      this.group.add(sprite);
      this.flashes.push({ sprite, mat, age: 0, life: 0.16, maxScale: 0.5, active: false });
    }

    // 5. Textured plasma/thermal shockwave planes flat on the felt
    const swGeo = new THREE.PlaneGeometry(2, 2);
    swGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.shockwaveTex,
        color: 0xffb347,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(swGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 1;
      this.group.add(mesh);
      this.shockwaves.push({ mesh, mat, age: 0, life: 0.45, maxScale: 0.5, active: false });
    }

    // 6. Scorch decal pool
    const scorchGeo = new THREE.PlaneGeometry(1, 1);
    scorchGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_SCORCHES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.scorchTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(scorchGeo, mat);
      mesh.position.y = 0.0014 + i * 0.00012;
      mesh.visible = false;
      this.group.add(mesh);
      this.scorches.push({ mesh, mat, age: 0, life: 28, active: false });
    }

    // 7. Always-visible explosion point light (never toggled -> zero shader recompiles!)
    for (let i = 0; i < MAX_FLASH_LIGHTS; i++) {
      const light = new THREE.PointLight(0xff7722, 0, 3.6, 2);
      light.visible = true;
      light.position.set(0, 0.35, 0);
      this.group.add(light);
      this.flashLights.push({ light, age: 1, life: 0.38, peakIntensity: 0 });
    }
  }

  private makeDeadParticle(): Particle {
    return {
      active: false,
      x: 0, y: -10, z: 0,
      vx: 0, vy: 0, vz: 0,
      age: 0, life: 1,
      sizeStart: 0.02, sizeEnd: 0,
      rot: 0, rotSpeed: 0,
      color: new THREE.Color(0xffffff),
      gravity: 0, drag: 0.95,
    };
  }

  resetAll(): void {
    for (const p of this.firePool) p.active = false;
    for (const p of this.smokePool) p.active = false;
    for (const p of this.sparkPool) p.active = false;
    this.activeFireCount = 0;
    this.activeSmokeCount = 0;
    this.activeSparkCount = 0;
    for (const sw of this.shockwaves) { sw.active = false; sw.mesh.visible = false; }
    for (const fl of this.flashes) { fl.active = false; fl.sprite.visible = false; }
    for (const sc of this.scorches) { sc.active = false; sc.mesh.visible = false; }
    for (const fl of this.flashLights) { fl.age = fl.life; fl.light.intensity = 0; }
    for (const m of this.mineMeshes.values()) this.group.remove(m);
    for (const w of this.wellMeshes.values()) this.group.remove(w);
    for (const o of this.pickupMeshes.values()) this.group.remove(o);
    for (const c of this.tntMeshes.values()) this.group.remove(c);
    this.mineMeshes.clear();
    this.wellMeshes.clear();
    this.pickupMeshes.clear();
    this.tntMeshes.clear();
  }

  spawnExplosion(kind: 'mine' | 'tnt', x: number, y: number, z: number, radius: number): void {
    const isTnt = kind === 'tnt';
    const fireCount = isTnt ? 14 : 9;
    const smokeCount = isTnt ? 10 : 6;
    const sparkCount = isTnt ? 28 : 18;

    // Volumetric billowing fire puffs (hot white -> orange -> ember red)
    for (let i = 0; i < fireCount; i++) {
      const p = this.firePool[this.fireCursor++ % MAX_FIRE_PARTICLES];
      if (!p.active) this.activeFireCount++;
      const ang = Math.random() * Math.PI * 2;
      const elev = Math.random() * Math.PI * 0.48;
      const sp = (isTnt ? 0.95 : 0.72) * (0.2 + Math.random() * 0.85);
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.06;
      p.y = y + 0.02 + Math.random() * 0.04;
      p.z = z + (Math.random() - 0.5) * 0.06;
      p.vx = Math.cos(ang) * Math.cos(elev) * sp;
      p.vy = Math.sin(elev) * sp + (isTnt ? 0.82 : 0.55);
      p.vz = Math.sin(ang) * Math.cos(elev) * sp;
      p.age = 0;
      p.life = (isTnt ? 0.48 : 0.38) + Math.random() * 0.24;
      p.sizeStart = (isTnt ? 0.14 : 0.10) + Math.random() * 0.06;
      p.sizeEnd = p.sizeStart * 1.95;
      p.rot = Math.random() * Math.PI * 2;
      p.rotSpeed = (Math.random() - 0.5) * 3.2;
      p.gravity = -0.35;
      p.drag = 0.90;
      p.color.copy(this.colorHot);
    }

    // Dark rising smoke plumes for contrast & cinematic depth
    for (let i = 0; i < smokeCount; i++) {
      const p = this.smokePool[this.smokeCursor++ % MAX_SMOKE_PARTICLES];
      if (!p.active) this.activeSmokeCount++;
      const ang = Math.random() * Math.PI * 2;
      const sp = (isTnt ? 0.65 : 0.48) * (0.2 + Math.random() * 0.8);
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.09;
      p.y = y + 0.04 + Math.random() * 0.06;
      p.z = z + (Math.random() - 0.5) * 0.09;
      p.vx = Math.cos(ang) * sp;
      p.vy = (isTnt ? 0.72 : 0.52) + Math.random() * 0.45;
      p.vz = Math.sin(ang) * sp;
      p.age = 0;
      p.life = (isTnt ? 0.88 : 0.68) + Math.random() * 0.45;
      p.sizeStart = (isTnt ? 0.15 : 0.11) + Math.random() * 0.07;
      p.sizeEnd = p.sizeStart * 2.4;
      p.rot = Math.random() * Math.PI * 2;
      p.rotSpeed = (Math.random() - 0.5) * 1.5;
      p.gravity = -0.22;
      p.drag = 0.93;
      p.color.copy(i % 2 === 0 ? this.colorSmokeDark : this.colorSmokeMid);
    }

    // Blazing spark streaks
    for (let i = 0; i < sparkCount; i++) {
      const p = this.sparkPool[this.sparkCursor++ % MAX_SPARK_PARTICLES];
      if (!p.active) this.activeSparkCount++;
      const ang = Math.random() * Math.PI * 2;
      const elev = 0.18 + Math.random() * 1.05;
      const sp = (isTnt ? 3.8 : 2.9) * (0.35 + Math.random() * 0.85);
      p.active = true;
      p.x = x;
      p.y = y + 0.02;
      p.z = z;
      p.vx = Math.cos(ang) * Math.cos(elev) * sp;
      p.vy = Math.sin(elev) * sp + 0.95;
      p.vz = Math.sin(ang) * Math.cos(elev) * sp;
      p.age = 0;
      p.life = 0.28 + Math.random() * 0.36;
      p.sizeStart = isTnt ? 0.068 : 0.052;
      p.sizeEnd = 0.012;
      p.rot = Math.random() * Math.PI * 2;
      p.rotSpeed = (Math.random() - 0.5) * 6;
      p.gravity = -9.8;
      p.drag = 0.965;
      p.color.setHex(Math.random() < 0.5 ? 0xffe49e : isTnt ? 0xff4d24 : 0xff9a3d);
    }

    // Crisp detonation flash glare sprite
    const fl = this.flashes[this.flashSpriteCursor++ % MAX_FLASHES];
    fl.active = true;
    fl.age = 0;
    fl.life = isTnt ? 0.18 : 0.13;
    fl.maxScale = isTnt ? 0.72 : 0.52;
    fl.sprite.position.set(x, y + 0.06, z);
    fl.sprite.scale.set(0.18, 0.18, 1);
    fl.mat.color.setHex(isTnt ? 0xfff0c2 : 0xffdca8);
    fl.mat.opacity = 1;
    fl.sprite.visible = true;

    // Textured plasma/thermal shockwave ring on the felt
    const sw = this.shockwaves.find((s) => !s.active) ?? this.shockwaves[0];
    sw.active = true;
    sw.age = 0;
    sw.life = isTnt ? 0.44 : 0.34;
    sw.maxScale = radius * 1.15;
    sw.mesh.position.set(x, 0.014, z);
    sw.mesh.scale.set(0.06, 1, 0.06);
    sw.mesh.visible = true;
    sw.mat.color.setHex(isTnt ? 0xff6b2b : 0xffb347);
    sw.mat.opacity = 0.95;

    // Persistent fading scorch decal on the emerald felt
    const sc = this.scorches[this.scorchCursor++ % MAX_SCORCHES];
    sc.active = true;
    sc.age = 0;
    sc.life = 28;
    const sSize = radius * (isTnt ? 1.12 : 0.9);
    sc.mesh.position.x = x;
    sc.mesh.position.z = z;
    sc.mesh.rotation.y = Math.random() * Math.PI * 2;
    sc.mesh.scale.set(sSize, sSize, 1);
    sc.mesh.visible = true;
    sc.mat.opacity = isTnt ? 0.85 : 0.65;

    // Animate intensity on always-visible explosion point light
    const light = this.flashLights[this.flashLightCursor++ % MAX_FLASH_LIGHTS];
    light.light.position.set(x, 0.28, z);
    light.light.color.setHex(isTnt ? 0xff5a18 : 0xff922b);
    light.age = 0;
    light.life = isTnt ? 0.38 : 0.26;
    light.peakIntensity = isTnt ? 15 : 10;
    light.light.intensity = light.peakIntensity;
  }

  spawnSplitBurst(x: number, y: number, z: number): void {
    for (let i = 0; i < 18; i++) {
      const p = this.sparkPool[this.sparkCursor++ % MAX_SPARK_PARTICLES];
      if (!p.active) this.activeSparkCount++;
      const ang = Math.random() * Math.PI * 2;
      const sp = 0.8 + Math.random() * 2.1;
      p.active = true;
      p.x = x; p.y = y + 0.02; p.z = z;
      p.vx = Math.cos(ang) * sp;
      p.vy = 0.5 + Math.random() * 1.1;
      p.vz = Math.sin(ang) * sp;
      p.age = 0; p.life = 0.32 + Math.random() * 0.2;
      p.sizeStart = 0.056; p.sizeEnd = 0.01;
      p.rot = Math.random() * Math.PI * 2; p.rotSpeed = 4;
      p.gravity = -3.8; p.drag = 0.94;
      p.color.setHex(i % 2 === 0 ? 0x22d3ee : 0xe0f2fe);
    }
    const fl = this.flashes[this.flashSpriteCursor++ % MAX_FLASHES];
    fl.active = true; fl.age = 0; fl.life = 0.14; fl.maxScale = 0.36;
    fl.sprite.position.set(x, y + 0.03, z);
    fl.mat.color.setHex(0x67e8f9);
    fl.sprite.visible = true;

    const sw = this.shockwaves.find((s) => !s.active) ?? this.shockwaves[0];
    sw.active = true; sw.age = 0; sw.life = 0.28; sw.maxScale = 0.28;
    sw.mesh.position.set(x, 0.014, z);
    sw.mesh.visible = true;
    sw.mat.color.setHex(0x22d3ee);
    sw.mat.opacity = 0.9;
  }

  spawnPickupBurst(x: number, z: number, colorHex: number): void {
    for (let i = 0; i < 16; i++) {
      const p = this.sparkPool[this.sparkCursor++ % MAX_SPARK_PARTICLES];
      if (!p.active) this.activeSparkCount++;
      const ang = (i / 16) * Math.PI * 2;
      const sp = 0.7 + Math.random() * 1.1;
      p.active = true;
      p.x = x; p.y = 0.04; p.z = z;
      p.vx = Math.cos(ang) * sp;
      p.vy = 0.7 + Math.random() * 0.9;
      p.vz = Math.sin(ang) * sp;
      p.age = 0; p.life = 0.36 + Math.random() * 0.14;
      p.sizeStart = 0.052; p.sizeEnd = 0.008;
      p.rot = Math.random() * Math.PI * 2; p.rotSpeed = 3;
      p.gravity = -2.8; p.drag = 0.95;
      p.color.setHex(colorHex);
    }
    const sw = this.shockwaves.find((s) => !s.active) ?? this.shockwaves[0];
    sw.active = true; sw.age = 0; sw.life = 0.28; sw.maxScale = 0.22;
    sw.mesh.position.set(x, 0.012, z);
    sw.mesh.visible = true;
    sw.mat.color.setHex(colorHex);
    sw.mat.opacity = 0.85;
  }

  spawnPocketPop(x: number, z: number): void {
    for (let i = 0; i < 10; i++) {
      const p = this.sparkPool[this.sparkCursor++ % MAX_SPARK_PARTICLES];
      if (!p.active) this.activeSparkCount++;
      const ang = Math.random() * Math.PI * 2;
      const sp = 0.4 + Math.random() * 0.8;
      p.active = true;
      p.x = x; p.y = 0.02; p.z = z;
      p.vx = Math.cos(ang) * sp;
      p.vy = 0.65 + Math.random() * 0.55;
      p.vz = Math.sin(ang) * sp;
      p.age = 0; p.life = 0.28;
      p.sizeStart = 0.04; p.sizeEnd = 0.006;
      p.rot = Math.random() * Math.PI * 2; p.rotSpeed = 3;
      p.gravity = -3.4; p.drag = 0.94;
      p.color.setHex(0xf472b6);
    }
  }

  syncEntities(
    mines: MineEntity[],
    wells: GravityWellEntity[],
    pickups: PickupOrb[],
    tntCrates: TntCrateEntity[],
  ): void {
    // Sync Mines
    const activeMineIds = new Set<number>();
    for (const m of mines) {
      if (m.detonated) continue;
      activeMineIds.add(m.id);
      let g = this.mineMeshes.get(m.id);
      if (!g) {
        g = new THREE.Group();
        const body = new THREE.Mesh(this.mineBodyGeo, this.mineBodyMat);
        g.add(body);
        const ledMat = new THREE.MeshBasicMaterial({ color: 0xff2222 });
        const led = new THREE.Mesh(this.mineCapGeo, ledMat);
        led.position.y = 0.011;
        led.name = 'led';
        g.add(led);
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0xff5a1f,
          transparent: true,
          opacity: 0.45,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const ring = new THREE.Mesh(this.mineRingGeo, ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = -0.012;
        ring.name = 'ring';
        g.add(ring);
        this.group.add(g);
        this.mineMeshes.set(m.id, g);
      }
      g.position.set(m.x, m.y, m.z);
      const led = g.getObjectByName('led') as THREE.Mesh | undefined;
      const ring = g.getObjectByName('ring') as THREE.Mesh | undefined;
      const blinkRate = m.fuseTimer !== null ? 36 : m.armed ? 9 : 4;
      const blink = Math.sin(this.elapsed * blinkRate + m.id) > 0;
      if (led) {
        (led.material as THREE.MeshBasicMaterial).color.setHex(
          m.armed ? (blink ? 0xff2222 : 0x550000) : 0xfacc15,
        );
      }
      if (ring) {
        const pulse = m.armed ? 1 + Math.sin(this.elapsed * 7 + m.id) * 0.08 : 0.7;
        ring.scale.set(pulse, pulse, 1);
        (ring.material as THREE.MeshBasicMaterial).opacity = m.armed ? (blink ? 0.55 : 0.2) : 0.12;
      }
    }
    for (const [id, g] of this.mineMeshes) {
      if (!activeMineIds.has(id)) {
        this.group.remove(g);
        this.mineMeshes.delete(id);
      }
    }

    // Sync Gravity Wells
    const activeWellIds = new Set<number>();
    for (const w of wells) {
      activeWellIds.add(w.id);
      let g = this.wellMeshes.get(w.id);
      if (!g) {
        g = new THREE.Group();
        const fieldMat = new THREE.MeshBasicMaterial({
          color: 0xa855f7,
          transparent: true,
          opacity: 0.22,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const field = new THREE.Mesh(this.wellFieldGeo, fieldMat);
        field.rotation.x = -Math.PI / 2;
        field.position.y = 0.008;
        g.add(field);

        const coreMat = new THREE.MeshBasicMaterial({ color: 0x090112 });
        const core = new THREE.Mesh(this.wellCoreGeo, coreMat);
        core.position.y = 0.04;
        g.add(core);

        const r1 = new THREE.Mesh(
          this.wellRingGeo,
          new THREE.MeshBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending }),
        );
        r1.rotation.x = Math.PI / 2;
        r1.position.y = 0.028;
        r1.name = 'r1';
        g.add(r1);

        const r2 = new THREE.Mesh(
          this.wellRingGeo,
          new THREE.MeshBasicMaterial({ color: 0xf472b6, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending }),
        );
        r2.rotation.x = Math.PI / 2.4;
        r2.position.y = 0.042;
        r2.scale.set(0.65, 0.65, 0.65);
        r2.name = 'r2';
        g.add(r2);

        this.group.add(g);
        this.wellMeshes.set(w.id, g);
      }
      g.position.set(w.x, 0, w.z);
      const fade = Math.min(1, w.remaining / 0.45);
      const scale = 0.85 + Math.sin(this.elapsed * 12) * 0.06;
      g.scale.set(fade * scale, fade, fade * scale);
      const r1 = g.getObjectByName('r1');
      const r2 = g.getObjectByName('r2');
      if (r1) r1.rotation.z = this.elapsed * 5.2;
      if (r2) r2.rotation.z = -this.elapsed * 7.8;

      if (Math.random() < 0.4) {
        const p = this.sparkPool[this.sparkCursor++ % MAX_SPARK_PARTICLES];
        if (!p.active) this.activeSparkCount++;
        const a = Math.random() * Math.PI * 2;
        const rr = 0.12 + Math.random() * 0.42;
        p.active = true;
        p.x = w.x + Math.cos(a) * rr;
        p.y = 0.022 + Math.random() * 0.05;
        p.z = w.z + Math.sin(a) * rr;
        p.vx = -Math.cos(a) * 1.1 - Math.sin(a) * 0.9;
        p.vy = 0.1;
        p.vz = -Math.sin(a) * 1.1 + Math.cos(a) * 0.9;
        p.age = 0; p.life = 0.28;
        p.sizeStart = 0.036; p.sizeEnd = 0.008;
        p.rot = a; p.rotSpeed = 2;
        p.gravity = 0; p.drag = 0.96;
        p.color.setHex(Math.random() < 0.5 ? 0xc084fc : 0x38bdf8);
      }
    }
    for (const [id, g] of this.wellMeshes) {
      if (!activeWellIds.has(id)) {
        this.group.remove(g);
        this.wellMeshes.delete(id);
      }
    }

    // Sync Modern 3D Powerup Pickups: ground holo-pad + floating glowing icon medallion + halo ring
    const activePickupIds = new Set<number>();
    for (const o of pickups) {
      if (o.collected) continue;
      activePickupIds.add(o.id);
      let g = this.pickupMeshes.get(o.id);
      if (!g) {
        const meta = POWERUP_META[o.type];
        g = new THREE.Group();

        const pad = new THREE.Mesh(this.holoPadGeo, this.holoPadMats.get(o.type)!);
        pad.position.y = 0.0028;
        pad.name = 'pad';
        g.add(pad);

        const badge = new THREE.Sprite(this.badgeMats.get(o.type)!);
        badge.scale.set(0.105, 0.105, 1);
        badge.position.y = 0.064;
        badge.renderOrder = 3;
        badge.name = 'badge';
        g.add(badge);

        const ring = new THREE.Mesh(
          this.pickupRingGeo,
          new THREE.MeshBasicMaterial({
            color: meta.colorHex,
            transparent: true,
            opacity: 0.72,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        ring.rotation.x = Math.PI / 2.25;
        ring.position.y = 0.064;
        ring.name = 'ring';
        g.add(ring);

        this.group.add(g);
        this.pickupMeshes.set(o.id, g);
      }
      const bob = Math.sin(this.elapsed * 3.4 + o.id) * 0.011;
      g.position.set(o.x, 0, o.z);
      const pad = g.getObjectByName('pad');
      const badge = g.getObjectByName('badge');
      const ring = g.getObjectByName('ring');
      if (pad) pad.rotation.y = this.elapsed * 1.15 + o.id;
      if (badge) badge.position.y = 0.064 + bob;
      if (ring) {
        ring.position.y = 0.064 + bob;
        ring.rotation.z = -this.elapsed * 2.6;
        ring.rotation.x = Math.PI / 2.25 + Math.sin(this.elapsed * 1.8 + o.id) * 0.25;
      }
    }
    for (const [id, g] of this.pickupMeshes) {
      if (!activePickupIds.has(id)) {
        this.group.remove(g);
        this.pickupMeshes.delete(id);
      }
    }

    // Sync TNT Crates
    const activeTntIds = new Set<number>();
    for (const c of tntCrates) {
      if (c.detonated) continue;
      activeTntIds.add(c.id);
      let g = this.tntMeshes.get(c.id);
      if (!g) {
        g = new THREE.Group();
        const box = new THREE.Mesh(this.tntGeo, this.tntMat.clone());
        box.position.y = 0.042;
        box.name = 'box';
        g.add(box);
        const sh = new THREE.Mesh(this.contactShadowGeo, this.contactShadowMat);
        sh.position.y = 0.0012;
        g.add(sh);
        this.group.add(g);
        this.tntMeshes.set(c.id, g);
      }
      const shake = c.fuseTimer !== null || c.rattleTimer > 0 ? 0.008 : 0;
      g.position.set(
        c.x + (Math.random() - 0.5) * shake,
        0,
        c.z + (Math.random() - 0.5) * shake,
      );
      const box = g.getObjectByName('box') as THREE.Mesh | undefined;
      if (box) {
        const mat = box.material as THREE.MeshLambertMaterial;
        if (c.fuseTimer !== null) {
          const flash = Math.sin(this.elapsed * 45) > 0;
          mat.emissive.setHex(flash ? 0xff4400 : 0x220000);
          mat.emissiveIntensity = flash ? 1.1 : 0.2;
        } else {
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity = 0;
        }
      }
    }
    for (const [id, g] of this.tntMeshes) {
      if (!activeTntIds.has(id)) {
        this.group.remove(g);
        this.tntMeshes.delete(id);
      }
    }
  }

  update(dt: number, cameraQuat?: THREE.Quaternion): void {
    this.elapsed += dt;

    // Update billowing dark smoke layer
    if (this.activeSmokeCount > 0) {
      let dirty = false;
      for (let i = 0; i < MAX_SMOKE_PARTICLES; i++) {
        const p = this.smokePool[i];
        if (!p.active) continue;
        dirty = true;
        p.age += dt;
        if (p.age >= p.life) {
          p.active = false;
          this.activeSmokeCount = Math.max(0, this.activeSmokeCount - 1);
          this.dummy.scale.set(0, 0, 0);
          this.dummy.updateMatrix();
          this.smokeMesh.setMatrixAt(i, this.dummy.matrix);
          continue;
        }
        const t = p.age / p.life;
        p.vy -= p.gravity * dt;
        p.vx *= p.drag;
        p.vy *= p.drag;
        p.vz *= p.drag;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rot += p.rotSpeed * dt;
        const sz = (p.sizeStart + (p.sizeEnd - p.sizeStart) * Math.sqrt(t)) * (t > 0.72 ? (1 - (t - 0.72) / 0.28) : 1);
        this.dummy.position.set(p.x, p.y, p.z);
        if (cameraQuat) {
          this.spinQuat.setFromAxisAngle(this.zAxis, p.rot);
          this.dummy.quaternion.copy(cameraQuat).multiply(this.spinQuat);
        }
        this.dummy.scale.set(sz, sz, 1);
        this.dummy.updateMatrix();
        this.smokeMesh.setMatrixAt(i, this.dummy.matrix);
        this.smokeMesh.setColorAt(i, p.color);
      }
      if (dirty) {
        this.smokeMesh.instanceMatrix.needsUpdate = true;
        if (this.smokeMesh.instanceColor) this.smokeMesh.instanceColor.needsUpdate = true;
      }
    }

    // Update additive billowing fire layer (white-hot -> orange -> ember red -> fade)
    if (this.activeFireCount > 0) {
      let fireDirty = false;
      for (let i = 0; i < MAX_FIRE_PARTICLES; i++) {
        const p = this.firePool[i];
        if (!p.active) continue;
        fireDirty = true;
        p.age += dt;
        if (p.age >= p.life) {
          p.active = false;
          this.activeFireCount = Math.max(0, this.activeFireCount - 1);
          this.dummy.scale.set(0, 0, 0);
          this.dummy.updateMatrix();
          this.fireMesh.setMatrixAt(i, this.dummy.matrix);
          continue;
        }
        const t = p.age / p.life;
        p.vy -= p.gravity * dt;
        p.vx *= p.drag;
        p.vy *= p.drag;
        p.vz *= p.drag;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rot += p.rotSpeed * dt;
        const sz = (p.sizeStart + (p.sizeEnd - p.sizeStart) * Math.sqrt(t)) * (1 - t * 0.35);
        this.dummy.position.set(p.x, p.y, p.z);
        if (cameraQuat) {
          this.spinQuat.setFromAxisAngle(this.zAxis, p.rot);
          this.dummy.quaternion.copy(cameraQuat).multiply(this.spinQuat);
        }
        this.dummy.scale.set(sz, sz, 1);
        this.dummy.updateMatrix();
        this.fireMesh.setMatrixAt(i, this.dummy.matrix);

        if (t < 0.32) {
          this.tmpColor.copy(this.colorHot).lerp(this.colorOrange, t / 0.32);
        } else {
          this.tmpColor.copy(this.colorOrange).lerp(this.colorEmber, (t - 0.32) / 0.68);
        }
        this.tmpColor.multiplyScalar(1 - t * t * 0.88);
        this.fireMesh.setColorAt(i, this.tmpColor);
      }
      if (fireDirty) {
        this.fireMesh.instanceMatrix.needsUpdate = true;
        if (this.fireMesh.instanceColor) this.fireMesh.instanceColor.needsUpdate = true;
      }
    }

    // Update glowing spark streak billboards
    if (this.activeSparkCount > 0) {
      let sparkDirty = false;
      for (let i = 0; i < MAX_SPARK_PARTICLES; i++) {
        const p = this.sparkPool[i];
        if (!p.active) continue;
        sparkDirty = true;
        p.age += dt;
        if (p.age >= p.life) {
          p.active = false;
          this.activeSparkCount = Math.max(0, this.activeSparkCount - 1);
          this.dummy.scale.set(0, 0, 0);
          this.dummy.updateMatrix();
          this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
          continue;
        }
        const t = p.age / p.life;
        p.vy += p.gravity * dt;
        p.vx *= p.drag;
        p.vz *= p.drag;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.y < 0.008) { p.y = 0.008; p.vy = Math.abs(p.vy) * 0.45; }
        p.rot += p.rotSpeed * dt;
        const sz = p.sizeStart + (p.sizeEnd - p.sizeStart) * t;
        this.dummy.position.set(p.x, p.y, p.z);
        if (cameraQuat) {
          this.spinQuat.setFromAxisAngle(this.zAxis, p.rot);
          this.dummy.quaternion.copy(cameraQuat).multiply(this.spinQuat);
        }
        this.dummy.scale.set(sz * 1.45, sz * 0.72, 1);
        this.dummy.updateMatrix();
        this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
        this.tmpColor.copy(p.color).multiplyScalar(1 - t * 0.55);
        this.sparkMesh.setColorAt(i, this.tmpColor);
      }
      if (sparkDirty) {
        this.sparkMesh.instanceMatrix.needsUpdate = true;
        if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
      }
    }

    // Update detonation flash sprites
    for (const fl of this.flashes) {
      if (!fl.active) continue;
      fl.age += dt;
      if (fl.age >= fl.life) {
        fl.active = false;
        fl.sprite.visible = false;
        continue;
      }
      const t = fl.age / fl.life;
      const s = 0.16 + fl.maxScale * Math.pow(t, 0.45);
      fl.sprite.scale.set(s, s, 1);
      fl.mat.opacity = Math.pow(1 - t, 1.8);
    }

    // Update textured thermal shockwaves
    for (const sw of this.shockwaves) {
      if (!sw.active) continue;
      sw.age += dt;
      if (sw.age >= sw.life) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      const t = sw.age / sw.life;
      const ease = 1 - Math.pow(1 - t, 3);
      const s = 0.05 + sw.maxScale * ease;
      sw.mesh.scale.set(s, 1, s);
      sw.mat.opacity = Math.pow(1 - t, 1.35) * 0.92;
    }

    // Update scorch decals
    for (const sc of this.scorches) {
      if (!sc.active) continue;
      sc.age += dt;
      if (sc.age >= sc.life) {
        sc.active = false;
        sc.mesh.visible = false;
        continue;
      }
      if (sc.age > sc.life * 0.65) {
        const ft = (sc.age - sc.life * 0.65) / (sc.life * 0.35);
        sc.mat.opacity = Math.max(0, (1 - ft) * 0.7);
      }
    }

    // Update flash lights (intensity only; never toggle visible!)
    for (const fl of this.flashLights) {
      if (fl.light.intensity <= 0.001) continue;
      fl.age += dt;
      if (fl.age >= fl.life) {
        fl.light.intensity = 0;
        continue;
      }
      const t = fl.age / fl.life;
      fl.light.intensity = fl.peakIntensity * Math.pow(1 - t, 2);
    }
  }
}
