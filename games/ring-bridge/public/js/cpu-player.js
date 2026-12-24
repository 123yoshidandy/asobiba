/**
 * CPU とヒント。見えない情報はない
 * やさしい：ほとんどでたらめ。ふつう：少ない回数の試し打ちで選び、迷いがある
 * つよい：モンテカルロ木探索（試し打ちの回数で打ち切る。時間では打ち切らない）
 */

import { geometry, legalCommands, winAt, bits } from './rules.js';
import { createRandom } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

export const CPU_STYLES = {
    easy: { takeWin: 0.2 },
    normal: { playouts: 250, blunder: 0.12, block: 0.7 },
    strong: { playouts: 9000, block: 1 }
};

const RAVE = 0.0009;
const EXPAND_AT = 2;

// 試し打ち用の盤。つながりは union-find で持ち、置くたびに勝ちを調べる
export function createSim(geo) {
    const n = geo.count;
    const cells = new Int8Array(n);
    const parent = new Int16Array(n);
    const corner = new Int16Array(n);
    const edge = new Int16Array(n);
    const find = (i) => {
        while (parent[i] !== i) {
            parent[i] = parent[parent[i]];
            i = parent[i];
        }
        return i;
    };
    // その色を at に置いて、勝ちになるか
    function play(at, color) {
        cells[at] = color;
        parent[at] = at;
        corner[at] = geo.corner[at];
        edge[at] = geo.edge[at];
        const around = geo.around[at];
        // 輪：まわりの自分の石の「ひと続き」が2つ以上、同じつながりなら、間の何かを囲む
        let ring = false;
        let start = -1;
        for (let k = 0; k < 6; k++) {
            if (around[k] < 0 || cells[around[k]] !== color) {
                start = k;
                break;
            }
        }
        if (start >= 0) {
            const seen = [];
            let inRun = false;
            for (let k = 1; k <= 6; k++) {
                const cell = around[(start + k) % 6];
                const own = cell >= 0 && cells[cell] === color;
                if (own && !inRun) {
                    const root = find(cell);
                    if (seen.includes(root)) ring = true;
                    else seen.push(root);
                }
                inRun = own;
            }
        }
        let root = at;
        for (const cell of around) {
            if (cell < 0 || cells[cell] !== color) continue;
            const other = find(cell);
            if (other === root) continue;
            parent[other] = root;
            corner[root] |= corner[other];
            edge[root] |= edge[other];
        }
        if (ring || bits(corner[root]) >= 2 || bits(edge[root]) >= 3) return true;
        // 自分の石だけを囲む輪（まわり6個が自分の石の石ができた）
        for (const x of [at, ...geo.near[at]]) {
            if (cells[x] === color && !geo.border[x] && geo.near[x].every(c => cells[c] === color)) return true;
        }
        return false;
    }
    return {
        cells,
        play,
        load(from) {
            cells.fill(0);
            for (let i = 0; i < n; i++) if (from.cells[i]) play(i, from.cells[i]);
        },
        save() {
            return [cells.slice(), parent.slice(), corner.slice(), edge.slice()];
        },
        restore([c, p, co, ed]) {
            cells.set(c);
            parent.set(p);
            corner.set(co);
            edge.set(ed);
        }
    };
}

const createNode = (n) => ({ visits: 0, n: new Float64Array(n), w: new Float64Array(n), an: new Float64Array(n), aw: new Float64Array(n), kids: new Array(n).fill(null) });

// モンテカルロ木探索（試し打ちの中で打たれた手も点に使う）。moves の中から、いちばん多く調べた手
function search(state, moves, playouts, random) {
    const geo = geometry(state.size);
    const count = geo.count;
    const sim = createSim(geo);
    sim.load(state);
    const base = sim.save();
    const allowed = new Set(moves);
    const root = createNode(count);
    const empties = [];
    for (let i = 0; i < count; i++) if (!state.cells[i]) empties.push(i);
    const owner = new Int8Array(count);
    const order = new Int16Array(empties.length);
    for (let t = 0; t < playouts; t++) {
        sim.restore(base);
        owner.fill(0);
        let node = root;
        let color = state.turn;
        let winner = 0;
        const path = [];
        let free = empties.length;
        // 木の中を下る
        while (node && free > 0 && !winner) {
            let best = -1;
            let bestValue = -Infinity;
            for (const move of empties) {
                if (sim.cells[move] || (node === root && !allowed.has(move))) continue;
                const n = node.n[move];
                const an = node.an[move];
                const beta = an / (an + n + 4 * RAVE * an * n || 1);
                const value = n || an ? (1 - beta) * (n ? node.w[move] / n : 0.5) + beta * (an ? node.aw[move] / an : 0.5) : 0.65 + random() * 0.01;
                if (value > bestValue) {
                    bestValue = value;
                    best = move;
                }
            }
            if (best < 0) break;
            path.push({ node, move: best, color });
            owner[best] = color;
            free--;
            if (sim.play(best, color)) winner = color;
            if (node.n[best] >= EXPAND_AT && !node.kids[best]) node.kids[best] = createNode(count);
            node = node.kids[best];
            color = 3 - color;
        }
        // 残りはでたらめに打つ
        if (!winner) {
            let length = 0;
            for (const move of empties) if (!sim.cells[move]) order[length++] = move;
            while (length > 0 && !winner) {
                const k = Math.floor(random() * length);
                const move = order[k];
                order[k] = order[--length];
                owner[move] = color;
                if (sim.play(move, color)) winner = color;
                color = 3 - color;
            }
        }
        for (const { node: at, move, color: mover } of path) {
            const score = winner === 0 ? 0.5 : winner === mover ? 1 : 0;
            at.visits++;
            at.n[move]++;
            at.w[move] += score;
            for (const other of empties) {
                if (owner[other] !== mover) continue;
                at.an[other]++;
                at.aw[other] += score;
            }
        }
    }
    return moves.reduce((a, b) => (root.n[b] > root.n[a] ? b : a));
}

// そこに color を置けば勝てるマス
function winningCells(state, color) {
    const cells = state.cells.slice();
    const found = [];
    for (let at = 0; at < cells.length; at++) {
        if (cells[at]) continue;
        cells[at] = color;
        if (winAt(state.size, cells, at)) found.push(at);
        cells[at] = 0;
    }
    return found;
}

// 初手が真ん中の近くなら、交換して自分のものにする
function worthSwapping(state) {
    const geo = geometry(state.size);
    const at = state.cells.findIndex(c => c !== 0);
    const [q, r] = geo.coords[at];
    return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= state.size - 3;
}

export function chooseCommand(state, level, seed = 0) {
    const legal = legalCommands(state);
    if (legal.length < 2) return legal[0] ?? null;
    const style = CPU_STYLES[normalizeLevel(level)];
    const random = createRandom(seed);
    const places = legal.filter(c => c.type === 'place').map(c => c.at);
    const place = (at) => ({ type: 'place', at });
    const any = () => place(places[Math.floor(random() * places.length)]);
    const wins = winningCells(state, state.turn);
    if (style.takeWin !== undefined) return wins.length && random() < style.takeWin ? place(wins[0]) : any();
    if (wins.length) return place(wins[0]);
    const threats = winningCells(state, 3 - state.turn);
    if (threats.length && random() < style.block) return place(threats[0]);
    if (legal.some(c => c.type === 'swap') && worthSwapping(state)) return { type: 'swap' };
    if (style.blunder && random() < style.blunder) return any();
    return place(search(state, places, style.playouts, random));
}

const seedOf = (game) => game.state.cells.reduce((a, c) => (Math.imul(a, 31) + c + 1) >>> 0, game.ply * 97 + game.current + 7);

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current].isCPU;

export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const chosen = chooseCommand(game.state, game.players[seat].cpuLevel, seedOf(game)) ?? game.legal()[0];
    return game.applyCommand(seat, chosen) || game.applyCommand(seat, game.legal()[0]);
}

export function suggest(game, seat) {
    if (game.isOver() || seat !== game.current) return null;
    return chooseCommand(game.state, 'strong', seedOf(game));
}
