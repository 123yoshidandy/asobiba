/**
 * 面を作る：seed の乱数で部屋と管を置き、すべての抜き順を調べて、解けて手応えの合うものを選ぶ
 *   node tools/make-levels.mjs   （public/js/levels.js を書き直す）
 */
import fs from 'node:fs';
import { createRandom } from '../public/js/random.js';

const COUNT = 16;
const COLS = 3;
const out = new URL('../public/js/levels.js', import.meta.url);
if (!fs.existsSync(out)) fs.writeFileSync(out, 'export const LEVEL_DATA = { easy: [], normal: [], strong: [] };\n');
const rules = await import('../public/js/game.js');

// chance：無作為に抜いたときにクリアする確率の幅
const SPEC = {
    easy: { rows: [2], colors: 2, sources: [2], alt: 0.45, hold: 0.3, pins: [3, 5], chance: [0.2, 0.62], steps: 2, turns: 0 },
    normal: { rows: [3], colors: 3, sources: [2, 3], alt: 0.45, hold: 0.35, pins: [5, 7], chance: [0.05, 0.2], steps: 4, turns: 1 },
    strong: { rows: [3, 4], colors: 3, sources: [3], alt: 0.55, hold: 0.35, pins: [7, 10], chance: [0.002, 0.045], steps: 6, turns: 2 }
};

function build(spec, rand) {
    const int = (n) => Math.floor(rand() * n);
    const rows = spec.rows[int(spec.rows.length)];
    const sources = spec.sources[int(spec.sources.length)];
    const cups = Array.from({ length: COLS }, () => (rand() < 0.1 ? -1 : int(Math.min(spec.colors, sources))));
    const free = [0, 1, 2];
    const start = [];
    for (let i = 0; i < sources; i++) start.push(free.splice(int(free.length), 1)[0]);
    const colorOf = new Map(start.map((c, i) => [c, i % spec.colors]));
    const grid = [];
    for (let r = 0; r < rows; r++) {
        const crossed = [];                       // 管が交差しないように
        for (let c = 0; c < COLS; c++) {
            const near = [c - 1, c, c + 1].filter((t) => t >= 0 && t < COLS && !crossed.some(([a, b]) => a < c && b > t));
            const pick = () => near[int(near.length)];
            const node = { r, c, out: pick() };
            if (near.length > 1 && rand() < spec.alt) {
                do node.alt = pick(); while (node.alt === node.out);
            }
            crossed.push([c, node.out]);
            if (node.alt !== undefined) crossed.push([c, node.alt]);
            if (r === 0 && colorOf.has(c)) Object.assign(node, { hold: true, color: colorOf.get(c), count: 3 + int(2) });
            else if (r > 0 && rand() < spec.hold) node.hold = true;
            grid.push(node);
        }
    }
    // 玉が通ることのある部屋だけを残す
    const used = new Set(start);
    for (let i = 0; i < grid.length; i++) {
        const node = grid[i];
        if (!used.has(i) || node.r === rows - 1) continue;
        for (const t of [node.out, node.alt]) if (t !== undefined) used.add((node.r + 1) * COLS + t);
    }
    const kept = [...used].sort((a, b) => a - b);
    const to = (node, t) => (node.r === rows - 1 ? -(t + 1) : kept.indexOf((node.r + 1) * COLS + t));
    const nodes = kept.map((i) => {
        const node = grid[i];
        const result = { r: node.r, c: node.c, out: to(node, node.out) };
        if (node.alt !== undefined) result.alt = to(node, node.alt);
        if (node.hold) result.hold = true;
        if (node.count) Object.assign(result, { color: node.color, count: node.count });
        return result;
    });
    // どの管もつながらない器は、穴にする
    const reached = new Set(nodes.flatMap((n) => [n.out, n.alt]).filter((t) => t < 0));
    return { rows, nodes, cups: cups.map((color, i) => (reached.has(-(i + 1)) ? color : -1)) };
}

// 無作為に抜き続けたときにクリアする確率
function chanceOf(board, pos, memo) {
    if (pos.failed) return 0;
    if (rules.solved(pos)) return 1;
    const key = JSON.stringify([pos.pulled, pos.rooms]);
    if (memo.has(key)) return memo.get(key);
    const left = pos.pulled.flatMap((p, i) => (p ? [] : [i]));
    let sum = 0;
    for (const i of left) {
        const next = structuredClone(pos);
        rules.pullPin(board, next, i);
        sum += chanceOf(board, next, memo);
    }
    const value = left.length ? sum / left.length : 0;
    memo.set(key, value);
    return value;
}

function make(level, seed) {
    const spec = SPEC[level];
    const rand = createRandom(seed);
    const found = [];
    const seen = new Set();
    for (let i = 0; i < 400000 && found.length < COUNT; i++) {
        const board = build(spec, rand);
        const pins = rules.pinsOf(board);
        if (pins.length < spec.pins[0] || pins.length > spec.pins[1]) continue;
        const path = rules.solve(board);
        if (!path || path.length < spec.steps || path.filter((p) => pins[p].type === 'turn').length < spec.turns) continue;
        const chance = chanceOf(board, rules.initialBoard(board), new Map());
        if (chance < spec.chance[0] || chance > spec.chance[1]) continue;
        const key = JSON.stringify(board.nodes.map((n) => [n.r, n.c, n.out, n.alt, n.hold, Boolean(n.count)]));
        if (seen.has(key)) continue;
        seen.add(key);
        found.push({ board, chance });
    }
    if (found.length < COUNT) throw new Error(`${level} の面が ${found.length} 個しか作れません`);
    // やさしいものから並べる
    return found.sort((a, b) => b.chance - a.chance).map((f) => f.board);
}

const data = { easy: make('easy', 11), normal: make('normal', 22), strong: make('strong', 33) };
const body = Object.entries(data).map(([level, list]) => `    ${level}: [\n${list.map((b) => `        ${JSON.stringify(b)}`).join(',\n')}\n    ]`).join(',\n');
fs.writeFileSync(out, `// tools/make-levels.mjs で作った面（手で直さない）\nexport const LEVEL_DATA = {\n${body}\n};\n`);
