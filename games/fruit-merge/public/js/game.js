/**
 * くだもの箱のルールと物の動き（DOM に触れない）。時間は 60 分の 1 秒の「フレーム」で進む
 *
 * 果物は丸として扱い、重なりを押し戻して解く。計算は四則と平方根だけなので、同じシードと同じ操作なら、同じ結果になる（replay）
 * 箱が静まったら still になり、次に落とすまで何も計算しない（フレームも進まない）
 * game は数と配列だけでできていて、そのまま JSON にして途中の保存にできる
 */

import { createRandom, hashSeed } from './random.js';

export const FPS = 60;
export const W = 360;
export const H = 500;
export const LINE = 84;              // この線より上にとどまると、あふれる
export const DROP_Y = 46;
export const OVER_FRAMES = 3 * FPS;
export const WARN_FRAMES = 30;
export const COOLDOWN = 30;          // 次を落とせるまで
const GRACE = 60;                    // 落とした直後の果物は、線の上でも数えない
const SUBSTEPS = 4;
const ITERATIONS = 2;
const DT = 1 / FPS / SUBSTEPS;
const GRAVITY = 1400;
const MAX_SPEED = 620;
const GROW = 8;                      // くっついた果物が、大きくなりきるまで
const QUIET_MOVE = 0.09;             // 1 フレームにこれより動かなければ、静か
const QUIET_FRAMES = 40;
const FORCE_STILL = 8 * FPS;         // 揺れが残っても、これだけ何も起きなければ止める

export const FRUITS = [
    { id: 'cherry', name: 'さくらんぼ', r: 13, points: 1 },
    { id: 'strawberry', name: 'いちご', r: 17, points: 3 },
    { id: 'grape', name: 'ぶどう', r: 22, points: 6 },
    { id: 'plum', name: 'すもも', r: 27, points: 10 },
    { id: 'mandarin', name: 'みかん', r: 33, points: 15 },
    { id: 'persimmon', name: 'かき', r: 40, points: 21 },
    { id: 'apple', name: 'りんご', r: 48, points: 28 },
    { id: 'pear', name: 'なし', r: 56, points: 36 },
    { id: 'peach', name: 'もも', r: 66, points: 45 },
    { id: 'melon', name: 'メロン', r: 78, points: 55 },
    { id: 'watermelon', name: 'すいか', r: 92, points: 66 }
];
export const TOP = FRUITS.length - 1;
export const TOP_BONUS = 100;        // すいか同士がくっついて消えたとき

// n 番目に落とす果物（はじめは小さいものだけ）
export function fruitAt(seed, n) {
    const weights = n < 3 ? [1, 0, 0, 0, 0] : n < 8 ? [4, 3, 2, 0, 0] : [5, 5, 4, 3, 2];
    let value = createRandom(hashSeed(`${seed}:${n}`))() * weights.reduce((a, b) => a + b, 0);
    for (let level = 0; level < weights.length; level++) {
        value -= weights[level];
        if (value < 0) return level;
    }
    return 0;
}

export function createGame(seed) {
    return {
        v: 1,
        seed,
        frame: 0,
        phase: 'play',       // play・over
        fruits: [],          // { id, level, x, y, vx, vy, angle, age, grow, over }
        nextId: 1,
        n: 0,                // 次に落とす番号
        cooldown: 0,
        quiet: 0,
        calm: 0,             // 落としたりくっついたりしてからのフレーム
        still: true,
        score: 0,
        best: 0,             // できた中でいちばん大きい果物
        merges: 0,
        log: []              // [フレーム, x]
    };
}

export const radiusOf = (fruit) => {
    const r = FRUITS[fruit.level].r;
    if (!fruit.grow) return r;
    const from = FRUITS[fruit.level - 1].r;
    return r - (r - from) * (fruit.grow / GROW);
};

export const clampX = (x, level) => {
    const r = FRUITS[level].r;
    return Math.round(Math.min(W - r, Math.max(r, Number.isFinite(x) ? x : W / 2)));
};

const newFruit = (game, level, x, y, vx, vy, grow) => ({ id: game.nextId++, level, x, y, vx, vy, angle: 0, age: 0, grow, over: 0 });

/** 果物を x の位置に落とす。できたときだけ記録する */
export function applyCommand(game, command, emit = () => {}) {
    if (command.type !== 'drop' || game.phase !== 'play' || game.cooldown > 0) return false;
    const level = fruitAt(game.seed, game.n);
    const x = clampX(command.x, level);
    game.log.push([game.frame, x]);
    game.fruits.push(newFruit(game, level, x, DROP_Y, 0, 80, 0));
    game.best = Math.max(game.best, level);
    game.n++;
    game.cooldown = COOLDOWN;
    game.still = false;
    game.quiet = 0;
    game.calm = 0;
    emit({ type: 'drop', level });
    return true;
}

// 落としたときに、最初に当たる高さ（影を出すため）
export function landingY(game, x, level) {
    const r = FRUITS[level].r;
    let y = H - r;
    for (const f of game.fruits) {
        const reach = r + radiusOf(f);
        const dx = x - f.x;
        if (dx < reach && dx > -reach) y = Math.min(y, f.y - Math.sqrt(reach * reach - dx * dx));
    }
    return Math.max(DROP_Y, y);
}

function substep(game, merges, taken) {
    const list = game.fruits;
    const radius = list.map(radiusOf);
    const before = list.map(f => [f.x, f.y]);
    for (const f of list) {
        f.vy += GRAVITY * DT;
        f.x += f.vx * DT;
        f.y += f.vy * DT;
    }
    const touching = new Uint8Array(list.length);
    for (let it = 0; it < ITERATIONS; it++) {
        for (let i = 0; i < list.length; i++) {
            const a = list[i];
            for (let j = i + 1; j < list.length; j++) {
                const b = list[j];
                const reach = radius[i] + radius[j];
                let dx = b.x - a.x;
                if (dx > reach || dx < -reach) continue;
                const dy = b.y - a.y;
                if (dy > reach || dy < -reach) continue;
                const d2 = dx * dx + dy * dy;
                if (d2 >= (reach + 0.5) * (reach + 0.5)) continue;
                if (a.level === b.level && !taken.has(a.id) && !taken.has(b.id)) {
                    taken.add(a.id);
                    taken.add(b.id);
                    merges.push([a, b]);
                }
                if (d2 >= reach * reach) continue;
                let d = Math.sqrt(d2);
                let nx = 0;
                let ny = 1;
                if (d > 1e-6) { nx = dx / d; ny = dy / d; } else d = 0;
                const push = Math.min(reach - d, 3) * 0.9;
                const ma = radius[i] * radius[i];
                const mb = radius[j] * radius[j];
                const wa = mb / (ma + mb);
                const wb = 1 - wa;
                a.x -= nx * push * wa;
                a.y -= ny * push * wa;
                b.x += nx * push * wb;
                b.y += ny * push * wb;
                touching[i] = 1;
                touching[j] = 1;
            }
        }
        for (let i = 0; i < list.length; i++) {
            const f = list[i];
            const r = radius[i];
            if (f.x < r) { f.x = r; touching[i] = 1; }
            if (f.x > W - r) { f.x = W - r; touching[i] = 1; }
            if (f.y > H - r) { f.y = H - r; touching[i] = 1; }
        }
    }
    for (let i = 0; i < list.length; i++) {
        const f = list[i];
        let vx = (f.x - before[i][0]) / DT;
        let vy = (f.y - before[i][1]) / DT;
        const drag = touching[i] ? 0.985 : 0.999;
        vx *= drag;
        vy *= drag;
        const speed = Math.sqrt(vx * vx + vy * vy);
        if (speed > MAX_SPEED) { vx *= MAX_SPEED / speed; vy *= MAX_SPEED / speed; }
        f.vx = vx;
        f.vy = vy;
        if (touching[i]) f.angle += (f.x - before[i][0]) / radius[i];
    }
}

function merge(game, [a, b], emit) {
    game.fruits = game.fruits.filter(f => f !== a && f !== b);
    game.merges++;
    game.calm = 0;
    const x = (a.x + b.x) / 2;
    const y = (a.y + b.y) / 2;
    if (a.level === TOP) {
        game.score += TOP_BONUS;
        emit({ type: 'clear', x, y, level: TOP });
        return;
    }
    const level = a.level + 1;
    game.fruits.push(newFruit(game, level, x, y, (a.vx + b.vx) / 4, (a.vy + b.vy) / 4, GROW));
    game.score += FRUITS[level].points;
    game.best = Math.max(game.best, level);
    emit({ type: 'merge', x, y, level });
}

/** 1 フレーム進める。静まっている間は何もしない */
export function step(game, emit = () => {}) {
    if (game.phase !== 'play' || game.still) return;
    game.frame++;
    game.calm++;
    if (game.cooldown > 0) game.cooldown--;
    const start = new Map(game.fruits.map(f => [f.id, [f.x, f.y]]));
    const taken = new Set();
    for (let s = 0; s < SUBSTEPS; s++) {
        const merges = [];
        substep(game, merges, taken);
        for (const pair of merges) merge(game, pair, emit);
    }
    let moving = false;
    let danger = false;
    for (const f of game.fruits) {
        f.age++;
        if (f.grow) { f.grow--; moving = true; }
        const from = start.get(f.id);
        if (!from || Math.abs(f.x - from[0]) > QUIET_MOVE || Math.abs(f.y - from[1]) > QUIET_MOVE) moving = true;
        // 線の上にある間は、静まらせない（落とした直後の猶予の間に止まると、数えられなくなる）
        const above = f.y - radiusOf(f) < LINE;
        if (above) danger = true;
        if (above && f.age > GRACE) {
            f.over++;
            if (f.over === WARN_FRAMES) emit({ type: 'warn' });
        } else f.over = 0;
    }
    if (game.fruits.some(f => f.over >= OVER_FRAMES)) {
        game.phase = 'over';
        game.still = true;
        emit({ type: 'over' });
        return;
    }
    game.quiet = moving ? 0 : game.quiet + 1;
    if (!danger && game.cooldown === 0 && (game.quiet >= QUIET_FRAMES || game.calm >= FORCE_STILL)) {
        for (const f of game.fruits) { f.vx = 0; f.vy = 0; }
        game.still = true;
        emit({ type: 'still' });
    }
}

// あふれそうな度合い（0〜1）
export const danger = (game) => Math.min(1, Math.max(0, ...game.fruits.map(f => f.over)) / OVER_FRAMES);

/** 記録から同じ局面を作り直す */
export function replay(seed, log, { frames }) {
    const game = createGame(seed);
    let i = 0;
    for (;;) {
        while (i < log.length && log[i][0] === game.frame && applyCommand(game, { type: 'drop', x: log[i][1] })) i++;
        if (game.frame >= frames || game.still) return game;
        step(game);
    }
}

// 途中の保存を読む。壊れていれば null
export function restore(raw) {
    const ok = raw && raw.v === 1 && raw.phase === 'play' && Number.isFinite(raw.seed) && Number.isFinite(raw.frame)
        && Array.isArray(raw.log) && Array.isArray(raw.fruits)
        && raw.fruits.every(f => FRUITS[f.level] && Number.isFinite(f.x) && Number.isFinite(f.y));
    return ok ? structuredClone(raw) : null;
}
