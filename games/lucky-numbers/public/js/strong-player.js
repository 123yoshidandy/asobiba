/**
 * 「つよい」CPU の判断
 * 1. 手ごとに、庭の良さ（空きマスに置ける札がどれだけ残っているか）で点を付ける。引く手は、次に出る札の平均の点
 * 2. 点の高い手（最大4つ）を、見えない山札を混ぜ直して最後まで試しに打ち、勝つ割合も合わせて選ぶ
 * 山札に残る数字は、全部の札から庭・場・持っている札を除いて数える（並びは見ない）
 * 試し打ちの回数は決まっていて（時間で打ち切らない）、乱数はシードと手数から作るので、同じ局面では同じ手になる
 */

import { SIZE, MAX_NUMBER } from './game.js';
import { createRandom } from './random.js';

const N = MAX_NUMBER;
const CELLS = SIZE * SIZE;
const COMPLETE = 1e6;

// 調整値（CPU 同士の対戦で決めた）
const SPARE = 0.08;       // 置ける札の割合に足す下駄（小さいほど、置きにくいマスを強く嫌う）
const POWER = 0.36;       // 置きにくさの重みの強さ
const LATE = -0.2;        // 空きが少ないほど、置きにくいマスを重くする
const EMPTY_COST = 1.6;   // 空きマス1つの重さ
const DEAD_COST = 46;     // もう何も置けないマス
const SHAPE = 0.092;      // 置いた札は、場所に合う数字（左上が小さく右下が大きい）に近いほど良い
const OPPONENT = 0.115;   // 次の人が使いやすい札を場に残す不利
const TAKE_MARGIN = 0.21; // 場から取るのは、引くよりこれだけ良いとき
const NEAR = 4;           // 一番良い手との点の差がこれ未満の手を、試し打ちで比べる
const CANDIDATES = 4;
const POINT = 0.03;       // 試し打ちの勝つ割合に、点の差を足すときの重み
const PLAYOUTS = [0, 0, 320, 240, 200]; // 1回の判断で使う試し打ちの数（人数ごと。候補で分ける）

// 庭は長さ16の配列（0 は空き）で扱う。costs[空きの数][置ける札の枚数] は、判断ごとに作る
const lo = new Int32Array(CELLS);
const hi = new Int32Array(CELLS);
const below = new Int32Array(N + 1); // below[n]：まだ庭にない n 以下の札の枚数
let costs = [];

function prepare(counts) {
    for (let n = 1; n <= N; n++) below[n] = below[n - 1] + counts[n];
    const total = below[N] || 1;
    costs = Array.from({ length: CELLS + 1 }, (_, empty) => {
        const power = POWER + LATE * (empty - 6) / 10;
        return Float64Array.from({ length: below[N] + 1 }, (__, fit) => (Math.pow(fit / total + SPARE, -power) - 1) / power + EMPTY_COST);
    });
}

// 庭の良さ（高いほど良い）
function evaluate(garden) {
    let empty = 0;
    for (let i = 0; i < CELLS; i++) {
        if (garden[i]) {
            lo[i] = garden[i];
            continue;
        }
        empty++;
        let min = 0;
        if (i % SIZE) min = lo[i - 1];
        if (i >= SIZE && lo[i - SIZE] > min) min = lo[i - SIZE];
        lo[i] = min + 1;
    }
    if (!empty) return COMPLETE;
    const cost = costs[empty];
    let score = 0;
    for (let i = CELLS - 1; i >= 0; i--) {
        if (garden[i]) {
            hi[i] = garden[i];
            const target = 1 + (Math.floor(i / SIZE) + i % SIZE) * (N - 1) / (2 * (SIZE - 1));
            score -= SHAPE * Math.abs(garden[i] - target);
            continue;
        }
        let max = N + 1;
        if (i % SIZE < SIZE - 1) max = hi[i + 1];
        if (i < CELLS - SIZE && hi[i + SIZE] < max) max = hi[i + SIZE];
        hi[i] = max - 1;
        if (lo[i] > hi[i] || lo[i] > N || hi[i] < 1) score -= DEAD_COST;
        else score -= cost[below[hi[i]] - below[lo[i] - 1]];
    }
    return score;
}

function fits(garden, cell, number) {
    const row = Math.floor(cell / SIZE);
    const col = cell % SIZE;
    for (let j = 0; j < SIZE; j++) {
        const inRow = garden[row * SIZE + j];
        if (j !== col && inRow && (j < col ? inRow >= number : inRow <= number)) return false;
        const inCol = garden[j * SIZE + col];
        if (j !== row && inCol && (j < row ? inCol >= number : inCol <= number)) return false;
    }
    return true;
}

// number を置く一番良いマス（cell が -1 なら置けない）。penalty は、入れ替えて場に出る札の不利
function bestCell(garden, number, penalty) {
    let value = -Infinity;
    let cell = -1;
    for (let i = 0; i < CELLS; i++) {
        const old = garden[i];
        if (old === number || !fits(garden, i, number)) continue;
        garden[i] = number;
        let v = evaluate(garden);
        garden[i] = old;
        if (penalty && v < COMPLETE) v -= penalty(old);
        if (v > value) {
            value = v;
            cell = i;
        }
    }
    return { value, cell };
}

const flatten = (garden) => garden.flat().map(number => number ?? 0);

// 山札から1枚引く（pool を変える）。1・20 を置いている人は飛ばす（game.js の drawIndex と同じ）
function drawFrom(pool, garden) {
    for (let i = pool.length - 1; i >= 0; i--) {
        const number = pool[i];
        if ((number === 1 || number === N) && garden.includes(number)) continue;
        pool.splice(i, 1);
        return number;
    }
    return pool.pop();
}

// 点を付けた手の一覧（点の高い順）
function scoreCommands(game, garden, unseen) {
    const table = game.table;
    // 次の人が、それぞれの札を置くとどれだけ良くなるか
    const next = flatten(game.players[(game.currentPlayerIndex + 1) % game.players.length].garden);
    const before = evaluate(next);
    const useful = Array.from({ length: N + 1 }, (_, n) => {
        if (!n) return 0;
        const { value, cell } = bestCell(next, n);
        return cell < 0 ? 0 : Math.min(30, Math.max(0, value - before));
    });
    // rest の札と extra が場に残るときの不利
    const leaving = (rest) => {
        const most = rest.reduce((max, n) => Math.max(max, useful[n]), 0);
        return (extra) => OPPONENT * Math.max(most, useful[extra]);
    };
    const penalty = leaving(table);
    const stay = evaluate(garden);
    const commands = [];
    const holding = game.holding;

    if (holding) {
        for (let i = 0; i < CELLS; i++) {
            const old = garden[i];
            // 同じ数字との入れ替えは意味がないが、場から取ったタイルは必ず置くので、そのときは候補に入れる
            if ((old === holding.number && holding.from === 'pool') || !fits(garden, i, holding.number)) continue;
            garden[i] = holding.number;
            let value = evaluate(garden);
            garden[i] = old;
            if (value < COMPLETE) value -= penalty(old);
            commands.push({ value, command: { type: 'place', row: Math.floor(i / SIZE), col: i % SIZE } });
        }
        if (holding.from === 'pool') commands.push({ value: stay - penalty(holding.number), command: { type: 'discard' } });
    } else {
        table.forEach((number, index) => {
            if (table.indexOf(number) !== index) return;
            const { value, cell } = bestCell(garden, number, leaving(table.filter((_, i) => i !== index)));
            if (cell >= 0) commands.push({ value: value - TAKE_MARGIN, command: { type: 'take', index } });
        });
        if (game.pool.length > 0) {
            let sum = 0;
            let count = 0;
            for (let n = 1; n <= N; n++) {
                if (!unseen[n] || ((n === 1 || n === N) && garden.includes(n))) continue;
                sum += unseen[n] * Math.max(bestCell(garden, n, penalty).value, stay - penalty(n));
                count += unseen[n];
            }
            commands.push({ value: count ? sum / count : stay, command: { type: 'draw' } });
        }
    }
    return commands.sort((a, b) => b.value - a.value);
}

// command を打ったあと、全員が点だけで打って最後まで進める。自分が勝てば 1（同着は等分）
function playout(game, first, pool) {
    const gardens = game.players.map(player => flatten(player.garden));
    const table = game.table.slice();
    const me = game.currentPlayerIndex;
    let seat = me;
    let number = game.holding?.number ?? 0;
    let fromTable = game.holding?.from === 'table';
    let command = first;

    for (let turn = 0; turn < 400; turn++) {
        const garden = gardens[seat];
        if (command?.type === 'take') {
            number = table.splice(command.index, 1)[0];
            fromTable = true;
            command = null;
        } else if (command?.type === 'draw') {
            number = drawFrom(pool, garden);
            fromTable = false;
            command = null;
        } else if (!command) {
            let value = evaluate(garden) + TAKE_MARGIN;
            let index = -1;
            for (let t = 0; t < table.length; t++) {
                const best = bestCell(garden, table[t]);
                if (best.cell >= 0 && best.value > value) {
                    value = best.value;
                    index = t;
                }
            }
            fromTable = index >= 0;
            if (fromTable) number = table.splice(index, 1)[0];
            else if (pool.length) number = drawFrom(pool, garden);
            else break;
        }

        let cell = -1;
        if (command?.type === 'place') cell = command.row * SIZE + command.col;
        else if (!command) {
            const best = bestCell(garden, number);
            if (best.cell >= 0 && (fromTable || best.value > evaluate(garden))) cell = best.cell;
        }
        command = null;

        if (cell < 0) table.push(number);
        else {
            if (garden[cell]) table.push(garden[cell]);
            garden[cell] = number;
        }
        if (!garden.includes(0)) return seat === me ? 1 : 0;
        if (!pool.length) break;
        seat = (seat + 1) % gardens.length;
    }

    const counts = gardens.map(g => g.filter(Boolean).length);
    const most = Math.max(...counts);
    return counts[me] === most ? 1 / counts.filter(count => count === most).length : 0;
}

// 今の手番の「つよい」CPU が次に送る操作
export function chooseStrongCommand(game) {
    const garden = flatten(game.getCurrentPlayer().garden);
    const unseen = Array(N + 1).fill(game.players.length);
    unseen[0] = 0;
    game.players.forEach(player => player.garden.flat().forEach(n => { if (n !== null) unseen[n]--; }));
    if (game.holding) unseen[game.holding.number]--;
    // 庭の良さは、場の札も含めて「これから置ける札」として数える
    prepare(unseen);
    game.table.forEach(n => unseen[n]--);

    const scored = scoreCommands(game, garden, unseen);
    if (!scored.length) return { type: 'draw' };
    const top = scored.filter(c => c.value > scored[0].value - NEAR).slice(0, CANDIDATES);
    // ほかに近い点の手がなければ、そのまま選ぶ（庭が埋まる手は、ここで決まる）
    if (top.length < 2) return top[0].command;

    const rest = unseen.flatMap((count, n) => Array(count).fill(n));
    const random = createRandom((game.seed ^ Math.imul(game.commands.length + 1, 0x9E3779B1)) >>> 0);
    const samples = Math.floor(PLAYOUTS[game.players.length] / top.length);
    const wins = top.map(() => 0);
    for (let s = 0; s < samples; s++) {
        const pool = rest.slice();
        for (let i = pool.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        // どの手も、同じ並びの山札で比べる
        top.forEach((candidate, k) => { wins[k] += playout(game, candidate.command, pool.slice()); });
    }

    let choice = 0;
    let most = -Infinity;
    top.forEach((candidate, k) => {
        const total = wins[k] / samples + POINT * (candidate.value - top[0].value);
        if (total > most) {
            most = total;
            choice = k;
        }
    });
    return top[choice].command;
}
