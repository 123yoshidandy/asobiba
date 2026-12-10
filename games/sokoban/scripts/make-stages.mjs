// ステージ（public/js/puzzles/sokoban/stages.js）を作り直す道具。ふだんは使わない（作った結果は stages.js に固定してある）
// 逆算で作る：荷物がすべて置き場にある盤から、荷物を「引く」向きにでたらめに動かして散らす（＝かならず解ける）。
// そのあと solveFrom で最短の押す回数を求め、難しさの目安（荷物の数・押す回数）に合うものを、易しい順に選ぶ
// 使い方: node games/sokoban/scripts/make-stages.mjs [出力先.js]
import { writeFileSync } from 'node:fs';
import { createRandom, hashSeed } from '../public/js/random.js';
import { DIRS, DIR_KEYS, OPPOSITE, boardInfo, solveFrom, validPuzzle } from '../public/js/puzzles/sokoban/logic.js';

// 難しさごとの、面ごとの目安：荷物の数・盤の大きさ・最短の押す回数の範囲。面を重ねるほど、荷物と押す回数が増える
const TIERS = {
    easy: [[1, 6, 5, 3, 6], [1, 6, 5, 4, 7], [1, 7, 5, 5, 9], [1, 7, 6, 6, 11], [2, 6, 6, 6, 10], [2, 7, 6, 8, 13],
        [2, 7, 6, 10, 16], [2, 7, 7, 12, 18], [3, 7, 6, 8, 14], [3, 7, 6, 10, 16], [3, 8, 6, 12, 18], [3, 8, 7, 14, 22]],
    normal: [[3, 8, 7, 16, 26], [3, 8, 8, 18, 28], [3, 9, 8, 20, 30], [4, 8, 7, 18, 28], [4, 8, 8, 20, 30], [4, 9, 8, 22, 34],
        [4, 9, 8, 24, 36], [4, 9, 9, 26, 38], [5, 8, 8, 22, 34], [5, 9, 8, 24, 36], [5, 9, 9, 26, 40], [5, 10, 9, 28, 42]],
    hard: [[4, 8, 8, 40, 60], [5, 8, 8, 40, 60], [5, 8, 8, 44, 64], [5, 9, 8, 44, 64], [5, 8, 7, 40, 64], [4, 9, 9, 40, 70],
        [4, 10, 9, 40, 70], [5, 9, 9, 50, 80], [4, 9, 8, 40, 70], [5, 10, 9, 50, 80], [4, 10, 10, 40, 80], [5, 10, 10, 50, 80]]
};

function makeRoom(random, width, height, wallRate) {
    const wall = Array.from({ length: height }, (_, r) => Array.from({ length: width }, (_, c) => r === 0 || c === 0 || r === height - 1 || c === width - 1));
    for (let r = 1; r < height - 1; r++) for (let c = 1; c < width - 1; c++) if (random() < wallRate) wall[r][c] = true;
    // いちばん大きい床のつながりだけを残す
    const label = Array.from({ length: height }, () => Array(width).fill(-1));
    const sizes = [];
    for (let r = 0; r < height; r++) {
        for (let c = 0; c < width; c++) {
            if (wall[r][c] || label[r][c] >= 0) continue;
            const id = sizes.length;
            let size = 0;
            const stack = [[r, c]];
            label[r][c] = id;
            while (stack.length) {
                const [y, x] = stack.pop();
                size++;
                for (const [dy, dx] of Object.values(DIRS)) {
                    const ny = y + dy;
                    const nx = x + dx;
                    if (!wall[ny][nx] && label[ny][nx] < 0) { label[ny][nx] = id; stack.push([ny, nx]); }
                }
            }
            sizes.push(size);
        }
    }
    const best = sizes.indexOf(Math.max(...sizes));
    const floor = [];
    for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) if (label[r][c] === best) floor.push(r * width + c);
    return { floor, width, height };
}

// 荷物がすべて置き場にある盤を作り、荷物を引いて散らす。戻り値：問題の行（散らせなければ null）
function scatter(random, { width, height, boxes, wallRate, pulls }) {
    const { floor } = makeRoom(random, width, height, wallRate);
    if (floor.length < boxes * 3 + 6) return null;
    const open = new Set(floor);
    const pool = floor.slice();
    const pick = () => pool.splice(Math.floor(random() * pool.length), 1)[0];
    const goals = Array.from({ length: boxes }, pick);
    let boxCells = goals.slice();
    let player = pick();
    const at = (cell, key) => {
        const r = Math.floor(cell / width) + DIRS[key][0];
        const c = (cell % width) + DIRS[key][1];
        const next = r * width + c;
        return open.has(next) ? next : -1;
    };
    // 自分が行ける範囲
    const region = () => {
        const seen = new Set([player]);
        const queue = [player];
        for (let head = 0; head < queue.length; head++) {
            for (const key of DIR_KEYS) {
                const to = at(queue[head], key);
                if (to >= 0 && !boxCells.includes(to) && !seen.has(to)) { seen.add(to); queue.push(to); }
            }
        }
        return seen;
    };
    let done = 0;
    let lastIndex = -1;
    for (let iter = 0; iter < pulls * 30 && done < pulls; iter++) {
        const reachable = region();
        const options = [];
        boxCells.forEach((box, index) => {
            for (const key of DIR_KEYS) {
                // 荷物 box を、自分が stand（box の key の反対側）から、さらに反対側 back へ引く
                const stand = at(box, OPPOSITE[key]);
                const back = stand >= 0 ? at(stand, OPPOSITE[key]) : -1;
                if (stand >= 0 && back >= 0 && reachable.has(stand) && !boxCells.includes(back)) options.push({ index, stand, back });
            }
        });
        if (!options.length) break;
        // 同じ荷物を続けて引くほうを選びやすくする（荷物が置き場から遠くへ運ばれ、押す回数が増える）
        const same = options.filter(option => option.index === lastIndex);
        const pool2 = same.length && random() < 0.8 ? same : options;
        const { index, stand, back } = pool2[Math.floor(random() * pool2.length)];
        lastIndex = index;
        boxCells = boxCells.slice();
        boxCells[index] = stand;
        player = back;
        done++;
    }
    // 最後の自分の位置は、行ける範囲からえらぶ
    const last = [...region()];
    player = last[Math.floor(random() * last.length)];
    if (done < Math.min(pulls, 3)) return null;
    // 荷物が置き場から動いていないものがあれば捨てる（はじめから終わっている荷物は面白くない）
    if (boxCells.some(cell => goals.includes(cell))) return null;
    const rows = [];
    for (let r = 0; r < height; r++) {
        let line = '';
        for (let c = 0; c < width; c++) {
            const cell = r * width + c;
            if (!open.has(cell)) { line += '#'; continue; }
            const g = goals.includes(cell);
            const b = boxCells.includes(cell);
            const p = player === cell;
            line += b ? (g ? '*' : '$') : p ? (g ? '+' : '@') : g ? '.' : ' ';
        }
        rows.push(line);
    }
    return rows;
}

const cropped = (rows) => {
    // 壁だけの行と列を落とす（外側の壁は1周残す）
    const used = rows.map(row => /[^#]/.test(row));
    const top = used.indexOf(true) - 1;
    const bottom = used.lastIndexOf(true) + 1;
    const body = rows.slice(Math.max(0, top), bottom + 1);
    const cols = body[0].length;
    const useCol = Array.from({ length: cols }, (_, c) => body.some(row => row[c] !== '#'));
    const left = Math.max(0, useCol.indexOf(true) - 1);
    const right = Math.min(cols - 1, useCol.lastIndexOf(true) + 1);
    return body.map(row => row.slice(left, right + 1));
};

// 壁の多さの範囲（多いほど通路が細くなり、押す回数が増えて、探す局面は減る）
const WALLS = { easy: [0.06, 0.2], normal: [0.12, 0.26], hard: [0.1, 0.22] };
const ATTEMPTS = { easy: 1500, normal: 300, hard: 1500 };
const out = process.argv[2];
const result = {};
const seenRows = new Set();
for (const [difficulty, steps] of Object.entries(TIERS)) {
    if (process.env.ONLY && !process.env.ONLY.split(',').includes(difficulty)) continue;
    const stages = [];
    for (let k = 0; k < steps.length; k++) {
        const [boxes, width, height, minPush, maxPush] = steps[k];
        let found = null;
        const stat = {};
        // 候補を何通りも作り、いちばん手ごわいもの（押す回数と、解くときに調べる局面の数が多いもの）を選ぶ
        for (let attempt = 0; attempt < ATTEMPTS[difficulty]; attempt++) {
            const random = createRandom(hashSeed(`${difficulty}:${k}:${attempt}`));
            const rows = scatter(random, { width, height, boxes, wallRate: WALLS[difficulty][0] + random() * (WALLS[difficulty][1] - WALLS[difficulty][0]), pulls: minPush + Math.floor(random() * (maxPush * 2 - minPush + 10)) });
            if (!rows) continue;
            const puzzle = { stage: k + 1, total: steps.length, rows: cropped(rows) };
            if (!validPuzzle(puzzle)) continue;
            const key = puzzle.rows.join('/');
            if (seenRows.has(key)) continue;
            const info = boardInfo(puzzle);
            const solved = solveFrom(puzzle, info.boxes, info.player, { nodeLimit: 15000 });
            stat[solved.status] = (stat[solved.status] ?? 0) + 1;
            if (solved.status !== 'solved' || solved.pushes < Math.max(3, minPush * 0.25) || solved.pushes > maxPush) continue;
            const score = solved.pushes * 2 + solved.nodes / 400;
            if (!found || score > found.score) found = { puzzle, pushes: solved.pushes, moves: solved.moves.length, nodes: solved.nodes, score, key };
        }
        if (found) seenRows.add(found.key);
        if (!found) { console.error(`作れなかった（飛ばす）: ${difficulty} ${k + 1}`, JSON.stringify(stat)); continue; }
        console.error(`${difficulty} ${k + 1}: 荷物 ${boxes}・押す ${found.pushes}・手数 ${found.moves}・局面 ${found.nodes}・${found.puzzle.rows[0].length}x${found.puzzle.rows.length}`);
        stages.push({ rows: found.puzzle.rows, score: found.score });
    }
    // 手ごわさの順に並べる
    result[difficulty] = stages.sort((a, b) => a.score - b.score).map(stage => stage.rows);
}

if (out) {
    const body = Object.entries(result).map(([d, list]) => `    ${d}: [\n${list.map(rows => `        [${rows.map(r => JSON.stringify(r)).join(', ')}]`).join(',\n')}\n    ]`).join(',\n');
    writeFileSync(out, `/**\n * ステージ（難しさごとに12面。易しい順）。scripts/make-stages.mjs で逆算して作り、solveFrom で解けることを確かめたもの\n * 記号は logic.js の先頭：# 壁 / 空白 床 / . 置き場 / $ 荷物 / * 置き場の上の荷物 / @ 自分 / + 置き場の上の自分\n */\n\nexport default {\n${body}\n};\n`);
}
