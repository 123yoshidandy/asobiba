/**
 * 隊列撃ちのルール（DOM に触れない）
 * 60 分の 1 秒の固定の刻みで進める。敵の隊列は横に歩き、端で1段下がる。数が減るほど速くなる。乱数は state.rng に持つ
 * 操作（applyCommand）：{ type: 'input', x, fire }
 *   x：砲台を向かわせる位置（盤の座標の整数） / fire：撃ちつづける（画面に出せる弾の数に限りがある）
 */

import { nextRandom } from './random.js';

export const FPS = 60;
export const W = 360;
export const H = 460;
export const CANNON_Y = 432;
export const CANNON_HALF = 14;
export const LINE = 392;            // 隊列の下の端がここに届くと負け
export const ENEMY = { w: 24, h: 18, gapX: 38, gapY: 30 };
export const BLOCK = 6;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
// pace：全部いるときの1歩の間隔 / shots：画面に出せる自分の弾 / bombGap・bombs：敵の弾の間隔と上限
export const RULES = {
    easy: { lives: 6, waves: 2, rows: 3, cols: 6, pace: 46, shots: 3, bombGap: 110, bombs: 2, bombSpeed: 1.9, drop: 10 },
    normal: { lives: 3, waves: 3, rows: 4, cols: 7, pace: 34, shots: 2, bombGap: 62, bombs: 3, bombSpeed: 2.7, drop: 13 },
    strong: { lives: 3, waves: 3, rows: 5, cols: 8, pace: 30, shots: 1, bombGap: 42, bombs: 4, bombSpeed: 3.3, drop: 15 }
};
const CANNON_SPEED = 6;
const SHOT_SPEED = 9;
const SHOT_GAP = 12;
const STEP_X = 8;
const EDGE = 8;
const WAVE_WAIT = 90;
const SAFE = 100;
export const LIFE_BONUS = 200;    // 全部の隊列を倒したときの、残りの命1つの点

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function random(state) {
    const r = nextRandom(state.rng);
    state.rng = r.state;
    return r.value;
}

function makeShields() {
    const blocks = [];
    for (const left of [42, 156, 270]) {
        for (let r = 0; r < 4; r++) {
            for (let c = 0; c < 8; c++) {
                if (r === 3 && c > 1 && c < 6) continue;     // 下の中央はくぼみ
                blocks.push([left + c * BLOCK, 376 + r * BLOCK]);
            }
        }
    }
    return blocks;
}

function startWave(state) {
    const rule = RULES[state.level];
    state.wave++;
    const width = (rule.cols - 1) * ENEMY.gapX;
    const left = (W - width) / 2;
    const top = 44 + (state.wave - 1) * 14;
    state.enemies = [];
    for (let r = 0; r < rule.rows; r++) {
        for (let c = 0; c < rule.cols; c++) state.enemies.push({ c, r, x: left + c * ENEMY.gapX, y: top + r * ENEMY.gapY });
    }
    state.dir = 1;
    state.walk = rule.pace;
    state.total = state.enemies.length;
    state.bombs = [];
    state.bullets = [];
    state.bombWait = rule.bombGap;
}

export function createGame({ level = 'normal', seed = 1 } = {}) {
    const lv = normalizeLevel(level);
    const state = {
        version: 1, level: lv, seed: seed >>> 0, rng: seed >>> 0, phase: 'play', frame: 0, score: 0,
        lives: RULES[lv].lives, wave: 0, wait: 0, cool: 0, safe: 0, cleared: false, invaded: false, steps: 0,
        x: W / 2, input: { x: W / 2, fire: false }, enemies: [], bullets: [], bombs: [], shields: makeShields(), log: []
    };
    startWave(state);
    return state;
}

export function applyCommand(state, command) {
    if (command?.type !== 'input' || state.phase !== 'play') return false;
    const { x, fire } = command;
    if (!Number.isInteger(x) || x < 0 || x > W || typeof fire !== 'boolean') return false;
    const to = clamp(x, CANNON_HALF + 2, W - CANNON_HALF - 2);
    if (state.input.x === to && state.input.fire === fire) return false;
    state.input = { x: to, fire };
    state.log.push([state.frame, to, fire ? 1 : 0]);
    return true;
}

// 歩く間隔。減るほど短くなる
export function paceOf(state) {
    const rule = RULES[state.level];
    return Math.max(4, Math.round(rule.pace * (0.14 + 0.86 * state.enemies.length / state.total)));
}

function walk(state, emit) {
    if (--state.walk > 0 || !state.enemies.length) return;
    state.walk = paceOf(state);
    state.steps++;
    const xs = state.enemies.map(e => e.x);
    const next = state.dir > 0 ? Math.max(...xs) + STEP_X + ENEMY.w / 2 : Math.min(...xs) - STEP_X - ENEMY.w / 2;
    if (next > W - EDGE || next < EDGE) {
        state.dir = -state.dir;
        for (const e of state.enemies) e.y += RULES[state.level].drop;
    } else {
        for (const e of state.enemies) e.x += state.dir * STEP_X;
    }
    // 隊列が盾に重なると、盾はくずれる
    state.shields = state.shields.filter(([bx, by]) => !state.enemies.some(e =>
        Math.abs(e.x - bx - BLOCK / 2) < (ENEMY.w + BLOCK) / 2 && Math.abs(e.y - by - BLOCK / 2) < (ENEMY.h + BLOCK) / 2));
    emit?.({ type: 'march' });
}

// 弾が盾に当たったら、当たった所のまわりをくずす
function hitShield(state, x, y) {
    const hit = state.shields.find(([bx, by]) => x >= bx - 1 && x <= bx + BLOCK + 1 && y >= by && y <= by + BLOCK);
    if (!hit) return false;
    // 距離は2乗で比べる（Math.hypot は、端末とサーバーで末尾の桁がずれうる）
    const far = ([bx, by]) => (bx + BLOCK / 2 - x) ** 2 + (by + BLOCK / 2 - y) ** 2 > (BLOCK * 1.1) ** 2;
    state.shields = state.shields.filter(block => far(block) && !(block[0] === hit[0] && block[1] === hit[1]));
    return true;
}

function dropBomb(state) {
    const rule = RULES[state.level];
    if (--state.bombWait > 0 || state.bombs.length >= rule.bombs || !state.enemies.length) return;
    state.bombWait = Math.round(rule.bombGap * (0.6 + random(state) * 0.8));
    // 列ごとの、いちばん下の敵だけが落とす
    const lowest = new Map();
    for (const e of state.enemies) if (!lowest.has(e.c) || lowest.get(e.c).y < e.y) lowest.set(e.c, e);
    const list = [...lowest.values()];
    const e = list[Math.floor(random(state) * list.length)];
    state.bombs.push({ x: e.x, y: e.y + ENEMY.h / 2 });
}

export const pointsOf = (state, enemy) => (RULES[state.level].rows - enemy.r) * 10;

export function step(state, emit) {
    if (state.phase !== 'play') return;
    const rule = RULES[state.level];
    state.frame++;
    state.x += clamp(state.input.x - state.x, -CANNON_SPEED, CANNON_SPEED);
    if (state.wait > 0) {
        if (--state.wait === 0) {
            startWave(state);
            emit?.({ type: 'wave', wave: state.wave });
        }
        return;
    }
    if (state.safe > 0) state.safe--;
    if (state.cool > 0) state.cool--;
    if (state.input.fire && !state.cool && state.bullets.length < rule.shots) {
        state.bullets.push({ x: state.x, y: CANNON_Y - 14 });
        state.cool = SHOT_GAP;
        emit?.({ type: 'shot' });
    }
    walk(state, emit);
    dropBomb(state);
    for (const b of state.bullets) {
        // すり抜けないように、半分ずつ動かして当たりを見る
        for (let i = 0; i < 2 && !b.gone; i++) {
            b.y -= SHOT_SPEED / 2;
            const enemy = state.enemies.find(e => Math.abs(e.x - b.x) <= ENEMY.w / 2 + 1 && Math.abs(e.y - b.y) <= ENEMY.h / 2);
            const bomb = state.bombs.findIndex(o => Math.abs(o.x - b.x) < 6 && Math.abs(o.y - b.y) < 8);
            if (enemy) {
                b.gone = true;
                state.enemies.splice(state.enemies.indexOf(enemy), 1);
                state.score += pointsOf(state, enemy);
                state.walk = Math.min(state.walk, paceOf(state));
                emit?.({ type: 'hit', x: enemy.x, y: enemy.y });
            } else if (bomb >= 0) {
                b.gone = true;
                state.bombs.splice(bomb, 1);
            } else if (hitShield(state, b.x, b.y) || b.y < 0) b.gone = true;
        }
    }
    state.bullets = state.bullets.filter(b => !b.gone);
    for (const o of state.bombs) {
        o.y += rule.bombSpeed;
        if (hitShield(state, o.x, o.y + 4) || o.y > H) o.gone = true;
        else if (!state.safe && Math.abs(o.x - state.x) < CANNON_HALF && Math.abs(o.y - CANNON_Y) < 10) {
            o.gone = true;
            state.lives--;
            state.safe = SAFE;
            emit?.({ type: 'hurt' });
        }
    }
    state.bombs = state.bombs.filter(o => !o.gone);
    if (state.lives <= 0) return end(state, false, emit);
    if (state.enemies.some(e => e.y + ENEMY.h / 2 >= LINE)) {
        state.invaded = true;
        return end(state, false, emit);
    }
    if (!state.enemies.length) {
        if (state.wave >= rule.waves) {
            state.score += state.lives * LIFE_BONUS;
            return end(state, true, emit);
        }
        state.wait = WAVE_WAIT;
        state.bombs = [];
        state.bullets = [];
    }
}

function end(state, cleared, emit) {
    state.cleared = cleared;
    state.phase = 'over';
    emit?.({ type: cleared ? 'clear' : 'over' });
}

export const outcomeOf = (state) => ({ score: state.score, won: state.cleared });

// 記録（[刻み, 位置, 射撃] の並び）を、同じ刻みで入れ直す
export function replay({ level, seed }, log, frames) {
    const state = createGame({ level, seed });
    let at = 0;
    for (;;) {
        while (at < log.length && log[at][0] === state.frame) {
            const [, x, fire] = log[at++];
            applyCommand(state, { type: 'input', x, fire: fire === 1 });
        }
        if (state.frame >= frames || state.phase !== 'play') return state;
        step(state);
    }
}

// 保存を読み直す。壊れた保存と、終わった回は読まない
export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level)) return null;
    if (![saved.rng, saved.frame, saved.score, saved.lives, saved.wave, saved.wait, saved.x].every(Number.isFinite)) return null;
    if (!saved.input || ![saved.enemies, saved.bullets, saved.bombs, saved.shields, saved.log].every(Array.isArray)) return null;
    return JSON.parse(JSON.stringify(saved));
}
