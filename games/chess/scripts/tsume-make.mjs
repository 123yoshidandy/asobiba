/**
 * 詰めチェスの問題を作る。seed 付きの乱数で盤面を作り、解く処理（public/js/tsume.js）で確かめて選ぶ
 * 使い方: node scripts/tsume-make.mjs <手数 1|2|3> <seed> [秒数（既定 50）]
 *   public/js/tsume-data.js の問題に足して書き直す。1回の実行は1分以内。足りなければ seed を変えてもう一度
 *
 * 選ぶ条件：ちょうどその手数で詰み（それより短い詰みがない）、最初の手が1つだけ。取ると詰みが崩れる駒だけを残す。
 * 同じ形（左右の裏返し・平行移動を含む）は重ねない。最初に動かす駒の種類が偏らないように上限を置く
 */

import { writeFileSync } from 'node:fs';
import { Position, WHITE, BLACK, moveFrom, moveTo, moveToUci, sqOf, typeOf } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { canMate, wins } from '../public/js/tsume.js';

const FILE = new URL('../public/js/tsume-data.js', import.meta.url);
const COUNT = 20;
const KEY_LIMIT = 7;          // 1つの手数の中で、同じ種類の駒が最初の手になる問題の数の上限

const length = Number(process.argv[2]);
const seed = Number(process.argv[3]);
const seconds = Number(process.argv[4] ?? 50);
if (![1, 2, 3].includes(length) || !Number.isInteger(seed)) {
    console.error('使い方: node scripts/tsume-make.mjs <1|2|3> <seed> [秒数]');
    process.exit(1);
}

const data = (await import(FILE)).PROBLEMS;
const list = data[length] ??= [];
const random = createRandom(seed * 10 + length);
const pick = (items) => items[Math.floor(random() * items.length)];
const int = (n) => Math.floor(random() * n);

// 盤の部分（8×8 の配列。0 段目が8段目）と FEN
const toFen = (grid) => `${grid.map(row => row.map(c => c || '1').join('').replace(/1+/g, run => run.length)).join('/')} w - - 0 1`;
const toGrid = (fen) => fen.split(' ')[0].split('/').map(row => [...row.replace(/\d/g, n => '1'.repeat(Number(n)))].map(c => (c === '1' ? '' : c)));

// 黒のキングから見た駒の位置の並び。左右の裏返しと平行移動で同じになる形は、同じ印
function signature(fen) {
    const pieces = [];
    toGrid(fen).forEach((row, r) => row.forEach((c, f) => { if (c) pieces.push([c, f, r]); }));
    const [, kf, kr] = pieces.find(p => p[0] === 'k');
    const form = (sign) => pieces.map(([c, f, r]) => `${c}${(f - kf) * sign},${r - kr}`).sort().join(' ');
    return [form(1), form(-1)].sort()[0];
}

function randomFen() {
    const grid = Array.from({ length: 8 }, () => new Array(8).fill(''));
    // 黒のキングは、端の近くに置くと詰みが多い
    const kf = int(8);
    const kr = random() < 0.7 ? 0 : int(3);
    grid[kr][kf] = 'k';
    const place = (code, range) => {
        for (let i = 0; i < 20; i++) {
            const f = kf + int(range * 2 + 1) - range;
            const r = kr + int(range * 2 + 1) - range;
            if (f < 0 || f > 7 || r < 0 || r > 7 || grid[r][f]) continue;
            if (code.toLowerCase() === 'p' && (r === 0 || r === 7)) continue;
            grid[r][f] = code;
            return true;
        }
        return false;
    };
    const white = ['Q', 'R', 'R', 'B', 'B', 'N', 'N', 'P', 'P'];
    const black = ['p', 'p', 'p', 'p', 'n', 'b', 'r'];
    const whites = (length === 1 ? 1 : 2) + int(3);
    for (let i = 0; i < whites; i++) place(white.splice(int(white.length), 1)[0], random() < 0.8 ? 3 : 6);
    const blacks = int(length === 3 ? 4 : 5);
    for (let i = 0; i < blacks; i++) place(black.splice(int(black.length), 1)[0], 2);
    place('K', 5);
    return grid.some(row => row.includes('K')) ? toFen(grid) : null;
}

// 条件を満たせば { key（UCI）, move } を返す
function check(fen) {
    const pos = new Position(fen);
    if (pos.attacked(pos.kings[BLACK], WHITE) || pos.inCheck()) return null;
    // 同じ側のビショップ2つは、色の違う升に
    for (const bishop of ['B', 'b']) {
        const colors = toGrid(fen).flatMap((row, r) => row.map((c, f) => (c === bishop ? (r + f) % 2 : null))).filter(c => c !== null);
        if (colors.length === 2 && colors[0] === colors[1]) return null;
    }
    if (length > 1 && canMate(pos, length - 1)) return null;
    let key = null;
    for (const m of pos.legalMoves()) {
        if (!wins(pos, m, length)) continue;
        if (key !== null) return null;
        key = m;
    }
    if (key === null) return null;
    // 2手・3手詰めは、歩より大きい駒を取る手から始まる問題を選ばない（取るだけで決まってしまうため）
    const victim = pos.board[moveTo(key)];
    if (length > 1 && victim && typeOf(victim) > 1) return null;
    return { key: moveToUci(key), piece: typeOf(pos.board[moveFrom(key)]), pos };
}
// 取り除いても、同じ最初の手の問題になる駒を外す
function trim(fen, key) {
    let grid = toGrid(fen);
    for (let changed = true; changed;) {
        changed = false;
        for (let r = 0; r < 8; r++) {
            for (let f = 0; f < 8; f++) {
                if (!grid[r][f] || grid[r][f].toLowerCase() === 'k') continue;
                const next = grid.map(row => [...row]);
                next[r][f] = '';
                if (check(toFen(next))?.key !== key) continue;
                grid = next;
                changed = true;
            }
        }
    }
    return toFen(grid);
}

function write() {
    const size = (p) => toGrid(p.p).flat().filter(Boolean).length;
    const text = [1, 2, 3].filter(n => data[n]?.length).map(n => {
        const rows = [...data[n]].sort((a, b) => size(a) - size(b)).map(p => `        { p: '${p.p}', k: '${p.k}' }`);
        return `    ${n}: [\n${rows.join(',\n')}\n    ]`;
    });
    writeFileSync(FILE, `// scripts/tsume-make.mjs が作る詰めチェスの問題（手で直さない）。p：局面（FEN。白番）、k：最初の手（UCI）\nexport const PROBLEMS = {\n${text.join(',\n')}\n};\n`);
}

const seen = new Set(list.map(p => signature(p.p)));
const pieceCount = new Map();
for (const p of list) {
    const pos = new Position(p.p);
    const type = typeOf(pos.board[sqOf(p.k.slice(0, 2))]);
    pieceCount.set(type, (pieceCount.get(type) ?? 0) + 1);
}

const deadline = Date.now() + seconds * 1000;
let tried = 0;
while (list.length < COUNT && Date.now() < deadline) {
    const fen = randomFen();
    if (!fen) continue;
    tried++;
    const found = check(fen);
    if (!found || (pieceCount.get(found.piece) ?? 0) >= KEY_LIMIT) continue;
    const trimmed = trim(fen, found.key);
    const sig = signature(trimmed);
    if (seen.has(sig)) continue;
    seen.add(sig);
    pieceCount.set(found.piece, (pieceCount.get(found.piece) ?? 0) + 1);
    list.push({ p: trimmed, k: found.key });
    write();
}
console.log(`${length}手詰め: ${list.length}問（試した局面 ${tried}）`, Object.fromEntries(pieceCount));
