/**
 * 強い CPU の読み（DOM に依存しない）
 *
 * パッチワークに隠れた情報はないので、自分と相手の手を先まで読む（アルファベータ法。浅い読みから順に深くする）。
 * 手は「進む」と「先の3枚を買う」。置き場所は、接する辺が多く孤立した空きが少ない1か所に決めて読む。
 * 時間の盤の手番の順・収入・革のパッチ・7×7 も進めて、最後はボタンに換算した値打ちの差で比べる。
 * 打ち切りは、時間ではなく読んだ局面の数
 */

import { ORIENTATIONS, QUILT_SIZE, INCOME_SPACES, END, BONUS_SIZE, BONUS_POINTS, patchArea } from './game.js';
import { PATCHES } from './patches.js';

const FULL = (1 << QUILT_SIZE) - 1;
const bits = new Uint8Array(1 << QUILT_SIZE).map((_, v) => { let n = 0; for (let x = v; x; x &= x - 1) n++; return n; });
const WINDOW = (1 << BONUS_SIZE) - 1;
const CONTACT = 0.5;  // 置き場所の良さ：接する辺1つ
const HOLE = 3;       // 置き場所の良さ：孤立した空きマス1つ

// パッチごとの置き方（行ごとのビット）と、まわりのマス
const SHAPES = ORIENTATIONS.map(forms => forms.flatMap((cells, orient) => {
    const w = Math.max(...cells.map(c => c[0])) + 1;
    const h = Math.max(...cells.map(c => c[1])) + 1;
    const list = [];
    for (let y = 0; y <= QUILT_SIZE - h; y++) {
        for (let x = 0; x <= QUILT_SIZE - w; x++) {
            const rows = new Array(h).fill(0);
            for (const [cx, cy] of cells) rows[cy] |= 1 << (cx + x);
            const around = new Array(QUILT_SIZE).fill(0);
            let walls = 0;
            for (const [cx, cy] of cells) {
                for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                    const nx = cx + x + dx;
                    const ny = cy + y + dy;
                    if (nx < 0 || ny < 0 || nx >= QUILT_SIZE || ny >= QUILT_SIZE) walls++;
                    else around[ny] |= 1 << nx;
                }
            }
            for (let r = 0; r < h; r++) around[y + r] &= ~rows[r];
            list.push({ orient, x, y, rows, around, walls });
        }
    }
    return list;
}));

const toRows = quilt => quilt.map(row => row.reduce((m, c, x) => (c === null ? m : m | (1 << x)), 0));

// 空きマスのうち、上下左右に空きのないもの
function isolated(rows) {
    let n = 0;
    for (let y = 0; y < QUILT_SIZE; y++) {
        const e = ~rows[y] & FULL;
        const up = y ? ~rows[y - 1] & FULL : 0;
        const down = y < QUILT_SIZE - 1 ? ~rows[y + 1] & FULL : 0;
        n += bits[e & ~((e << 1) | (e >> 1) | up | down) & FULL];
    }
    return n;
}

// 7×7 の正方形がすべて埋まっているか
function fullSquare(rows) {
    for (let y = 0; y <= QUILT_SIZE - BONUS_SIZE; y++) {
        for (let x = 0; x <= QUILT_SIZE - BONUS_SIZE; x++) {
            let r = 0;
            while (r < BONUS_SIZE && ((rows[y + r] >> x) & WINDOW) === WINDOW) r++;
            if (r === BONUS_SIZE) return true;
        }
    }
    return false;
}

// いちばん良い置き方。置けなければ null
function bestPlace(rows, id) {
    let best = null;
    let bestScore = -Infinity;
    const next = rows.slice();
    for (const s of SHAPES[id]) {
        let ok = true;
        for (let r = 0; r < s.rows.length; r++) if (rows[s.y + r] & s.rows[r]) { ok = false; break; }
        if (!ok) continue;
        let contact = s.walls;
        for (let y = 0; y < QUILT_SIZE; y++) if (s.around[y]) contact += bits[s.around[y] & rows[y]];
        for (let r = 0; r < s.rows.length; r++) next[s.y + r] |= s.rows[r];
        const score = contact * CONTACT - isolated(next) * HOLE;
        for (let r = 0; r < s.rows.length; r++) next[s.y + r] = rows[s.y + r];
        if (score > bestScore) { bestScore = score; best = s; }
    }
    return best;
}

const place = (rows, s) => {
    const next = rows.slice();
    for (let r = 0; r < s.rows.length; r++) next[s.y + r] |= s.rows[r];
    return next;
};

const incomesAfter = pos => { let n = 0; for (const s of INCOME_SPACES) if (s > pos) n++; return n; };
const emptyCount = rows => rows.reduce((s, r) => s + QUILT_SIZE - bits[r], 0);

// その人の今の値打ち（ボタンに換算）。残りの時間1は、ボタン1と見なす
const worth = p => p.buttons + p.income * incomesAfter(p.pos) - 2 * emptyCount(p.rows) + p.bonus + (END - p.pos);

const current = st => (st.p[0].pos !== st.p[1].pos ? (st.p[0].pos < st.p[1].pos ? 0 : 1) : st.top);

function checkBonus(st, seat) {
    if (!st.bonusTaken && fullSquare(st.p[seat].rows)) {
        st.bonusTaken = true;
        st.p[seat].bonus = BONUS_POINTS;
    }
}

// 時間を進める（収入と革のパッチ）
function moveTo(st, seat, target) {
    const p = st.p[seat];
    const start = p.pos;
    for (const s of INCOME_SPACES) if (s > start && s <= target) p.buttons += p.income;
    if (target !== start) st.top = seat;
    p.pos = target;
    if (st.leather.some(s => s > start && s <= target)) {
        const got = st.leather.filter(s => s > start && s <= target).length;
        st.leather = st.leather.filter(s => !(s > start && s <= target));
        for (let i = 0; i < got; i++) {
            const s = bestPlace(p.rows, LEATHER);
            if (!s) break;
            p.rows = place(p.rows, s);
        }
        checkBonus(st, seat);
    }
}

// 革のパッチ（1×1）の置き方は、パッチの後ろに足す
const LEATHER = SHAPES.length;
{
    const list = [];
    for (let y = 0; y < QUILT_SIZE; y++) {
        for (let x = 0; x < QUILT_SIZE; x++) {
            const around = new Array(QUILT_SIZE).fill(0);
            let walls = 0;
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const nx = x + dx;
                const ny = y + dy;
                if (nx < 0 || ny < 0 || nx >= QUILT_SIZE || ny >= QUILT_SIZE) walls++;
                else around[ny] |= 1 << nx;
            }
            list.push({ orient: 0, x, y, rows: [1 << x], around, walls });
        }
    }
    SHAPES.push(list);
}

const clone = st => ({ p: [{ ...st.p[0] }, { ...st.p[1] }], ring: st.ring, top: st.top, leather: st.leather, bonusTaken: st.bonusTaken });

// 打てる手と、打ったあとの状態
function children(st, seat) {
    const me = st.p[seat];
    const out = [];
    for (let choice = 0; choice < Math.min(3, st.ring.length); choice++) {
        const id = st.ring[choice];
        const patch = PATCHES[id];
        if (me.buttons < patch.cost) continue;
        const s = bestPlace(me.rows, id);
        if (!s) continue;
        const next = clone(st);
        const p = next.p[seat];
        p.buttons -= patch.cost;
        p.income += patch.income;
        p.rows = place(p.rows, s);
        next.ring = [...st.ring.slice(choice + 1), ...st.ring.slice(0, choice)];
        checkBonus(next, seat);
        moveTo(next, seat, Math.min(END, p.pos + patch.time));
        out.push({ command: { type: 'buy', choice, orient: s.orient, x: s.x, y: s.y }, state: next });
    }
    const next = clone(st);
    const target = Math.min(END, next.p[1 - seat].pos + 1);
    next.p[seat].buttons += target - next.p[seat].pos;
    moveTo(next, seat, target);
    out.push({ command: { type: 'advance' }, state: next });
    return out;
}

const finished = st => st.p[0].pos === END && st.p[1].pos === END;

// me から見た値打ちの差。終わった局面は得点の差
function value(st, me) {
    if (!finished(st)) return worth(st.p[me]) - worth(st.p[1 - me]);
    const score = p => p.buttons - 2 * emptyCount(p.rows) + p.bonus;
    return score(st.p[me]) - score(st.p[1 - me]);
}

function search(st, me, depth, alpha, beta, budget) {
    if (depth === 0 || finished(st) || budget.nodes <= 0) return value(st, me);
    budget.nodes--;
    const seat = current(st);
    const list = children(st, seat);
    if (seat === me) {
        let best = -Infinity;
        for (const c of list) {
            const v = search(c.state, me, depth - 1, alpha, beta, budget);
            if (v > best) best = v;
            if (best > alpha) alpha = best;
            if (alpha >= beta) break;
        }
        return best;
    }
    let best = Infinity;
    for (const c of list) {
        const v = search(c.state, me, depth - 1, alpha, beta, budget);
        if (v < best) best = v;
        if (best < beta) beta = best;
        if (alpha >= beta) break;
    }
    return best;
}

// limit: { depth: 読む手の数の上限, nodes: 読む局面の数の上限 }
export function searchCommand(game, seat, limit) {
    const rows = game.players.map(p => toRows(p.quilt));
    if (game.pendingLeather) {
        const { x, y } = bestPlace(rows[seat], LEATHER);
        return { type: 'leather', x, y };
    }
    const st = {
        p: game.players.map((p, i) => ({ buttons: p.buttons, income: p.income, pos: p.position, rows: rows[i], bonus: p.bonus ? BONUS_POINTS : 0 })),
        ring: game.ring, top: game.top, leather: game.leatherLeft, bonusTaken: game.bonusOwner !== null
    };
    const list = children(st, seat);
    // 浅い読みから順に深くする。手の数が上限に達した深さは使わない
    let best = list.at(-1).command;
    let order = list;
    const budget = { nodes: limit.nodes };
    for (let depth = 0; depth < limit.depth; depth++) {
        const scored = [];
        let alpha = -Infinity;
        for (const c of order) {
            const v = search(c.state, seat, depth, alpha, Infinity, budget);
            scored.push({ c, v });
            if (v > alpha) alpha = v;
        }
        if (budget.nodes <= 0) break;
        scored.sort((a, b) => b.v - a.v);
        order = scored.map(s => s.c);
        best = order[0].command;
    }
    return best;
}
