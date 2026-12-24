/**
 * CPU：危ないマスの地図（いつ爆風が来るか）を作り、安全なマスへ逃げ、壁や相手をねらって爆弾を置く
 * 見えるものだけを使う（こわれる壁の下の道具は見ない）。迷いの乱数は、seed・刻み・席から作る
 */

import { nextRandom } from './random.js';
import {
    CELLS, FUSE, FLAME, SOFT, EMPTY, neighbor, blastCells, bombAt, moveTicks, posCell, nextShrink, xOf, yOf, SHRINK_ORDER, SHRINK_AT
} from './game.js';

// wall：迫る壁に気づく早さ（刻み）/ center：壁が迫る前に内側へ寄る
// sight：爆弾に気づくのは爆発の何刻み前か / attack：相手が届くときに置く割合 / hunt：相手を追う / careless：逃げ道を確かめずに置く割合
export const PROFILES = {
    easy: { wait: 36, sight: 45, attack: 0.08, farm: 0.15, careless: 0.25, idle: 0.55, margin: 0, wall: 0, center: false, hunt: false, items: false, trap: false },
    normal: { wait: 9, sight: Infinity, attack: 0.45, farm: 0.7, careless: 0, idle: 0.12, margin: 3, wall: 60, center: false, hunt: false, items: true, trap: false },
    strong: { wait: 3, sight: Infinity, attack: 1, farm: 1, careless: 0, idle: 0, margin: 6, wall: 240, center: true, hunt: true, items: true, trap: true }
};

// マスごとの、危ない時間 [from, to]（今からの刻み）。連鎖は早い方の爆弾に合わせる
export function dangerMap(state, { extra = null, sight = Infinity, wall = 180 } = {}) {
    const from = new Array(CELLS).fill(Infinity);
    const to = new Array(CELLS).fill(-Infinity);
    const mark = (c, a, b) => { from[c] = Math.min(from[c], a); to[c] = Math.max(to[c], b); };
    for (const f of state.flames) mark(f.cell, 0, f.t);
    const bombs = extra ? [...state.bombs, extra] : state.bombs;
    const view = extra ? { ...state, bombs } : state;
    const cells = bombs.map(b => blastCells(view, b));
    const times = bombs.map(b => b.fuse);
    for (let again = true; again;) {
        again = false;
        bombs.forEach((b, i) => {
            bombs.forEach((other, j) => {
                if (times[i] < times[j] && cells[i].includes(other.cell)) { times[j] = times[i]; again = true; }
            });
        });
    }
    bombs.forEach((b, i) => {
        if (times[i] > sight && b !== extra) return;
        for (const c of cells[i]) mark(c, times[i], times[i] + FLAME);
    });
    for (let i = 0; i <= wall / 24; i++) {
        const next = nextShrink(state, i);
        if (!next || next.frame - state.frame > wall) break;
        mark(next.cell, Math.max(0, next.frame - state.frame), Infinity);
    }
    return { from, to };
}

// 何番目に壁になるか（大きいほど長く残る）
const lasting = (cell) => { const i = SHRINK_ORDER.indexOf(cell); return i < 0 ? 0 : i; };

export const threatened = (danger, cell) => danger.from[cell] < Infinity;

// start から歩いて着けるマス。爆風と重ならない道だけを通る。戻り値：着いた順の [{ cell, steps, first }]
export function reachable(state, start, danger, mt, { margin = 0, blocked = null } = {}) {
    const seen = new Set([start]);
    const list = [{ cell: start, steps: 0, first: 0 }];
    for (let i = 0; i < list.length; i++) {
        const node = list[i];
        for (let dir = 1; dir <= 4; dir++) {
            const c = neighbor(node.cell, dir);
            if (c < 0 || seen.has(c) || c === blocked || state.grid[c] !== EMPTY || bombAt(state, c)) continue;
            const steps = node.steps + 1;
            const enter = (steps - 0.5) * mt - margin;
            const leave = (steps + 0.5) * mt + margin;
            if (leave >= danger.from[c] && enter <= danger.to[c]) continue;
            seen.add(c);
            list.push({ cell: c, steps, first: node.first || dir });
        }
    }
    return list;
}

const distance = (a, b) => Math.abs(xOf(a) - xOf(b)) + Math.abs(yOf(a) - yOf(b));

export function decide(state, seat) {
    const me = state.players[seat];
    const p = PROFILES[me.level];
    let rng = (state.seed ^ Math.imul(state.frame + 1, 0x9e3779b1) ^ Math.imul(seat + 7, 0x85ebca6b)) >>> 0;
    const random = () => { const r = nextRandom(rng); rng = r.state; return r.value; };
    const mt = moveTicks(me);
    const here = me.cell;
    const danger = dangerMap(state, { sight: p.sight, wall: p.wall });
    const closing = p.center && state.frame > SHRINK_AT - 900;
    const result = (dir, bomb = false, wait = p.wait) => ({ dir, bomb, wait: dir ? 1 : Math.max(1, wait) });

    // 危ないマスにいれば、いちばん近い安全なマスへ
    if (threatened(danger, here)) {
        const ways = reachable(state, here, danger, mt, { margin: p.margin });
        const spots = ways.filter(w => !threatened(danger, w.cell));
        const safe = closing ? spots.sort((a, b) => (lasting(b.cell) - b.steps * 6) - (lasting(a.cell) - a.steps * 6))[0] : spots[0];
        if (safe) return result(safe.first);
        const tight = reachable(state, here, danger, mt);
        const late = tight.filter(w => w.steps).sort((a, b) => danger.from[b.cell] - danger.from[a.cell])[0];
        return result(late && danger.from[late.cell] > danger.from[here] ? late.first : 0, false, 2);
    }

    const foes = state.players.filter((o, i) => i !== seat && o.alive).map(posCell);
    const own = state.bombs.filter(b => b.owner === seat).length;
    const bomb = { cell: here, owner: seat, fuse: FUSE, range: me.range };
    if (own < me.maxBombs && !bombAt(state, here)) {
        const blast = blastCells(state, bomb);
        const hitsFoe = foes.some(c => blast.includes(c));
        const hitsWall = blast.some(c => state.grid[c] === SOFT && !threatened(danger, c));
        let want = (hitsFoe && random() < p.attack) || (hitsWall && random() < p.farm);
        const after = want || p.trap ? dangerMap(state, { extra: bomb, wall: p.wall }) : null;
        // 相手の逃げ場をなくせるなら置く
        if (!want && p.trap && foes.some(c => distance(c, here) <= 5)) {
            want = state.players.some((o, i) => i !== seat && o.alive && distance(posCell(o), here) <= 5
                && threatened(after, posCell(o))
                && !reachable(state, posCell(o), after, moveTicks(o), { blocked: here }).some(w => !threatened(after, w.cell)));
        }
        if (want) {
            const escape = reachable(state, here, after, mt, { margin: p.margin }).find(w => !threatened(after, w.cell));
            if (escape) return { dir: escape.first, bomb: true, wait: 1 };
            if (random() < p.careless) return { dir: 0, bomb: true, wait: p.wait };
        }
    }

    if (random() < p.idle) return result(0);
    const ways = reachable(state, here, danger, mt, { margin: p.margin }).filter(w => !threatened(danger, w.cell));
    if (me.level === 'easy') {
        const next = ways.filter(w => w.steps === 1);
        return result(next.length ? next[Math.floor(random() * next.length)].first : 0);
    }
    const value = (w) => {
        let v = -w.steps * 2;
        if (p.items && state.items[w.cell]) v += 30;
        if (closing) v += lasting(w.cell) * 0.6;
        if (own < me.maxBombs) {
            const blast = blastCells(state, { cell: w.cell, range: me.range });
            const walls = blast.filter(c => state.grid[c] === SOFT && !threatened(danger, c)).length;
            v += walls * 5;
            if (p.hunt && foes.some(c => blast.includes(c))) v += 18;
        }
        if (p.hunt && foes.length) v -= Math.min(...foes.map(c => distance(c, w.cell))) * 1.5;
        else v += random() * 3;
        return v;
    };
    let best = null;
    for (const w of ways) {
        const v = value(w);
        if (!best || v > best.v) best = { v, w };
    }
    return result(best?.w.first ?? 0, false, p.wait);
}

// 席のおすすめの操作（オンラインの通し試験が使う）。advance は試験のための早送り（フレーム数）
// 爆弾は、開始前の秒読みの間はサーバーが受け付けないので、移動だけを返す
export function suggest(game, seat) {
    if (game.phase === 'over' || !game.players[seat]?.alive) return null;
    return { type: 'move', dir: decide(game, seat).dir, advance: 10 };
}
