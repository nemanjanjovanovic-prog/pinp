export type GameMode = 'chaos' | 'classic';
export type PlayerMode = '1p' | '2p';
export type AIDifficulty = 'easy' | 'medium' | 'ruthless';
export type BallType = 'cue' | 'solid' | 'stripe' | 'eight' | 'phantom';
export type PowerupType = 'cluster_mines' | 'gravity_well' | 'split_shot';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CushionSegment {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  nx: number;
  nz: number;
  isJaw: boolean;
}

export interface PocketDef {
  id: number;
  name: string;
  x: number;
  z: number;
  radius: number;
  captureRadius: number;
  pullRadius: number;
  isCorner: boolean;
}

export interface PowerupMeta {
  id: PowerupType;
  name: string;
  shortName: string;
  color: string;
  colorHex: number;
  badge: string;
  iconSvg: string;
  description: string;
}

export const POWERUP_META: Record<PowerupType, PowerupMeta> = {
  cluster_mines: {
    id: 'cluster_mines',
    name: 'Cluster Mines',
    shortName: 'Mines',
    color: '#ff6a2b',
    colorHex: 0xff6a2b,
    badge: 'MINES',
    iconSvg: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><line x1="12" y1="2.5" x2="12" y2="21.5"/><line x1="2.5" y1="12" x2="21.5" y2="12"/><line x1="5.3" y1="5.3" x2="18.7" y2="18.7"/><line x1="18.7" y1="5.3" x2="5.3" y2="18.7"/><circle cx="12" cy="12" r="5.5" fill="#1e293b"/><circle cx="12" cy="12" r="2.1" fill="#ff3b30" stroke="none"/></svg>`,
    description: 'First impact scatters 3 armed proximity mines that blast balls on contact.',
  },
  gravity_well: {
    id: 'gravity_well',
    name: 'Gravity Well',
    shortName: 'Vortex',
    color: '#a855f7',
    colorHex: 0xa855f7,
    badge: 'VORTEX',
    iconSvg: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M12 12c2-3.5 6.5-3.5 7.5 0"/><path d="M12 12c-3.5-2-3.5-6.5 0-7.5"/><path d="M12 12c-2 3.5-6.5 3.5-7.5 0"/><path d="M12 12c3.5 2 3.5 6.5 0 7.5"/><circle cx="12" cy="12" r="2.6" fill="#090112" stroke="#f5d0fe" stroke-width="1.6"/></svg>`,
    description: 'First impact opens a swirling vortex for 2.8s that bends & drags balls inward.',
  },
  split_shot: {
    id: 'split_shot',
    name: 'Split Shot',
    shortName: 'Split',
    color: '#22d3ee',
    colorHex: 0x22d3ee,
    badge: 'SPLIT',
    iconSvg: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="18.5" x2="12" y2="4"/><polyline points="9,7 12,4 15,7"/><line x1="12" y1="18.5" x2="5" y2="6.5"/><polyline points="4.6,10.3 5,6.5 8.5,8"/><line x1="12" y1="18.5" x2="19" y2="6.5"/><polyline points="15.5,8 19,6.5 19.4,10.3"/><circle cx="12" cy="18.5" r="2.4" fill="#f8fafc"/></svg>`,
    description: 'First ball contact splits the cue ball into 3 fanning at ±18°.',
  },
};

export const POWERUP_LIST: PowerupType[] = ['cluster_mines', 'gravity_well', 'split_shot'];

// Exact 2004 PINP table proportions (~1.24m × 2.48m playable felt, regulation 57mm balls)
export const TABLE_WIDTH = 1.24;
export const TABLE_LENGTH = 2.48;
export const TABLE_HALF_W = TABLE_WIDTH / 2;   // 0.62
export const TABLE_HALF_L = TABLE_LENGTH / 2;  // 1.24
export const RAIL_OUTER_W = 0.72;              // outer mahogany rail half-width
export const RAIL_OUTER_L = 1.34;              // outer mahogany rail half-length
export const BALL_RADIUS = 0.0285;
export const BALL_MASS = 0.17;
export const CUSHION_HEIGHT = 0.042;
export const FLOOR_Y = -0.80;
export const HEAD_STRING_Z = 0.62;
export const FOOT_SPOT_Z = -0.62;
export const CUE_START: Vec3 = { x: 0, y: BALL_RADIUS, z: 0.68 };
export const MAX_SHOT_SPEED = 4.65;
export const GRAVITY = -9.81;

export const FIXED_DT = 1 / 240;
export const SPLIT_ANGLE_RAD = (18 * Math.PI) / 180;
export const MINE_BLAST_RADIUS = 0.44;
export const MINE_TRIGGER_RADIUS = 0.068;
export const TNT_HALF_SIZE = 0.042;
export const TNT_BLAST_RADIUS = 0.58;
export const WELL_RADIUS = 0.62;
export const WELL_DURATION = 2.8;
export const PICKUP_RADIUS = 0.042;

export const POCKETS: PocketDef[] = [
  { id: 0, name: 'Top Left', x: -0.625, z: -1.245, radius: 0.068, captureRadius: 0.062, pullRadius: 0.115, isCorner: true },
  { id: 1, name: 'Bottom Left', x: -0.625, z: 1.245, radius: 0.068, captureRadius: 0.062, pullRadius: 0.115, isCorner: true },
  { id: 2, name: 'Bottom Right', x: 0.625, z: 1.245, radius: 0.068, captureRadius: 0.062, pullRadius: 0.115, isCorner: true },
  { id: 3, name: 'Top Right', x: 0.625, z: -1.245, radius: 0.068, captureRadius: 0.062, pullRadius: 0.115, isCorner: true },
  { id: 4, name: 'Mid Left', x: -0.648, z: 0.0, radius: 0.064, captureRadius: 0.058, pullRadius: 0.105, isCorner: false },
  { id: 5, name: 'Mid Right', x: 0.648, z: 0.0, radius: 0.064, captureRadius: 0.058, pullRadius: 0.105, isCorner: false },
];

function makeSegment(x1: number, z1: number, x2: number, z2: number, nxHint: number, nzHint: number, isJaw = false): CushionSegment {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz) || 1;
  let nx = -dz / len;
  let nz = dx / len;
  if (nx * nxHint + nz * nzHint < 0) {
    nx = -nx;
    nz = -nz;
  }
  return { x1, z1, x2, z2, nx, nz, isJaw };
}

const CORNER_GAP = 0.088;
const SIDE_GAP = 0.072;
const JAW_DEPTH = 0.052;
const JAW_FLARE = 0.024;

export const CUSHION_SEGMENTS: CushionSegment[] = [
  // Top rail (z = -TABLE_HALF_L), normal points +Z into table
  makeSegment(-TABLE_HALF_W + CORNER_GAP, -TABLE_HALF_L, TABLE_HALF_W - CORNER_GAP, -TABLE_HALF_L, 0, 1),
  // Bottom rail (z = +TABLE_HALF_L), normal points -Z into table
  makeSegment(-TABLE_HALF_W + CORNER_GAP, TABLE_HALF_L, TABLE_HALF_W - CORNER_GAP, TABLE_HALF_L, 0, -1),

  // Left upper & lower rails (x = -TABLE_HALF_W), normal points +X into table
  makeSegment(-TABLE_HALF_W, -TABLE_HALF_L + CORNER_GAP, -TABLE_HALF_W, -SIDE_GAP, 1, 0),
  makeSegment(-TABLE_HALF_W, SIDE_GAP, -TABLE_HALF_W, TABLE_HALF_L - CORNER_GAP, 1, 0),

  // Right upper & lower rails (x = +TABLE_HALF_W), normal points -X into table
  makeSegment(TABLE_HALF_W, -TABLE_HALF_L + CORNER_GAP, TABLE_HALF_W, -SIDE_GAP, -1, 0),
  makeSegment(TABLE_HALF_W, SIDE_GAP, TABLE_HALF_W, TABLE_HALF_L - CORNER_GAP, -1, 0),

  // Corner pocket angled jaws (gently funnel balls in)
  // Top-left
  makeSegment(-TABLE_HALF_W + CORNER_GAP, -TABLE_HALF_L, -TABLE_HALF_W + CORNER_GAP - JAW_FLARE, -TABLE_HALF_L - JAW_DEPTH, -1, 0.3, true),
  makeSegment(-TABLE_HALF_W, -TABLE_HALF_L + CORNER_GAP, -TABLE_HALF_W - JAW_DEPTH, -TABLE_HALF_L + CORNER_GAP - JAW_FLARE, 0.3, -1, true),
  // Top-right
  makeSegment(TABLE_HALF_W - CORNER_GAP, -TABLE_HALF_L, TABLE_HALF_W - CORNER_GAP + JAW_FLARE, -TABLE_HALF_L - JAW_DEPTH, 1, 0.3, true),
  makeSegment(TABLE_HALF_W, -TABLE_HALF_L + CORNER_GAP, TABLE_HALF_W + JAW_DEPTH, -TABLE_HALF_L + CORNER_GAP - JAW_FLARE, -0.3, -1, true),
  // Bottom-left
  makeSegment(-TABLE_HALF_W + CORNER_GAP, TABLE_HALF_L, -TABLE_HALF_W + CORNER_GAP - JAW_FLARE, TABLE_HALF_L + JAW_DEPTH, -1, -0.3, true),
  makeSegment(-TABLE_HALF_W, TABLE_HALF_L - CORNER_GAP, -TABLE_HALF_W - JAW_DEPTH, TABLE_HALF_L - CORNER_GAP + JAW_FLARE, 0.3, 1, true),
  // Bottom-right
  makeSegment(TABLE_HALF_W - CORNER_GAP, TABLE_HALF_L, TABLE_HALF_W - CORNER_GAP + JAW_FLARE, TABLE_HALF_L + JAW_DEPTH, 1, -0.3, true),
  makeSegment(TABLE_HALF_W, TABLE_HALF_L - CORNER_GAP, TABLE_HALF_W + JAW_DEPTH, TABLE_HALF_L - CORNER_GAP + JAW_FLARE, -0.3, 1, true),

  // Side pocket angled jaws
  makeSegment(-TABLE_HALF_W, -SIDE_GAP, -TABLE_HALF_W - JAW_DEPTH, -SIDE_GAP + JAW_FLARE * 0.65, 0.3, 1, true),
  makeSegment(-TABLE_HALF_W, SIDE_GAP, -TABLE_HALF_W - JAW_DEPTH, SIDE_GAP - JAW_FLARE * 0.65, 0.3, -1, true),
  makeSegment(TABLE_HALF_W, -SIDE_GAP, TABLE_HALF_W + JAW_DEPTH, -SIDE_GAP + JAW_FLARE * 0.65, -0.3, 1, true),
  makeSegment(TABLE_HALF_W, SIDE_GAP, TABLE_HALF_W + JAW_DEPTH, SIDE_GAP - JAW_FLARE * 0.65, -0.3, -1, true),
];

export const BALL_COLORS: Record<number, { hex: string; name: string }> = {
  0: { hex: '#f8fafc', name: 'Cue' },
  1: { hex: '#facc15', name: 'Yellow' },
  2: { hex: '#2563eb', name: 'Blue' },
  3: { hex: '#dc2626', name: 'Red' },
  4: { hex: '#7c3aed', name: 'Purple' },
  5: { hex: '#f97316', name: 'Orange' },
  6: { hex: '#16a34a', name: 'Green' },
  7: { hex: '#881337', name: 'Maroon' },
  8: { hex: '#111827', name: '8-Ball' },
  9: { hex: '#facc15', name: 'Yellow Stripe' },
  10: { hex: '#2563eb', name: 'Blue Stripe' },
  11: { hex: '#dc2626', name: 'Red Stripe' },
  12: { hex: '#7c3aed', name: 'Purple Stripe' },
  13: { hex: '#f97316', name: 'Orange Stripe' },
  14: { hex: '#16a34a', name: 'Green Stripe' },
  15: { hex: '#881337', name: 'Maroon Stripe' },
};

export interface RackBallSpec {
  number: number;
  ballType: BallType;
  x: number;
  y: number;
  z: number;
}

/**
 * Standard World Standardized 8-ball rack:
 * - Cue ball at head spot area
 * - Apex ball (1) on foot spot
 * - 8-ball dead center of row 3
 * - Opposite back corners hold one solid (7) and one stripe (15)
 */
export function buildStandardRack(): RackBallSpec[] {
  const spacing = BALL_RADIUS * 2.02;
  const rowDz = spacing * Math.sqrt(3) * 0.5;

  // Row order from apex (row 0) to back row (row 4)
  const layout: number[][] = [
    [1],
    [9, 2],
    [3, 8, 10],
    [11, 4, 12, 5],
    [7, 13, 6, 14, 15],
  ];

  const rack: RackBallSpec[] = [
    { number: 0, ballType: 'cue', x: CUE_START.x, y: CUE_START.y, z: CUE_START.z },
  ];

  for (let row = 0; row < layout.length; row++) {
    const ballsInRow = layout[row];
    const z = FOOT_SPOT_Z - row * rowDz;
    const startX = -((ballsInRow.length - 1) * spacing) / 2;
    for (let col = 0; col < ballsInRow.length; col++) {
      const num = ballsInRow[col];
      let ballType: BallType = 'solid';
      if (num === 8) ballType = 'eight';
      else if (num >= 9) ballType = 'stripe';
      rack.push({
        number: num,
        ballType,
        x: startX + col * spacing,
        y: BALL_RADIUS,
        z,
      });
    }
  }

  return rack;
}

export function getCueRespawnSpot(): Vec3 {
  return { x: 0, y: BALL_RADIUS, z: CUE_START.z };
}
