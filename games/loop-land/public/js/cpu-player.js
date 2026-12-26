/**
 * CPU。盤に見えるもの（陣地・線・みんなの頭の位置と向き）だけで向きを決める。覚えている先の操作は読まない
 * 読みの打ち切りは、調べるマスの数（盤は 4096 マス）で決まる。時間は使わない
 * 考えの続き（回る角の順）は p.ai に持つので、同じ seed と操作なら同じ試合になる
 */

import { SIZE, CELLS, DIRS, cellOf, xOf, yOf, inside, opposite, random } from './board.js';

// 強さごとの性格
//   sizes  囲む四角の一辺の候補　trail  線がこれより長くなったら戻る
//   margin 相手の手がこの余裕まで迫ったら戻る　hunt  相手の線を踏みに行く距離
//   room   囲む道の長さに対して、相手との距離がどれだけ要るか
const STYLES = {
    easy: { sizes: [2, 3], trail: 40, margin: -99, hunt: 0, room: 0 },
    normal: { sizes: [3, 4, 5, 6, 7], trail: 24, margin: 5, hunt: 2, room: 1 },
    strong: { sizes: [3, 5, 7, 9, 11, 14], trail: 60, margin: 2, hunt: 12, room: 0.6 }
};

const queue = new Int32Array(CELLS);
const dist = new Int16Array(CELLS);
const first = new Uint8Array(CELLS);

// 頭から、自分の線をよけて goal のマスまで歩く。戻り値：{ dist, dir, cell }（届かなければ null）
function search(state, p, goal) {
    const id = p.seat + 1;
    dist.fill(-1);
    const start = cellOf(p.x, p.y);
    dist[start] = 0;
    queue[0] = start;
    for (let head = 0, tail = 1; head < tail; head++) {
        const c = queue[head];
        const x = c % SIZE;
        const y = (c - x) / SIZE;
        for (let dir = 1; dir <= 4; dir++) {
            if (c === start && dir === opposite(p.dir)) continue;
            const nx = x + DIRS[dir][0];
            const ny = y + DIRS[dir][1];
            if (!inside(nx, ny)) continue;
            const n = ny * SIZE + nx;
            if (dist[n] >= 0 || state.trail[n] === id) continue;
            dist[n] = dist[c] + 1;
            first[n] = c === start ? dir : first[c];
            if (goal(n)) return { dist: dist[n], dir: first[n], cell: n };
            queue[tail++] = n;
        }
    }
    return null;
}

const gap = (p, cell) => Math.abs(p.x - xOf(cell)) + Math.abs(p.y - yOf(cell));

// 相手の頭が、自分の線にいちばん近いときの距離
function threat(state, p, foes) {
    let near = 999;
    for (const c of p.trail) for (const f of foes) near = Math.min(near, gap(f, c));
    return near;
}

// 相手が自分の陣地に帰るまでの距離（近い輪から調べ、limit で打ち切る）
function homeGap(state, f, limit) {
    const id = f.seat + 1;
    for (let r = 0; r <= limit; r++) {
        for (let dx = -r; dx <= r; dx++) {
            const rest = r - Math.abs(dx);
            const x = f.x + dx;
            if (inside(x, f.y + rest) && state.owner[cellOf(x, f.y + rest)] === id) return r;
            if (inside(x, f.y - rest) && state.owner[cellOf(x, f.y - rest)] === id) return r;
        }
    }
    return limit + 1;
}

// 進める向き（真後ろ・盤の外・自分の線は除く）
function openDirs(state, p) {
    const dirs = [];
    for (let dir = 1; dir <= 4; dir++) {
        const x = p.x + DIRS[dir][0];
        const y = p.y + DIRS[dir][1];
        if (dir !== opposite(p.dir) && inside(x, y) && state.trail[cellOf(x, y)] !== p.seat + 1) dirs.push(dir);
    }
    return dirs;
}

// 次の1歩で、相手と正面衝突しうるマス（自分の陣地の中は安全）
function risky(state, p, dir, foes) {
    const c = cellOf(p.x + DIRS[dir][0], p.y + DIRS[dir][1]);
    return state.owner[c] !== p.seat + 1 && foes.some(f => gap(f, c) <= 1);
}

// 2次元の累積和。mine(マス) が真の数を、長方形ごとにすぐ数えられるようにする
function table(match) {
    const sum = new Int32Array((SIZE + 1) * (SIZE + 1));
    const w = SIZE + 1;
    for (let y = 0; y < SIZE; y++) {
        let row = 0;
        for (let x = 0; x < SIZE; x++) {
            if (match(y * SIZE + x)) row++;
            sum[(y + 1) * w + x + 1] = sum[y * w + x + 1] + row;
        }
    }
    return (x0, y0, x1, y1) => sum[(y1 + 1) * w + x1 + 1] - sum[y0 * w + x1 + 1] - sum[(y1 + 1) * w + x0] + sum[y0 * w + x0];
}

// 今のマスから、前へ a・横へ b・戻りの四角を描く角の順。盤の外へ出るなら null
function loopFrom(p, out, side, a, b) {
    const [ox, oy] = DIRS[out];
    const [sx, sy] = DIRS[side];
    const x1 = p.x + ox * a;
    const y1 = p.y + oy * a;
    const x2 = x1 + sx * b;
    const y2 = y1 + sy * b;
    if (!inside(x1, y1) || !inside(x2, y2)) return null;
    const x3 = x2 - ox * a;
    const y3 = y2 - oy * a;
    return {
        way: [cellOf(x1, y1), cellOf(x2, y2), cellOf(x3, y3)],
        box: [Math.min(p.x, x2), Math.min(p.y, y2), Math.max(p.x, x2), Math.max(p.y, y2)],
        length: a * 2 + b
    };
}

const boxGap = (f, [x0, y0, x1, y1]) => Math.max(0, x0 - f.x, f.x - x1) + Math.max(0, y0 - f.y, f.y - y1);

// 陣地の外へ出る道を選ぶ。よい道がなければ null
function plan(state, p, style, foes) {
    const id = p.seat + 1;
    const outs = openDirs(state, p).filter(d => state.owner[cellOf(p.x + DIRS[d][0], p.y + DIRS[d][1])] !== id);
    if (!outs.length) return null;
    const loops = [];
    const sidesOf = (out) => (out % 2 === 1 ? [2, 4] : [1, 3]);
    if (p.level === 'easy') {
        // ときどき、相手を見ずに長く出る
        const long = random(state) < 0.1;
        for (const out of outs) {
            for (const side of sidesOf(out)) {
                const size = () => (long ? 6 + Math.floor(random(state) * 6) : 2 + Math.floor(random(state) * 2));
                const loop = loopFrom(p, out, side, size(), size());
                if (loop) loops.push(loop);
            }
        }
        return loops.length ? loops[Math.floor(random(state) * loops.length)].way : null;
    }
    const free = table(c => state.owner[c] !== id);
    const theirs = table(c => state.owner[c] !== id && state.owner[c] !== 0);
    let best = null;
    let top = 0;
    for (const out of outs) {
        for (const side of sidesOf(out)) {
            for (const a of style.sizes) {
                for (const b of style.sizes) {
                    const loop = loopFrom(p, out, side, a, b);
                    if (!loop || loop.length > style.trail) continue;
                    const near = foes.reduce((m, f) => Math.min(m, boxGap(f, loop.box)), 999);
                    if (near < loop.length * style.room + 2) continue;
                    let value = free(...loop.box) + (p.level === 'strong' ? theirs(...loop.box) * 0.6 : 0);
                    value /= loop.length + 4;
                    value *= 1 + random(state) * 0.2;
                    if (value > top) {
                        top = value;
                        best = loop;
                    }
                }
            }
        }
    }
    return best?.way ?? null;
}

// 角 target へ近づく向き
function toward(p, target, dirs) {
    const now = gap(p, target);
    return dirs.find(d => Math.abs(p.x + DIRS[d][0] - xOf(target)) + Math.abs(p.y + DIRS[d][1] - yOf(target)) < now);
}

// 踏みに行ける相手の線があれば、その向き
function hunt(state, p, style, foes) {
    if (!style.hunt) return 0;
    const id = p.seat + 1;
    const found = search(state, p, c => state.trail[c] !== 0 && state.trail[c] !== id);
    if (!found || found.dist > style.hunt) return 0;
    if (found.dist > 2) {
        // 相手が線を閉じる前に届き、自分の線が先に踏まれないときだけ
        const target = foes.find(f => f.seat === state.trail[found.cell] - 1);
        if (!target || found.dist >= homeGap(state, target, style.hunt)) return 0;
        if (p.trail.length && threat(state, p, foes) <= found.dist) return 0;
        if (p.trail.length + found.dist > style.trail) return 0;
    }
    return found.dir;
}

export function decide(state, seat) {
    const p = state.players[seat];
    const id = seat + 1;
    const style = STYLES[p.level] ?? STYLES.normal;
    const foes = state.players.filter(f => f.alive && f.seat !== seat);
    const dirs = openDirs(state, p);
    if (!dirs.length) return p.dir;
    // 正面衝突しうるマスは、ほかがあれば避ける
    const safe = p.level === 'easy' ? dirs : dirs.filter(d => !risky(state, p, d, foes));
    const usable = safe.length ? safe : dirs;
    const pick = (dir) => (usable.includes(dir) ? dir : usable.includes(p.dir) ? p.dir : usable[Math.floor(random(state) * usable.length)]);
    const mine = (c) => state.owner[c] === id;
    const outside = !mine(cellOf(p.x, p.y));
    p.ai ??= { way: [], home: false };
    const ai = p.ai;
    if (!outside && ai.home) Object.assign(ai, { way: [], home: false });

    const attack = hunt(state, p, style, foes);
    if (attack && usable.includes(attack)) {
        ai.way = [];
        return attack;
    }

    // 角に着いたら次の角へ
    const here = cellOf(p.x, p.y);
    while (ai.way.length && ai.way[0] === here) ai.way.shift();

    if (p.trail.length) {
        const back = search(state, p, mine);
        const far = back?.dist ?? 0;
        if (p.trail.length >= style.trail || threat(state, p, foes) <= far + style.margin) {
            ai.way = [];
            ai.home = true;
        }
        if (ai.home || !ai.way.length) return pick(back?.dir ?? p.dir);
        const dir = toward(p, ai.way[0], usable);
        if (dir) return dir;
        ai.way = [];
        ai.home = true;
        return pick(back?.dir ?? p.dir);
    }

    if (ai.way.length) {
        const dir = toward(p, ai.way[0], usable);
        if (dir) return dir;
        ai.way = [];
    }
    const way = plan(state, p, style, foes);
    if (way) {
        ai.way = way;
        const dir = toward(p, way[0], usable);
        if (dir) return dir;
        ai.way = [];
    }
    // 陣地の中では、外に接する所へ寄る。出ると危ないときは、中にとどまる
    const inner = usable.filter(d => mine(cellOf(p.x + DIRS[d][0], p.y + DIRS[d][1])));
    const open = search(state, p, c => !mine(c));
    if (open && open.dist > 1) return pick(open.dir);
    if (inner.length) return inner.includes(p.dir) && random(state) < 0.7 ? p.dir : inner[Math.floor(random(state) * inner.length)];
    return pick(open?.dir ?? p.dir);
}
