/**
 * ほしみちのルール（DOM に触れない）
 *
 * 60 分の 1 秒の固定の刻みで進める。状態はそのまま JSON にでき、乱数は状態の rng だけを使う。
 * 同じシードと難しさに、同じ刻みで同じ操作を入れれば、同じ結果になる（replay）。
 *
 * 操作（applyCommand）：{ type: 'move', dx, dy }（機体を指の動いた分だけ動かす）。弾は自動で出る
 */

import { nextRandom } from './random.js';
import { atan2, cos, sin } from './exact-math.js';

export const FPS = 60;
export const W = 360;
export const H = 600;
export const STAGES = 3;
export const HIT_RADIUS = 3.5;          // 自機の当たり判定（画面の光る点と同じ大きさ）
export const MAX_POWER = 3;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
export const RULES = {
    easy: { lives: 5, speed: 0.72, gap: 1.7, ring: 7, boss: 0.75, drone: 0.12 },
    normal: { lives: 3, speed: 1, gap: 1, ring: 11, boss: 1, drone: 0.45 },
    strong: { lives: 3, speed: 1.32, gap: 0.55, ring: 15, boss: 1.15, drone: 0.85 }
};
export const ENEMIES = {
    drone: { hp: 2, r: 13, score: 100 },
    weaver: { hp: 3, r: 13, score: 150 },
    dasher: { hp: 3, r: 13, score: 200 },
    turret: { hp: 10, r: 18, score: 400 },
    ring: { hp: 14, r: 20, score: 500 }
};
export const BOSSES = [
    { name: '大かぶと', hp: 150, r: 38 },
    { name: 'うずまきの目', hp: 220, r: 36 },
    { name: '星のかんむり', hp: 300, r: 44 }
];
const WAVES_PER_STAGE = 17;
const WAVE_EVERY = 150;
const FIRE_EVERY = 8;
const INVINCIBLE = 120;
const INTERLUDE = 180;

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');

function random(state) {
    const { value, state: next } = nextRandom(state.rng);
    state.rng = next;
    return value;
}

// 敵の並び（面ごとに、シードから決まる）
export function stageWaves(seed, stage) {
    const temp = { rng: (seed + stage * 7919) >>> 0 };
    const pool = [['drone', 'weaver'], ['drone', 'weaver', 'dasher', 'turret'], ['weaver', 'dasher', 'turret', 'ring', 'drone']][stage - 1];
    const waves = [];
    for (let i = 0; i < WAVES_PER_STAGE; i++) {
        // 面の新しい敵は、はじめに1回ずつ出す
        const kind = i < pool.length ? pool[i] : pool[Math.floor(random(temp) * pool.length)];
        const big = kind === 'turret' || kind === 'ring';
        waves.push({
            at: 90 + i * WAVE_EVERY + Math.floor(random(temp) * 30),
            kind,
            n: big ? 1 + Math.floor(random(temp) * stage / 2 + 0.3) : 3 + Math.floor(random(temp) * (stage + 1)),
            x: Math.round(50 + random(temp) * (W - 100)),
            line: Math.floor(random(temp) * 3),      // 0：縦に続く 1：横に並ぶ 2：斜め
            power: i % 6 === 2
        });
    }
    return waves;
}

export function createGame(seed, level = 'normal') {
    const lv = normalizeLevel(level);
    return {
        version: 1, seed: seed >>> 0, level: lv, rng: seed >>> 0, phase: 'play', frame: 0, stage: 1, stageFrame: 0,
        player: { x: W / 2, y: H - 80, lives: RULES[lv].lives, inv: 0, power: 1 },
        score: 0, kills: 0, next: 0, waves: stageWaves(seed >>> 0, 1), queue: [], nextId: 1,
        enemies: [], shots: [], bullets: [], drops: [], boss: null, bossDone: false, rest: 0, log: []
    };
}

// ---------- 操作 ----------

const round = (v) => Math.round(v * 10) / 10 || 0;   // -0 は 0 にする（保存の前後で同じ値になるように）
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function applyCommand(state, command) {
    if (state.phase !== 'play' || command?.type !== 'move') return false;
    const dx = round(command.dx);
    const dy = round(command.dy);
    if (!Number.isFinite(dx) || !Number.isFinite(dy) || (!dx && !dy)) return false;
    const p = state.player;
    p.x = clamp(round(p.x + dx), 10, W - 10);
    p.y = clamp(round(p.y + dy), 30, H - 14);
    state.log.push([state.frame, dx, dy]);
    return true;
}

// ---------- 1刻み ----------

function aim(from, to) {
    return atan2(to.y - from.y, to.x - from.x);
}

function shoot(state, x, y, angle, speed, r = 5) {
    const v = speed * RULES[state.level].speed;
    state.bullets.push({ x, y, vx: cos(angle) * v, vy: sin(angle) * v, r });
}

function ringShot(state, x, y, count, speed, offset = 0) {
    for (let i = 0; i < count; i++) shoot(state, x, y, offset + i * Math.PI * 2 / count, speed);
}

function fire(state) {
    const { x, y, power } = state.player;
    const add = (dx, vx) => state.shots.push({ x: x + dx, y: y - 16, vx, vy: -11 });
    if (power === 1) add(0, 0);
    else if (power === 2) { add(-7, 0); add(7, 0); }
    else { add(0, 0); add(-9, -1.3); add(9, 1.3); }
}

function spawn(state, emit) {
    const wave = state.waves[state.next];
    if (wave && state.stageFrame >= wave.at) {
        state.next++;
        const big = wave.kind === 'turret' || wave.kind === 'ring';
        for (let i = 0; i < wave.n; i++) {
            let x = wave.x;
            let delay = 0;
            if (big) x = clamp(wave.x + (i ? (wave.x > W / 2 ? -130 : 130) : 0), 40, W - 40);
            else if (wave.line === 0) delay = i * 18;
            else if (wave.line === 1) x = 40 + (W - 80) * i / Math.max(1, wave.n - 1);
            else { x = clamp(wave.x + (wave.x > W / 2 ? -1 : 1) * i * 34, 24, W - 24); delay = i * 10; }
            state.queue.push({ at: state.stageFrame + delay, kind: wave.kind, x, power: wave.power && i === wave.n - 1 });
        }
    }
    for (let i = state.queue.length - 1; i >= 0; i--) {
        const q = state.queue[i];
        if (q.at > state.stageFrame) continue;
        state.queue.splice(i, 1);
        state.enemies.push({ id: state.nextId++, kind: q.kind, x: q.x, y: -20, x0: q.x, t: 0, hp: ENEMIES[q.kind].hp, vx: 0, vy: 0, power: q.power });
    }
    // 並びを出し終え、敵がいなくなったらボス
    if (!state.boss && !state.bossDone && state.next >= state.waves.length && !state.queue.length && !state.enemies.length) {
        const def = BOSSES[state.stage - 1];
        const hp = Math.round(def.hp * RULES[state.level].boss);
        state.boss = { x: W / 2, y: -60, hp, max: hp, t: 0 };
        emit?.({ type: 'boss', name: def.name });
    }
}

function moveEnemy(state, e) {
    const rule = RULES[state.level];
    const p = state.player;
    const every = (n) => e.t % Math.round(n * rule.gap) === 0;
    e.t++;
    switch (e.kind) {
        case 'drone':
            e.y += 1.9;
            if (e.t === 50 && random(state) < rule.drone) shoot(state, e.x, e.y, aim(e, p), 2.4);
            break;
        case 'weaver':
            e.y += 1.4;
            e.x = e.x0 + sin(e.t / 30) * 60;
            if (every(95)) shoot(state, e.x, e.y, Math.PI / 2, 2.3);
            break;
        case 'dasher':
            if (e.t <= 45) e.y += 2.6;
            else if (e.t === 75) {
                const a = aim(e, p);
                e.vx = cos(a) * 4.2 * rule.speed;
                e.vy = sin(a) * 4.2 * rule.speed;
            } else if (e.t > 75) { e.x += e.vx; e.y += e.vy; }
            break;
        case 'turret':
            if (e.y < 130 && e.t < 420) e.y += 1.6;
            else if (e.t >= 420) e.y -= 1.4;
            else if (every(80)) for (const off of [-0.22, 0, 0.22]) shoot(state, e.x, e.y, aim(e, p) + off, 2.5);
            break;
        default:
            e.y += 0.75;
            if (e.y > 30 && e.y < H * 0.6 && every(120)) ringShot(state, e.x, e.y, rule.ring, 1.7, e.t / 90);
    }
}

function moveBoss(state, emit) {
    const boss = state.boss;
    const rule = RULES[state.level];
    const p = state.player;
    boss.t++;
    if (boss.y < 110) { boss.y += 1.5; return; }
    const t = boss.t;
    const every = (n) => t % Math.round(n * rule.gap) === 0;
    boss.x = W / 2 + sin(t / 110) * 110;
    const fan = (count, spread, speed) => {
        const a = aim(boss, p);
        for (let i = 0; i < count; i++) shoot(state, boss.x, boss.y + 20, a + (i - (count - 1) / 2) * spread, speed);
    };
    if (state.stage === 1) {
        if (every(56)) fan(5, 0.2, 2.3);
        if (every(200)) ringShot(state, boss.x, boss.y, rule.ring + 4, 1.6, t / 50);
    } else if (state.stage === 2) {
        if (t % 420 < 300) { if (every(9)) ringShot(state, boss.x, boss.y, 3, 2, t / 37); }
        else if (every(40)) fan(3, 0.16, 3);
    } else {
        const mode = Math.floor(t / 320) % 3;
        if (mode === 0) { if (every(48)) fan(7, 0.19, 2.4); }
        else if (mode === 1) { if (every(14)) ringShot(state, boss.x, boss.y, 5, 1.9, -t / 43); }
        else if (every(8)) shoot(state, 12 + random(state) * (W - 24), -4, Math.PI / 2 + (random(state) - 0.5) * 0.25, 2.2);
    }
}

const near = (a, b, r) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= r * r;
const onScreen = (o) => o.x > -30 && o.x < W + 30 && o.y > -40 && o.y < H + 30;

function kill(state, enemy, emit) {
    state.score += ENEMIES[enemy.kind].score;
    state.kills++;
    if (enemy.power) state.drops.push({ x: enemy.x, y: enemy.y });
    emit?.({ type: 'boom', x: enemy.x, y: enemy.y });
}

function hurt(state, emit) {
    const p = state.player;
    p.lives--;
    p.inv = INVINCIBLE;
    p.power = Math.max(1, p.power - 1);
    state.bullets = [];
    emit?.({ type: 'hurt', x: p.x, y: p.y });
    if (p.lives <= 0) {
        state.phase = 'over';
        emit?.({ type: 'over' });
    }
}

function hitShots(state, emit) {
    for (let i = state.shots.length - 1; i >= 0; i--) {
        const s = state.shots[i];
        const boss = state.boss;
        if (boss && boss.y > 40 && near(s, boss, BOSSES[state.stage - 1].r)) {
            state.shots.splice(i, 1);
            boss.hp--;
            state.score += 10;
            continue;
        }
        const k = state.enemies.findIndex(e => e.y > -5 && near(s, e, ENEMIES[e.kind].r + 3));
        if (k < 0) continue;
        state.shots.splice(i, 1);
        const enemy = state.enemies[k];
        if (--enemy.hp <= 0) {
            state.enemies.splice(k, 1);
            kill(state, enemy, emit);
        }
    }
    const boss = state.boss;
    if (boss && boss.hp <= 0) {
        state.score += 3000 * state.stage;
        state.boss = null;
        state.bossDone = true;
        state.bullets = [];
        state.rest = INTERLUDE;
        emit?.({ type: 'bossdown', x: boss.x, y: boss.y });
    }
}

function nextStage(state, emit) {
    if (state.stage >= STAGES) {
        state.score += state.player.lives * 2000;
        state.phase = 'clear';
        emit?.({ type: 'clear' });
        return;
    }
    state.stage++;
    state.stageFrame = 0;
    state.next = 0;
    state.waves = stageWaves(state.seed, state.stage);
    state.bossDone = false;
    emit?.({ type: 'stage', stage: state.stage });
}

export function step(state, emit) {
    if (state.phase !== 'play') return;
    const p = state.player;
    state.frame++;
    state.stageFrame++;
    if (p.inv > 0) p.inv--;
    if (state.frame % FIRE_EVERY === 0) fire(state);

    spawn(state, emit);
    for (const e of state.enemies) moveEnemy(state, e);
    if (state.boss) moveBoss(state, emit);
    for (const list of [state.shots, state.bullets]) for (const o of list) { o.x += o.vx; o.y += o.vy; }
    for (const d of state.drops) d.y += 1.2;
    hitShots(state, emit);
    state.enemies = state.enemies.filter(onScreen);
    state.shots = state.shots.filter(onScreen);
    state.bullets = state.bullets.filter(onScreen);
    state.drops = state.drops.filter(onScreen);

    for (let i = state.drops.length - 1; i >= 0; i--) {
        if (!near(state.drops[i], p, 22)) continue;
        state.drops.splice(i, 1);
        if (p.power < MAX_POWER) p.power++;
        else state.score += 500;
        emit?.({ type: 'power' });
    }
    if (!p.inv) {
        const hit = state.bullets.some(b => near(b, p, b.r * 0.8 + HIT_RADIUS))
            || state.enemies.some(e => near(e, p, ENEMIES[e.kind].r * 0.7 + HIT_RADIUS))
            || (state.boss && near(state.boss, p, BOSSES[state.stage - 1].r * 0.8 + HIT_RADIUS));
        if (hit) hurt(state, emit);
    }
    if (state.phase === 'play' && state.rest > 0 && --state.rest === 0) nextStage(state, emit);
}

// 記録から同じ局面を作る
export function replay(seed, level, log, frames) {
    const state = createGame(seed, level);
    let i = 0;
    for (;;) {
        while (i < log.length && log[i][0] === state.frame) {
            applyCommand(state, { type: 'move', dx: log[i][1], dy: log[i][2] });
            i++;
        }
        if (state.frame >= frames || state.phase !== 'play') return state;
        step(state);
    }
}

// 保存から戻す。壊れていれば null
export function restore(raw) {
    const s = raw;
    const ok = s && s.version === 1 && s.phase === 'play' && LEVELS.includes(s.level) && Number.isFinite(s.rng) && Number.isFinite(s.frame)
        && s.stage >= 1 && s.stage <= STAGES && s.player?.lives > 0
        && [s.waves, s.queue, s.enemies, s.shots, s.bullets, s.drops, s.log].every(Array.isArray)
        && s.enemies.every(e => ENEMIES[e.kind]);
    return ok ? s : null;
}
