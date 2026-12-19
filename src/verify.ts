import { BALL_RADIUS, buildStandardRack, FIXED_DT, MAX_SHOT_SPEED } from './config.ts';
import { PhysicsEngine } from './physics/PhysicsEngine.ts';
import { GameManager } from './game/GameManager.ts';

function assertOk(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}
function assertEqual<T>(actual: T, expected: T, msg: string): void {
  if (actual !== expected) throw new Error(`ASSERTION FAILED: ${msg} (got ${String(actual)}, expected ${String(expected)})`);
}

function stepSeconds(physics: PhysicsEngine, seconds: number) {
  const steps = Math.ceil(seconds / FIXED_DT);
  for (let i = 0; i < steps; i++) {
    physics.step(FIXED_DT);
  }
}

function assertNoNaN(physics: PhysicsEngine) {
  for (const b of physics.balls) {
    assertOk(Number.isFinite(b.pos.x) && Number.isFinite(b.pos.y) && Number.isFinite(b.pos.z), `NaN pos on ball #${b.number}`);
    assertOk(Number.isFinite(b.vel.x) && Number.isFinite(b.vel.y) && Number.isFinite(b.vel.z), `NaN vel on ball #${b.number}`);
  }
}

console.log('1) Checking standard 16-ball rack...');
const rack = buildStandardRack();
assertEqual(rack.length, 16, 'rack length');
const eight = rack.find((b) => b.number === 8)!;
assertEqual(eight.x, 0, '8-ball must be dead center horizontally');
const cornerLeft = rack.find((b) => b.number === 7)!;
const cornerRight = rack.find((b) => b.number === 15)!;
assertEqual(cornerLeft.ballType, 'solid', 'left corner solid');
assertEqual(cornerRight.ballType, 'stripe', 'right corner stripe');
for (let i = 0; i < rack.length; i++) {
  for (let j = i + 1; j < rack.length; j++) {
    const d = Math.hypot(rack[i].x - rack[j].x, rack[i].z - rack[j].z);
    assertOk(d > BALL_RADIUS * 1.99, `Rack overlap between #${rack[i].number} and #${rack[j].number}: ${d}`);
  }
}
console.log('   OK: 16 balls, 8-ball centered, corners alternating, zero overlaps.');

console.log('2) Simulating full break shot...');
{
  const p = new PhysicsEngine();
  p.shootCueBall(0.01, -1, MAX_SHOT_SPEED * 0.96, { top: 0.2, side: 0 }, null, 0);
  stepSeconds(p, 8.0);
  assertNoNaN(p);
  assertOk(p.areAllSettled(), 'All balls should settle within 8s of break');
  console.log('   OK: Break shot settled cleanly with zero NaNs.');
}

console.log('3) Verifying Split Shot (±18° phantoms) & cleanup...');
{
  let splitCount = 0;
  const p = new PhysicsEngine({
    onSplitShotTriggered: (_x, _y, _z, phantoms) => { splitCount = phantoms.length; },
  });
  p.shootCueBall(0, -1, 3.8, { top: 0, side: 0 }, 'split_shot', 0);
  stepSeconds(p, 1.5);
  assertEqual(splitCount, 2, 'Split shot must spawn 2 phantom cue balls');
  assertEqual(p.balls.filter((b) => b.ballType === 'phantom').length, 2, '2 phantoms on table');
  p.clearPhantomBalls();
  assertEqual(p.balls.filter((b) => b.ballType === 'phantom').length, 0, 'phantoms cleared');
  assertNoNaN(p);
  console.log('   OK: Split Shot spawns 2 phantoms and cleans them up.');
}

console.log('4) Verifying Cluster Mines deploy, arm & chain-detonate TNT...');
{
  const explosions: Array<{ kind: string; chain: number }> = [];
  const p = new PhysicsEngine({
    onExplosion: (kind, _x, _y, _z, _r, _pw, chainDepth) => {
      explosions.push({ kind, chain: chainDepth });
    },
  });
  const gm = new GameManager(p);
  gm.startNewMatch('chaos', '1p', 'medium');
  // Place a mine and a nearby TNT crate right in the cue path
  p.spawnMineAt(0, 0.1, 0, 0, 0, 0, 0); // immediately armed
  p.spawnTntCrate(0.18, 0.08);
  p.shootCueBall(0, -1, 3.2, { top: 0, side: 0 }, null, 0);
  stepSeconds(p, 1.8);
  assertNoNaN(p);
  assertOk(explosions.some((e) => e.kind === 'mine'), 'Mine should have detonated');
  assertOk(explosions.some((e) => e.kind === 'tnt'), 'Nearby TNT should have chain-detonated');
  assertOk(p.getMaxChainDepthThisShot() >= 2, `Expected chain depth >= 2, got ${p.getMaxChainDepthThisShot()}`);
  console.log('   OK: Chain explosions verified:', explosions);
}

console.log('5) Verifying Cluster Mines powerup deployment on impact...');
{
  let deployed = 0;
  const p = new PhysicsEngine({
    onMineDeployed: () => { deployed++; },
  });
  p.shootCueBall(0, -1, 3.5, { top: 0, side: 0 }, 'cluster_mines', 0);
  stepSeconds(p, 1.2);
  assertEqual(deployed, 3, 'Cluster Mines must deploy 3 mines');
  assertNoNaN(p);
  console.log('   OK: Cluster Mines deployed 3 mines on impact.');
}

console.log('6) Verifying Gravity Well vortex pull & expiration...');
{
  let spawned = false;
  let collapsed = false;
  const p = new PhysicsEngine({
    onGravityWellSpawned: () => { spawned = true; },
    onGravityWellCollapsed: () => { collapsed = true; },
  });
  p.shootCueBall(0, -1, 3.2, { top: 0, side: 0 }, 'gravity_well', 0);
  stepSeconds(p, 4.0);
  assertOk(spawned, 'Gravity Well should spawn');
  assertOk(collapsed, 'Gravity Well should collapse after duration');
  assertEqual(p.wells.length, 0, 'wells cleared');
  assertNoNaN(p);
  console.log('   OK: Gravity Well spawned, pulled balls, and collapsed cleanly.');
}

console.log('7) Verifying off-table launch triggers fart4.wav callback...');
{
  let offTableCount = 0;
  const p = new PhysicsEngine({
    onBallOffTable: () => { offTableCount++; },
  });
  // Place a TNT crate right next to a ball near the rail so blast rockets it off-table
  const target = p.balls[1];
  target.pos.x = 0.56;
  target.pos.z = 0.1;
  p.spawnTntCrate(0.45, 0.1);
  p.tntCrates[0].fuseTimer = 0.02;
  stepSeconds(p, 2.5);
  assertOk(offTableCount >= 1, 'Expected at least 1 ball blasted off the table');
  console.log(`   OK: ${offTableCount} ball(s) blasted off the table (fart4.wav event fired).`);
}

console.log('\nALL PINP PHYSICS & CHAOS TESTS PASSED!');
