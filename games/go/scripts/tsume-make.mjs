/**
 * 詰碁の問題を作る。seed 付きの乱数で隅・辺の形を作り、解く処理（public/js/tsume.js）で確かめて選ぶ
 * 使い方: node scripts/tsume-make.mjs <seed> [秒数（既定 50）]
 *   public/js/tsume-data.js の問題に足して書き直す。1回の実行は1分以内。足りなければ seed を変えてもう一度
 *
 * 選ぶ条件：中の空点は9つまで。正しい初手が1つだけ（パスでは成り立たない）で、コウがどちらに有利でも同じ。
 * 外側の壁は1つにつながり、外の呼吸点を8つ以上持つ。取り除いても成り立つ中の石は外す。左右・上下・回転・平行移動で同じ形は重ねない
 * 難しさは、正しい手順で黒が打つ手の数（1手：やさしい、2手：ふつう、3手以上：むずかしい）
 */

import { writeFileSync } from 'node:fs';
import { Problem, SIZE, BLACK, WHITE } from '../public/js/tsume.js';
import { createRandom } from '../public/js/random.js';

const FILE = new URL('../public/js/tsume-data.js', import.meta.url);
const COUNT = 20;
const SHAPE_LIMIT = 2;        // 同じ空点の形の問題の数の上限（難しさごと）

const seed = Number(process.argv[2]);
const seconds = Number(process.argv[3] ?? 50);
if (!Number.isInteger(seed)) {
    console.error('使い方: node scripts/tsume-make.mjs <seed> [秒数]');
    process.exit(1);
}

const data = (await import(FILE)).PROBLEMS;
for (const level of ['easy', 'normal', 'hard']) data[level] ??= [];
const random = createRandom(seed);
const int = (n) => Math.floor(random() * n);
const pick = (items) => items[int(items.length)];

const xy = (sq) => [sq % SIZE, Math.floor(sq / SIZE)];
const near = (sq, diagonal) => {
    const [x, y] = xy(sq);
    const list = [];
    for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
            if ((!dx && !dy) || (!diagonal && dx && dy)) continue;
            if (x + dx >= 0 && x + dx < SIZE && y + dy >= 0 && y + dy < SIZE) list.push((y + dy) * SIZE + x + dx);
        }
    }
    return list;
};

// 左上の隅か上の辺に、眼の形の場所を作り、守る側の石で囲み、その外を攻め方の壁で囲む
function randomShape() {
    const kill = random() < 0.5;
    const corner = random() < 0.7;
    const x0 = corner ? 0 : 2 + int(2);
    const space = new Set([x0 + int(2)]);
    const size = 4 + int(5);
    for (let tries = 0; space.size < size && tries < 100; tries++) {
        const n = pick(near(pick([...space]), false));
        const [x, y] = xy(n);
        if (y < 3 && x >= x0 && x < x0 + 5) space.add(n);
    }
    const ring = new Set([...space].flatMap(sq => near(sq, true)).filter(sq => !space.has(sq)));
    // 輪の石を何か所か抜く（欠け眼や断点になる）
    const gaps = int(4);
    for (let i = 0; i < gaps && ring.size; i++) {
        const sq = pick([...ring]);
        ring.delete(sq);
        space.add(sq);
    }
    const all = new Set([...space, ...ring]);
    const wall = new Set([...all].flatMap(sq => near(sq, true)).filter(sq => !all.has(sq)));
    const cells = new Array(SIZE * SIZE).fill('.');
    const defender = kill ? 'W' : 'B';
    const attacker = kill ? 'B' : 'W';
    ring.forEach(sq => { cells[sq] = defender; });
    wall.forEach(sq => { cells[sq] = attacker.toLowerCase(); });
    // 中にいくつか石を置く
    const stones = int(4);
    for (let i = 0; i < stones; i++) cells[pick([...space])] = random() < 0.65 ? attacker : defender;
    return cells.join('');
}

// 中の点が壁で閉じていて、壁が生きていて、石の呼吸点がそろっている形か
function sound(text) {
    const problem = new Problem(text);
    const wall = [...text].map((ch, sq) => (ch === 'b' || ch === 'w' ? sq : -1)).filter(sq => sq >= 0);
    if (!wall.length || !problem.target.length) return null;
    const connected = [wall[0]];
    for (let i = 0; i < connected.length; i++) {
        for (const n of near(connected[i], false)) if (wall.includes(n) && !connected.includes(n)) connected.push(n);
    }
    if (connected.length !== wall.length) return null;
    const inside = new Set(problem.points);
    const outside = new Set(wall.flatMap(sq => near(sq, false)).filter(n => text[n] === '.' && !inside.has(n)));
    if (outside.size < 8) return null;
    // 中の点は、壁か中の点にしか接しない
    if (problem.points.some(sq => near(sq, false).some(n => !inside.has(n) && !wall.includes(n)))) return null;
    const empty = problem.start.filter(v => v === 0).length;
    if (empty < 3 || empty > 9 || problem.points.length > 22) return null;
    for (let i = 0; i < problem.start.length; i++) if (problem.start[i] && !problem.group(problem.start, i).free) return null;
    return problem;
}

// 条件を満たせば、正しい初手（盤の番号）と、正しい手順で黒が打つ手の数を返す
function check(text) {
    const problem = sound(text);
    if (!problem) return null;
    const start = problem.initial();
    // パスで成り立つ（もう決まっている）形は使わない
    const passWins = problem.wins(start.board, WHITE, -1, false, WHITE);
    if (problem.kill ? passWins : !passWins) return null;
    const moves = problem.moves(start.board, BLACK, -1, -1);
    // コウが黒に不利でも有利でも、正しい手が同じ1つ
    const strict = moves.filter(m => problem.holds(m, WHITE));
    if (strict.length !== 1) return null;
    const loose = moves.filter(m => problem.holds(m, BLACK));
    if (loose.length !== 1 || loose[0].i !== strict[0].i) return null;
    let after = strict[0];
    let length = 1;
    while (!problem.settled(after)) {
        const r = problem.reply(after);
        const next = r && problem.solution(r);
        if (!next || length >= 7) return null;
        after = next;
        length++;
    }
    // 深く読んでも答えが変わらない
    const deep = moves.filter(m => (problem.kill ? m.taken || problem.wins(m.board, WHITE, m.ko, false, WHITE, 25) : !problem.wins(m.board, WHITE, m.ko, false, WHITE, 25)));
    if (deep.length !== 1) return null;
    return { problem, key: problem.points[strict[0].i], length };
}

function trim(text, key) {
    let current = text;
    for (let sq = 0; sq < current.length; sq++) {
        if (current[sq] !== 'B' && current[sq] !== 'W') continue;
        const next = `${current.slice(0, sq)}.${current.slice(sq + 1)}`;
        if (check(next)?.key === key) current = next;
    }
    return current;
}

const SYMMETRIES = [
    (x, y) => [x, y], (x, y) => [-x, y], (x, y) => [x, -y], (x, y) => [-x, -y],
    (x, y) => [y, x], (x, y) => [-y, x], (x, y) => [y, -x], (x, y) => [-y, -x]
];
// 8つの向きと平行移動で同じになる形は、同じ印
function signature(points, label) {
    const forms = SYMMETRIES.map(turn => {
        const moved = points.map(sq => [...turn(...xy(sq)), label(sq)]);
        const minX = Math.min(...moved.map(p => p[0]));
        const minY = Math.min(...moved.map(p => p[1]));
        return moved.map(([x, y, c]) => `${c}${x - minX},${y - minY}`).sort().join(' ');
    });
    return forms.sort()[0];
}
const whole = (text) => signature([...text].map((ch, sq) => (ch === 'B' || ch === 'W' ? sq : -1)).filter(sq => sq >= 0), sq => text[sq]);
const emptyShape = (text) => signature(new Problem(text).points.filter(sq => text[sq] === '.'), () => '');

// 左上の形を、どこかの隅・辺へ回して置く（問題の向きが偏らないように）
function turned(text) {
    const turn = pick(SYMMETRIES);
    const move = (sq) => {
        const [x, y] = xy(sq).map(v => v - 4);
        const [nx, ny] = turn(x, y);
        return (ny + 4) * SIZE + nx + 4;
    };
    const cells = new Array(SIZE * SIZE);
    [...text].forEach((ch, sq) => { cells[move(sq)] = ch; });
    return cells.join('');
}

function write() {
    const text = ['easy', 'normal', 'hard'].map(level => {
        const rows = data[level].map(p => `        { p: '${p.p}', k: ${p.k} }`);
        return `    ${level}: [\n${rows.join(',\n')}\n    ]`;
    });
    writeFileSync(FILE, `// scripts/tsume-make.mjs が作る詰碁の問題（手で直さない）。p：局面（9路の81字。b・w は壁）、k：最初の手\nexport const PROBLEMS = {\n${text.join(',\n')}\n};\n`);
}

const all = Object.values(data).flat();
const seen = new Set(all.map(p => whole(p.p)));
const shapes = new Map();
const count = (level, text, d = 1) => {
    const id = `${level} ${new Problem(text).kill} ${emptyShape(text)}`;
    shapes.set(id, (shapes.get(id) ?? 0) + d);
    return shapes.get(id);
};
for (const level of Object.keys(data)) for (const p of data[level]) count(level, p.p);

const levelOf = (length) => (length === 1 ? 'easy' : length === 2 ? 'normal' : 'hard');
const deadline = Date.now() + seconds * 1000;
let tried = 0;
while (Object.values(data).some(list => list.length < COUNT) && Date.now() < deadline) {
    const text = randomShape();
    tried++;
    const found = check(text);
    if (!found || data[levelOf(found.length)].length >= COUNT) continue;
    const trimmed = trim(text, found.key);
    // 向きを変えてから調べ直す（同じ値の手の選び方が向きで変わるので、手の数はそのままの向きで数える）
    const placed = turned(trimmed);
    const final = check(placed);
    if (!final) continue;
    const { length, key, problem } = final;
    const level = levelOf(length);
    const list = data[level];
    const sig = whole(trimmed);
    // 取る問題と生きる問題を、半分ずつまで
    if (list.length >= COUNT || seen.has(sig) || count(level, trimmed, 0) >= SHAPE_LIMIT
        || list.filter(p => new Problem(p.p).kill === problem.kill).length >= COUNT * 0.6) continue;
    seen.add(sig);
    count(level, trimmed);
    list.push({ p: placed, k: key });
    write();
}
console.log(Object.fromEntries(Object.entries(data).map(([level, list]) => [level, `${list.length}問（取る ${list.filter(p => new Problem(p.p).kill).length}）`])), `試した形 ${tried}`);
