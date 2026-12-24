// 面を作って public/js/levels.js に書く（seed を固定しているので、何度流しても同じ）
//   node games/block-roll/scripts/make-levels.mjs
import fs from 'node:fs';
import { parseBoard, roll, startState, cellsOf, DIRS } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { createRandom } from '../public/js/random.js';

const PER_LEVEL = 15;

const KINDS = {
    easy: { w: 9, h: 8, islands: 1, fragile: 0, switches: [], par: [6, 16], seed: 11 },
    normal: { w: 10, h: 8, islands: 2, fragile: 5, switches: ['a', 'A'], par: [13, 26], seed: 22 },
    strong: { w: 11, h: 9, islands: 3, fragile: 7, switches: ['a', 'A', 'b', 'B'], par: [24, 70], seed: 33 }
};

function build(rand, kind) {
    const int = (n) => Math.floor(rand() * n);
    const { w: W, h: H } = kind;
    const grid = Array.from({ length: H }, () => Array(W).fill(' '));
    const islandCount = kind.islands === 2 && rand() < 0.35 ? 1 : kind.islands;
    const bandWidth = Math.floor((W - (islandCount - 1)) / islandCount);
    const islands = [];
    for (let i = 0; i < islandCount; i++) {
        const left = i * (bandWidth + 1);
        const cells = [];
        const rects = islandCount === 1 ? 4 + int(3) : 2 + int(2);
        let anchor = null;
        for (let r = 0; r < rects; r++) {
            const w = 2 + int(Math.min(3, bandWidth - 1));
            const h = 2 + int(2);
            let x = left + int(Math.max(1, bandWidth - w + 1));
            let y = int(H - h + 1);
            if (anchor) {
                const [ax, ay] = anchor[int(anchor.length)];
                x = Math.max(left, Math.min(left + bandWidth - w, ax - int(w)));
                y = Math.max(0, Math.min(H - h, ay - int(h)));
            }
            for (let dy = 0; dy < h; dy++) {
                for (let dx = 0; dx < w && x + dx < left + bandWidth; dx++) {
                    if (grid[y + dy][x + dx] === ' ') cells.push([x + dx, y + dy]);
                    grid[y + dy][x + dx] = '#';
                }
            }
            anchor = cells.slice();
        }
        islands.push(cells);
    }
    const pick = (cells) => {
        const free = cells.filter(([x, y]) => grid[y][x] === '#');
        return free.length ? free[int(free.length)] : null;
    };
    const put = (cell, ch) => { if (cell) grid[cell[1]][cell[0]] = ch; return Boolean(cell); };
    if (!put(pick(islands[0]), 'S') || !put(pick(islands.at(-1)), 'G')) return null;
    // 島と島を、橋でつなぐ
    for (let i = 1; i < islandCount; i++) {
        const gap = i * (bandWidth + 1) - 1;
        const rows = [];
        for (let y = 0; y < H; y++) if (grid[y][gap - 1] !== ' ' && grid[y][gap + 1] !== ' ') rows.push(y);
        if (!rows.length) return null;
        const y = rows[int(rows.length)];
        const group = String(i);
        grid[y][gap] = group;
        if (rows.includes(y + 1) && rand() < 0.5) grid[y + 1][gap] = group;
        const choices = kind.switches.filter((s) => s.toLowerCase() === (i === 1 ? 'a' : 'b'));
        if (!put(pick(islands[i - 1]), choices[int(choices.length)])) return null;
    }
    // 島が1つの「ふつう」は、薄い床を多めにする
    const fragile = kind.fragile && islandCount === 1 ? kind.fragile + 3 : kind.fragile;
    for (let i = 0; i < fragile; i++) put(pick(islands[int(islands.length)]), 'x');
    return grid.map((row) => row.join(''));
}

// どの手順でも触れない床を消して、左上に詰める
function trim(rows) {
    const board = parseBoard(rows);
    const used = new Set();
    const seen = new Set();
    let front = [startState(board)];
    while (front.length) {
        const next = [];
        for (const state of front) {
            const key = `${state.x},${state.y},${state.o},${state.bridges}`;
            if (seen.has(key)) continue;
            seen.add(key);
            for (const [x, y] of cellsOf(state)) used.add(`${x},${y}`);
            for (const dir of DIRS) {
                const result = roll(board, state, dir);
                if (!result.fell && !result.win) next.push(result.state);
                if (result.win) used.add(`${result.state.x},${result.state.y}`);
            }
        }
        front = next;
    }
    let out = board.cells.map((row, y) => [...row].map((ch, x) => (used.has(`${x},${y}`) ? ch : ' ')).join(''));
    while (out.length && !out[0].trim()) out = out.slice(1);
    while (out.length && !out.at(-1).trim()) out = out.slice(0, -1);
    const left = Math.min(...out.filter((r) => r.trim()).map((r) => r.length - r.trimStart().length));
    return out.map((row) => row.slice(left).trimEnd());
}

const parOf = (rows) => { const board = parseBoard(rows); return board.start ? solve(board, startState(board))?.length ?? 0 : 0; };

const levels = {};
for (const [name, kind] of Object.entries(KINDS)) {
    const rand = createRandom(kind.seed);
    const found = new Map();
    for (let i = 0; i < 600000 && found.size < 500; i++) {
        let rows = build(rand, kind);
        if (!rows) continue;
        let par = parOf(rows);
        if (par < kind.par[0] || par > kind.par[1]) continue;
        rows = trim(rows);
        par = parOf(rows);
        const text = rows.join('\n');
        if (!rows.join('').includes('G') || par < kind.par[0]) continue;
        const special = (re) => re.test(text);
        if (name === 'normal' && !special(/x|[aA]/)) continue;
        if (name === 'strong' && !(special(/[aA]/) && special(/[bB]/) && special(/x/))) continue;
        // 薄い床は、ないときより手数が伸びる面を優先する
        const plain = special(/x/) ? parOf(rows.map((r) => r.replaceAll('x', '#'))) : par;
        found.set(text, { rows, par, score: par - plain });
    }
    const list = [...found.values()].sort((a, b) => a.par - b.par || b.score - a.score);
    if (list.length < PER_LEVEL) throw new Error(`${name} の面が足りません（${list.length}）`);
    // 最短の手数が、短いものから長いものまで並ぶように選ぶ（長すぎる端は、少ない方から拾う）
    const byPar = new Map();
    for (const entry of list) byPar.set(entry.par, [...(byPar.get(entry.par) ?? []), entry]);
    const chosen = [];
    while (chosen.length < PER_LEVEL) {
        const pars = [...byPar.keys()].filter((par) => byPar.get(par).length).sort((a, b) => a - b);
        const want = PER_LEVEL - chosen.length;
        const picks = pars.length <= want ? pars : Array.from({ length: want }, (_, i) => pars[Math.floor((i + 0.5) * pars.length / want)]);
        for (const par of picks) chosen.push(byPar.get(par).shift());
    }
    levels[name] = chosen.sort((a, b) => a.par - b.par).map((l) => ({ par: l.par, rows: l.rows }));
    console.log(name, found.size, levels[name].map((l) => l.par).join(' '));
}

const body = Object.entries(levels).map(([name, list]) => `    ${name}: [\n${list.map((l) => `        { par: ${l.par}, rows: [${l.rows.map((r) => `'${r}'`).join(', ')}] }`).join(',\n')}\n    ]`).join(',\n');
fs.writeFileSync(new URL('../public/js/levels.js', import.meta.url), `// scripts/make-levels.mjs が作る（手で直さない）。par は幅優先の探索で求めた最短の手数\nexport const LEVELS = {\n${body}\n};\n`);
