/**
 * 詰将棋の問題を作る。seed 付きの乱数で盤面を作り、解く処理（public/js/tsume.js）で確かめて選ぶ
 * 使い方: node scripts/tsume-make.mjs <手数 1|3|5> <seed> [秒数（既定 50）]
 *   public/js/tsume-data.js の問題に足して書き直す。1回の実行は1分以内。足りなければ seed を変えてもう一度
 *
 * 選ぶ条件：ちょうどその手数で詰み、最初の手が1つだけ。詰みまでがいちばん長い変化では、途中の攻め方の手も1つだけで、
 * 詰んだときに攻め方の持ち駒が余らない。取り除いても成り立つ駒は外す。同じ形（左右の裏返し・平行移動を含む）は重ねない。
 * 最初に動かす（打つ）駒の種類が偏らないように上限を置く
 */

import { writeFileSync } from 'node:fs';
import {
    Position, SENTE, GOTE, FU, KY, KE, GI, KI, KA, HI, OU, TO, NG, UM, RY, PROMOTE, SIZE,
    pieceOf, sideOf, typeOf, rowOf, colOf, deadEnd, isDrop, dropType, moveFrom
} from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { canMate, winningMoves, defences, fillDefenderHand } from '../public/js/tsume.js';

const FILE = new URL('../public/js/tsume-data.js', import.meta.url);
const COUNT = 20;
const KEY_LIMIT = 7;          // 1つの手数の中で、同じ種類の駒が最初の手になる問題の数の上限

const length = Number(process.argv[2]);
const seed = Number(process.argv[3]);
const seconds = Number(process.argv[4] ?? 50);
if (![1, 3, 5].includes(length) || !Number.isInteger(seed)) {
    console.error('使い方: node scripts/tsume-make.mjs <1|3|5> <seed> [秒数]');
    process.exit(1);
}
const moves = (length + 1) / 2;   // 攻め方の手の数

const data = (await import(FILE)).PROBLEMS;
const list = data[length] ??= [];
const random = createRandom(seed * 10 + length);
const int = (n) => Math.floor(random() * n);
const take = (items) => items.splice(int(items.length), 1)[0];

function randomSfen() {
    const pos = new Position();
    const kr = random() < 0.65 ? 0 : int(3);
    const kc = 5 + int(4);   // 列 5〜8（4筋〜1筋）
    const king = kr * SIZE + kc;
    pos.board[king] = pieceOf(GOTE, OU);
    const stock = [0, 9, 4, 4, 4, 4, 2, 2];
    const base = (t) => (t > PROMOTE ? t - PROMOTE : t);
    const place = (side, type, range) => {
        if (!stock[base(type)]) return;
        for (let i = 0; i < 20; i++) {
            const r = kr + int(range * 2 + 1) - range;
            const c = kc + int(range * 2 + 1) - range;
            const sq = r * SIZE + c;
            if (r < 0 || r >= SIZE || c < 0 || c >= SIZE || pos.board[sq] || deadEnd(side, type, sq)) continue;
            if (type === FU && pos.board.some((p, s) => p === pieceOf(side, FU) && colOf(s) === c)) continue;
            pos.board[sq] = pieceOf(side, type);
            stock[base(type)]--;
            return;
        }
    };
    const defenders = [FU, FU, FU, KY, KE, GI, GI, KI, KI, KA, HI];
    const attackers = [FU, KE, KY, GI, GI, KI, KI, KA, HI, TO, NG, UM, RY];
    const hands = [FU, KY, KE, GI, GI, KI, KI, KA, HI];
    const blacks = int(5);
    for (let i = 0; i < blacks; i++) place(GOTE, take(defenders), random() < 0.85 ? 1 : 2);
    const onBoard = (length === 1 ? 1 : length === 3 ? 1 : 2) + int(2);
    for (let i = 0; i < onBoard; i++) {
        const type = take(attackers);
        place(SENTE, type, [KA, HI, UM, RY, KY].includes(type) && random() < 0.4 ? 5 : 2);
    }
    const inHand = length === 1 ? int(2) : length === 3 ? int(3) : 1 + int(2);
    for (let i = 0; i < inHand; i++) {
        const type = take(hands);
        if (stock[type]) {
            pos.hands[SENTE][type]++;
            stock[type]--;
        }
    }
    if (!fillDefenderHand(pos)) return null;
    return pos.toSfen();
}

// 詰みまでがいちばん長い変化で、攻め方の手が1つだけで、持ち駒が余らないか
// n は key を含む攻め方の残りの手の数
function clean(pos, n, key) {
    pos.make(key);
    let ok = true;
    if (n === 1) {
        ok = pos.hands[SENTE].every(count => !count);
    } else {
        for (const reply of defences(pos)) {
            pos.make(reply);
            // いちばん長い変化（残りの手を全部使わないと詰まない応手）だけを見る
            if (n === 2 || !canMate(pos, n - 2)) {
                const best = winningMoves(pos, n - 1);
                ok = best.length === 1 && clean(pos, n - 1, best[0]);
            }
            pos.unmake(reply);
            if (!ok) break;
        }
    }
    pos.unmake(key);
    return ok;
}

// 条件を満たせば { key, piece } を返す
function check(sfen) {
    const pos = Position.fromSfen(sfen);
    if (pos.inCheck(GOTE)) return null;
    if (moves > 1 && canMate(pos, moves - 1)) return null;
    const winners = winningMoves(pos, moves);
    const key = winners.length === 1 ? winners[0] : null;
    if (key === null || !clean(pos, moves, key)) return null;
    return { key, piece: keyPiece(pos, key) };
}
const keyPiece = (pos, m) => (isDrop(m) ? dropType(m) : typeOf(pos.board[moveFrom(m)]));

// 取り除いても、同じ最初の手の問題になる駒を外す（外した駒は玉方の持ち駒になる）
function trim(sfen, key) {
    let current = sfen;
    for (let changed = true; changed;) {
        changed = false;
        const pos = Position.fromSfen(current);
        const removals = [];
        pos.board.forEach((p, sq) => { if (p && typeOf(p) !== OU) removals.push(x => { x.board[sq] = 0; }); });
        for (let t = 1; t < OU; t++) if (pos.hands[SENTE][t]) removals.push(x => { x.hands[SENTE][t]--; });
        for (const remove of removals) {
            const next = Position.fromSfen(current);
            remove(next);
            fillDefenderHand(next);
            const text = next.toSfen();
            if (check(text)?.key !== key) continue;
            current = text;
            changed = true;
            break;
        }
    }
    return current;
}

// 玉から見た駒の位置と、攻め方の持ち駒。左右の裏返しと平行移動で同じになる形は、同じ印
function signature(sfen) {
    const pos = Position.fromSfen(sfen);
    const king = pos.kings[GOTE];
    const form = (sign) => pos.board.map((p, sq) => (p ? `${sideOf(p)}${typeOf(p)}:${(colOf(sq) - colOf(king)) * sign},${rowOf(sq) - rowOf(king)}` : '')).filter(Boolean).sort().join(' ');
    return `${[form(1), form(-1)].sort()[0]} ${pos.hands[SENTE].join('')}`;
}

function write() {
    const size = (p) => {
        const pos = Position.fromSfen(p.p);
        return pos.board.filter(Boolean).length + pos.hands[SENTE].reduce((a, b) => a + b, 0);
    };
    const text = [1, 3, 5].filter(n => data[n]?.length).map(n => {
        const rows = [...data[n]].sort((a, b) => size(a) - size(b)).map(p => `        { p: '${p.p}', k: ${p.k} }`);
        return `    ${n}: [\n${rows.join(',\n')}\n    ]`;
    });
    writeFileSync(FILE, `// scripts/tsume-make.mjs が作る詰将棋の問題（手で直さない）。p：局面（SFEN。先手が攻め方）、k：最初の手（rules.js の手の整数）\nexport const PROBLEMS = {\n${text.join(',\n')}\n};\n`);
}

const seen = new Set(list.map(p => signature(p.p)));
const pieceCount = new Map();
for (const p of list) {
    const type = keyPiece(Position.fromSfen(p.p), p.k);
    pieceCount.set(type, (pieceCount.get(type) ?? 0) + 1);
}

const deadline = Date.now() + seconds * 1000;
let tried = 0;
while (list.length < COUNT && Date.now() < deadline) {
    const sfen = randomSfen();
    if (!sfen) continue;
    tried++;
    const found = check(sfen);
    if (!found || (pieceCount.get(found.piece) ?? 0) >= KEY_LIMIT) continue;
    const trimmed = trim(sfen, found.key);
    const sig = signature(trimmed);
    if (seen.has(sig)) continue;
    seen.add(sig);
    pieceCount.set(found.piece, (pieceCount.get(found.piece) ?? 0) + 1);
    list.push({ p: trimmed, k: found.key });
    write();
}
console.log(`${length}手詰: ${list.length}問（試した局面 ${tried}）`, Object.fromEntries(pieceCount));
