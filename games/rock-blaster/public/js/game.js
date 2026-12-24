/**
 * 岩くだき宇宙船のルール（DOM に触れない）
 * 60 分の 1 秒の固定の刻みで進める。画面の端は反対側につながる。乱数は state.rng に持つ
 * 操作（applyCommand）：{ type: 'input', dir, power, fire }
 *   dir：向けたい向き（0〜31。-1 は変えない） / power：2 なら推進 / fire：撃ちつづける
 */

import { nextRandom } from './random.js';
import { atan2, cos, sin, hypot } from './exact-math.js';

export const FPS = 60;
export const W = 360;
export const H = 460;
export const DIRS = 32;
export const WAVES = 6;
export const SHIP_R = 9;
export const SIZES = [null, { r: 12, score: 100 }, { r: 21, score: 50 }, { r: 34, score: 20 }];
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
// assist：撃つ向きを近くの岩へ寄せる角度 / count：最初の波の大きい岩の数
export const RULES = {
    easy: { lives: 5, speed: 0.45, count: 2, assist: 0.3, safe: 180 },
    normal: { lives: 3, speed: 0.9, count: 3, assist: 0.1, safe: 140 },
    strong: { lives: 3, speed: 1.15, count: 4, assist: 0, safe: 110 }
};
const TURN = 0.14;
const THRUST = 0.09;
const FRICTION = 0.982;
const FIRE_GAP = 14;
const BULLET_SPEED = 6;
const BULLET_LIFE = 48;
const WAVE_WAIT = 75;
export const LIFE_BONUS = 500;    // 全波を抜けたときの、残りの命1つの点

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
const wrap = (v, size) => ((v % size) + size) % size;
// 端がつながる盤での、a から b への近いほうの差
export const delta = (from, to, size) => wrap(to - from + size / 2, size) - size / 2;
export const distance = (a, b) => hypot(delta(a.x, b.x, W), delta(a.y, b.y, H));

function random(state) {
    const r = nextRandom(state.rng);
    state.rng = r.state;
    return r.value;
}

export function createGame({ level = 'normal', seed = 1 } = {}) {
    const lv = normalizeLevel(level);
    return {
        version: 1, level: lv, seed: seed >>> 0, rng: seed >>> 0, phase: 'play', frame: 0, score: 0,
        lives: RULES[lv].lives, wave: 0, wait: 1, cool: 0, cleared: false,
        ship: { x: W / 2, y: H / 2, vx: 0, vy: 0, angle: -Math.PI / 2, safe: RULES[lv].safe },
        input: { dir: -1, power: 0, fire: false }, rocks: [], bullets: [], log: []
    };
}

export function applyCommand(state, command) {
    if (command?.type !== 'input' || state.phase !== 'play') return false;
    const { dir, power, fire } = command;
    if (!Number.isInteger(dir) || dir < -1 || dir >= DIRS || ![0, 1, 2].includes(power) || typeof fire !== 'boolean') return false;
    const now = state.input;
    if (now.dir === dir && now.power === power && now.fire === fire) return false;
    state.input = { dir, power, fire };
    state.log.push([state.frame, dir, power, fire ? 1 : 0]);
    return true;
}

function makeRock(state, size, x, y, angle) {
    const speed = RULES[state.level].speed * (1 + (3 - size) * 0.35) * (0.8 + random(state) * 0.4);
    return {
        size, x, y, vx: cos(angle) * speed, vy: sin(angle) * speed,
        shape: Array.from({ length: 9 }, () => 0.75 + Math.floor(random(state) * 30) / 100)
    };
}

function startWave(state, emit) {
    state.wave++;
    const count = RULES[state.level].count + Math.floor((state.wave - 1) / 2);
    for (let i = 0; i < count; i++) {
        // 船から離れた場所に出す
        let x, y, tries = 0;
        do {
            x = random(state) * W;
            y = random(state) * H;
        } while (++tries < 30 && distance({ x, y }, state.ship) < 130);
        state.rocks.push(makeRock(state, 3, x, y, random(state) * Math.PI * 2));
    }
    emit?.({ type: 'wave', wave: state.wave });
}

// 撃つ向き：assist の角度の中にいちばん近い岩があれば、そちらへ寄せる
export function aimAngle(state) {
    const { ship } = state;
    const limit = RULES[state.level].assist;
    let best = ship.angle;
    let near = Infinity;
    for (const rock of state.rocks) {
        const angle = atan2(delta(ship.y, rock.y, H), delta(ship.x, rock.x, W));
        const off = Math.abs(delta(ship.angle, angle, Math.PI * 2));
        const d = distance(ship, rock);
        if (off <= limit && d < near && d < 300) { near = d; best = angle; }
    }
    return best;
}

function moveShip(state, emit) {
    const { ship, input } = state;
    if (input.dir >= 0) {
        const want = input.dir * Math.PI * 2 / DIRS;
        const turn = delta(ship.angle, want, Math.PI * 2);
        ship.angle = wrap(ship.angle + Math.max(-TURN, Math.min(TURN, turn)), Math.PI * 2);
        if (input.power === 2) {
            ship.vx += cos(ship.angle) * THRUST;
            ship.vy += sin(ship.angle) * THRUST;
        }
    }
    ship.vx *= FRICTION;
    ship.vy *= FRICTION;
    ship.x = wrap(ship.x + ship.vx, W);
    ship.y = wrap(ship.y + ship.vy, H);
    if (ship.safe > 0) ship.safe--;
    if (state.cool > 0) state.cool--;
    if (input.fire && !state.cool) {
        const angle = aimAngle(state);
        state.bullets.push({
            x: wrap(ship.x + cos(angle) * 11, W), y: wrap(ship.y + sin(angle) * 11, H),
            vx: cos(angle) * BULLET_SPEED, vy: sin(angle) * BULLET_SPEED, life: BULLET_LIFE
        });
        state.cool = FIRE_GAP;
        emit?.({ type: 'shot' });
    }
}

function breakRock(state, rock, emit) {
    state.rocks.splice(state.rocks.indexOf(rock), 1);
    state.score += SIZES[rock.size].score;
    emit?.({ type: 'break', x: rock.x, y: rock.y, size: rock.size });
    if (rock.size === 1) return;
    const base = atan2(rock.vy, rock.vx);
    for (const side of [-1, 1]) state.rocks.push(makeRock(state, rock.size - 1, rock.x, rock.y, base + side * (0.6 + random(state) * 0.8)));
}

export function step(state, emit) {
    if (state.phase !== 'play') return;
    state.frame++;
    if (!state.rocks.length && --state.wait <= 0) startWave(state, emit);
    moveShip(state, emit);
    for (const rock of state.rocks) {
        rock.x = wrap(rock.x + rock.vx, W);
        rock.y = wrap(rock.y + rock.vy, H);
    }
    for (const bullet of [...state.bullets]) {
        bullet.life--;
        // すり抜けないように、半分ずつ動かして当たりを見る
        for (let i = 0; i < 2 && bullet.life > 0; i++) {
            bullet.x = wrap(bullet.x + bullet.vx / 2, W);
            bullet.y = wrap(bullet.y + bullet.vy / 2, H);
            const rock = state.rocks.find(r => distance(bullet, r) < SIZES[r.size].r + 2);
            if (rock) {
                bullet.life = 0;
                breakRock(state, rock, emit);
            }
        }
    }
    state.bullets = state.bullets.filter(b => b.life > 0);
    const { ship } = state;
    if (!ship.safe) {
        const rock = state.rocks.find(r => distance(ship, r) < SIZES[r.size].r * 0.8 + SHIP_R * 0.7);
        if (rock) {
            state.lives--;
            breakRock(state, rock, emit);
            emit?.({ type: 'hurt', x: ship.x, y: ship.y });
            Object.assign(ship, { x: W / 2, y: H / 2, vx: 0, vy: 0, safe: RULES[state.level].safe });
            if (state.lives <= 0) {
                state.phase = 'over';
                emit?.({ type: 'over' });
                return;
            }
        }
    }
    if (!state.rocks.length && state.wait <= 0) {
        if (state.wave >= WAVES) {
            state.cleared = true;
            state.score += state.lives * LIFE_BONUS;
            state.phase = 'over';
            emit?.({ type: 'clear' });
        } else state.wait = WAVE_WAIT;
    }
}

export const outcomeOf = (state) => ({ score: state.score, won: state.cleared });

// 記録（[刻み, 向き, 推進, 射撃] の並び）を、同じ刻みで入れ直す
export function replay({ level, seed }, log, frames) {
    const state = createGame({ level, seed });
    let at = 0;
    for (;;) {
        while (at < log.length && log[at][0] === state.frame) {
            const [, dir, power, fire] = log[at++];
            applyCommand(state, { type: 'input', dir, power, fire: fire === 1 });
        }
        if (state.frame >= frames || state.phase !== 'play') return state;
        step(state);
    }
}

// 保存を読み直す。壊れた保存と、終わった回は読まない
export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level)) return null;
    if (![saved.rng, saved.frame, saved.score, saved.lives, saved.wave, saved.wait].every(Number.isFinite)) return null;
    if (!saved.ship || !saved.input || ![saved.rocks, saved.bullets, saved.log].every(Array.isArray)) return null;
    return JSON.parse(JSON.stringify(saved));
}
