import * as THREE from 'three';
import { BALL_COLORS, PowerupType } from '../config.ts';

function configureTex(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1, srgb = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = repeatX > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeatY > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  if (repeatX > 1 || repeatY > 1) tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createBallTexture(num: number): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  if (num === 0) {
    // Crisp ivory cue ball with tiny red measles dot so spin/rolling is visually readable
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ef4444';
    for (const [cx, cy] of [[w * 0.25, h * 0.5], [w * 0.75, h * 0.5], [w * 0.5, h * 0.2], [w * 0.5, h * 0.8]]) {
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.fill();
    }
    return configureTex(canvas);
  }

  const color = BALL_COLORS[num]?.hex ?? '#e5e7eb';
  const isStripe = num >= 9 && num <= 15;

  if (isStripe) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(0, h * 0.22, w, h * 0.56);
    // Subtle gold/dark pinstripe edge for crisp definition
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(0, h * 0.22, w, 3);
    ctx.fillRect(0, h * 0.78 - 3, w, 3);
  } else {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
  }

  // Two opposing white number medallions on the equator (front & back hemispheres)
  const label = String(num);
  for (const cx of [w * 0.25, w * 0.75]) {
    const cy = h * 0.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 40, 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(15,23,42,0.22)';
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = num >= 10 ? '900 44px "Inter", "Segoe UI", Arial, sans-serif' : '900 50px "Inter", "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy + 2);
  }

  // Subtle glossy shading hint
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, 'rgba(255,255,255,0.06)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  return configureTex(canvas);
}

export function createFeltTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Rich tournament emerald felt with subtle center overhead pool glow
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, h * 0.58);
  grad.addColorStop(0, '#107a49');
  grad.addColorStop(0.65, '#0b5c37');
  grad.addColorStop(1, '#074027');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle woven nap grain
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * 14;
    d[i] = Math.max(0, Math.min(255, d[i] + n * 0.5));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n * 0.6));
  }
  ctx.putImageData(imgData, 0, 0);

  // Tournament markings: head-string (z = +0.62 -> 75% down canvas) and foot/head spots
  const headLineY = h * 0.75;
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(28, headLineY);
  ctx.lineTo(w - 28, headLineY);
  ctx.stroke();

  // Subtle "D" baulk arc hint
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(w * 0.5, headLineY, 62, 0, Math.PI, false);
  ctx.stroke();

  // Foot spot (z = -0.62 -> 25% down canvas)
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.25, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.25, 2.5, 0, Math.PI * 2);
  ctx.fill();

  // Subtle center PINP watermark on felt
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  ctx.font = 'italic 900 84px "Inter", "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('pinp!', 0, 0);
  ctx.restore();

  return configureTex(canvas);
}

export function createWoodTexture(base = '#3f1e14', streak = '#240f09'): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = streak;
  for (let i = 0; i < 120; i++) {
    const y = (i / 120) * h;
    ctx.globalAlpha = 0.14 + Math.random() * 0.24;
    ctx.lineWidth = 1 + Math.random() * 4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= w; x += 64) {
      ctx.lineTo(x, y + Math.sin(x * 0.015 + i * 0.35) * 6);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return configureTex(canvas, 2, 1);
}

export function createTntTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Crimson wood planks
  ctx.fillStyle = '#b91c1c';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 64) {
    ctx.fillStyle = y % 128 === 0 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.06)';
    ctx.fillRect(0, y, size, 62);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(0, y + 62, size, 2);
  }

  // Dark wooden frame border
  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, size - 22, size - 22);

  // Cream label band
  ctx.fillStyle = '#fef3c7';
  ctx.fillRect(24, size * 0.30, size - 48, size * 0.40);
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 5;
  ctx.strokeRect(24, size * 0.30, size - 48, size * 0.40);

  // Bold TNT stencil
  ctx.fillStyle = '#111827';
  ctx.font = '900 78px "Impact", "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TNT', size * 0.5, size * 0.51);

  return configureTex(canvas);
}

export function createScorchTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 12, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(8, 6, 4, 0.92)');
  grad.addColorStop(0.35, 'rgba(18, 12, 8, 0.72)');
  grad.addColorStop(0.68, 'rgba(30, 18, 10, 0.28)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Irregular soot rays
  ctx.save();
  ctx.translate(size / 2, size / 2);
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
    const len = 70 + Math.random() * 52;
    const rg = ctx.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
    rg.addColorStop(0, 'rgba(10, 8, 6, 0.6)');
    rg.addColorStop(1, 'rgba(10, 8, 6, 0)');
    ctx.strokeStyle = rg;
    ctx.lineWidth = 6 + Math.random() * 10;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    ctx.stroke();
  }
  ctx.restore();

  return configureTex(canvas);
}

export function createFloorTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#18141f';
  ctx.fillRect(0, 0, size, size);

  // Moody dark hardwood planks for pool lounge vibe
  const plankH = 64;
  for (let row = 0; row < size / plankH; row++) {
    const shade = 22 + ((row * 17) % 14);
    ctx.fillStyle = `rgb(${shade + 4}, ${shade}, ${shade + 8})`;
    ctx.fillRect(0, row * plankH, size, plankH - 2);
    ctx.fillStyle = '#0c0a12';
    ctx.fillRect(0, row * plankH + plankH - 2, size, 2);
    const offset = (row % 2) * 160;
    ctx.fillRect((offset + 256) % size, row * plankH, 2, plankH);
  }

  return configureTex(canvas, 6, 6);
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.52)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.24)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return configureTex(canvas, 1, 1, false);
}

/** Multi-lobe organic cloud puff for both additive billowing fireballs and dark rising smoke. */
export function createFireballPuffTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;
  // Overlapping soft radial lobes give an organic, turbulent silhouette
  const lobes: Array<[number, number, number, number]> = [
    [0, 0, 96, 0.92],
    [-34, -22, 68, 0.72],
    [36, -18, 64, 0.68],
    [-26, 30, 62, 0.65],
    [30, 28, 66, 0.70],
    [0, -40, 56, 0.58],
    [0, 38, 52, 0.54],
    [-46, 8, 50, 0.48],
    [48, 6, 48, 0.46],
  ];
  for (const [ox, oy, r, alpha] of lobes) {
    const g = ctx.createRadialGradient(cx + ox, cy + oy, r * 0.08, cx + ox, cy + oy, r);
    g.addColorStop(0, `rgba(255,255,255,${alpha})`);
    g.addColorStop(0.45, `rgba(255,255,255,${alpha * 0.62})`);
    g.addColorStop(0.78, `rgba(255,255,255,${alpha * 0.18})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx + ox, cy + oy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return configureTex(canvas, 1, 1, true);
}

/** Glowing spark flare core with soft bloom streak. */
export function createSparkStreakTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size * 0.5;
  const cy = size * 0.5;

  const halo = ctx.createRadialGradient(cx, cy, 2, cx, cy, 56);
  halo.addColorStop(0, 'rgba(255,255,255,1)');
  halo.addColorStop(0.22, 'rgba(255,245,210,0.92)');
  halo.addColorStop(0.55, 'rgba(255,200,120,0.28)');
  halo.addColorStop(1, 'rgba(255,160,80,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, 56, 0, Math.PI * 2);
  ctx.fill();

  // Horizontal bright ember core
  const streak = ctx.createRadialGradient(cx, cy, 1, cx, cy, 52);
  streak.addColorStop(0, 'rgba(255,255,255,1)');
  streak.addColorStop(0.5, 'rgba(255,235,170,0.55)');
  streak.addColorStop(1, 'rgba(255,200,100,0)');
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1.15, 0.28);
  ctx.fillStyle = streak;
  ctx.beginPath();
  ctx.arc(0, 0, 52, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  return configureTex(canvas, 1, 1, true);
}

/** Crisp initial detonation flash + subtle 4-point star flare. */
export function createFlashStarTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size * 0.5;
  const cy = size * 0.5;

  const core = ctx.createRadialGradient(cx, cy, 4, cx, cy, 122);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(0.24, 'rgba(255,244,185,0.92)');
  core.addColorStop(0.55, 'rgba(255,130,36,0.38)');
  core.addColorStop(1, 'rgba(255,80,10,0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, size, size);

  // Subtle 4-point glare spikes
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 4);
    const sg = ctx.createRadialGradient(0, 0, 2, 0, 0, 118);
    sg.addColorStop(0, 'rgba(255,255,255,0.85)');
    sg.addColorStop(0.35, 'rgba(255,215,130,0.3)');
    sg.addColorStop(1, 'rgba(255,160,60,0)');
    ctx.save();
    ctx.scale(1.0, i % 2 === 0 ? 0.08 : 0.045);
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(0, 0, 118, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  return configureTex(canvas, 1, 1, true);
}

/** High-contrast plasma/thermal shockwave ring with crisp leading crest and feathered trail. */
export function createShockwaveTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size * 0.5;
  const cy = size * 0.5;

  const g = ctx.createRadialGradient(cx, cy, 42, cx, cy, 126);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.08)');
  g.addColorStop(0.76, 'rgba(255,255,255,0.42)');
  g.addColorStop(0.88, 'rgba(255,255,255,1)');
  g.addColorStop(0.95, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, 126, 0, Math.PI * 2);
  ctx.fill();

  return configureTex(canvas, 1, 1, true);
}

/** Glowing segmented holo-pad decal rendered on the felt underneath each powerup pickup. */
export function createHoloPadTexture(colorHex: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size * 0.5;
  const cy = size * 0.5;

  const glow = ctx.createRadialGradient(cx, cy, 8, cx, cy, 118);
  glow.addColorStop(0, `${colorHex}88`);
  glow.addColorStop(0.48, `${colorHex}2e`);
  glow.addColorStop(1, `${colorHex}00`);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, 118, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const start = (i * Math.PI * 2) / 3 + 0.16;
    const end = start + (Math.PI * 2) / 3 - 0.32;
    ctx.beginPath();
    ctx.arc(cx, cy, 98, start, end);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 74, 0, Math.PI * 2);
  ctx.stroke();

  return configureTex(canvas, 1, 1, true);
}

/** Crisp glowing 256x256 floating icon medallion sprite matching the HUD SVG powerup icons. */
export function createPowerupBadgeTexture(type: PowerupType): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size * 0.5;
  const cy = size * 0.5;

  const color =
    type === 'cluster_mines' ? '#ff6a2b' : type === 'gravity_well' ? '#a855f7' : '#22d3ee';
  const bright =
    type === 'cluster_mines' ? '#ffd2a6' : type === 'gravity_well' ? '#f0abfc' : '#cffafe';

  // Soft outer neon halo
  const halo = ctx.createRadialGradient(cx, cy, 58, cx, cy, 124);
  halo.addColorStop(0, `${color}aa`);
  halo.addColorStop(0.58, `${color}38`);
  halo.addColorStop(1, `${color}00`);
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, 124, 0, Math.PI * 2);
  ctx.fill();

  // Dark glossy circular medallion core
  const bg = ctx.createRadialGradient(cx - 18, cy - 26, 8, cx, cy, 88);
  bg.addColorStop(0, '#27293d');
  bg.addColorStop(0.65, '#0f1220');
  bg.addColorStop(1, '#070910');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(cx, cy, 84, 0, Math.PI * 2);
  ctx.fill();

  // Neon rim
  ctx.strokeStyle = color;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, 82, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.42)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 74, -Math.PI * 0.85, -Math.PI * 0.15);
  ctx.stroke();

  ctx.save();
  ctx.translate(cx, cy);
  if (type === 'cluster_mines') {
    // Spiky naval mine silhouette + glowing core + flank cluster dots
    ctx.strokeStyle = bright;
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 28, Math.sin(a) * 28);
      ctx.lineTo(Math.cos(a) * 52, Math.sin(a) * 52);
      ctx.stroke();
    }
    ctx.fillStyle = '#1f2937';
    ctx.strokeStyle = bright;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, 32, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ff3b30';
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff3c4';
    ctx.beginPath();
    ctx.arc(-3, -3, 4.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === 'gravity_well') {
    // 3-arm luminous logarithmic spiral vortex + dark singularity core
    ctx.strokeStyle = bright;
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    for (let arm = 0; arm < 3; arm++) {
      ctx.save();
      ctx.rotate((arm * Math.PI * 2) / 3);
      ctx.beginPath();
      for (let t = 0; t <= 1.001; t += 0.05) {
        const r = 14 + t * 44;
        const a = t * 2.25;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (t === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = '#070210';
    ctx.strokeStyle = '#f5d0fe';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    // Split Shot: cue origin node + 3 crisp forward-fanning energy arrows
    ctx.strokeStyle = bright;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const rays: Array<[number, number]> = [
      [0, -48],
      [-36, -34],
      [36, -34],
    ];
    for (const [tx, ty] of rays) {
      ctx.beginPath();
      ctx.moveTo(0, 32);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      const ang = Math.atan2(ty - 32, tx);
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx - Math.cos(ang - 0.55) * 18, ty - Math.sin(ang - 0.55) * 18);
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx - Math.cos(ang + 0.55) * 18, ty - Math.sin(ang + 0.55) * 18);
      ctx.stroke();
    }
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 32, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  return configureTex(canvas, 1, 1, true);
}
