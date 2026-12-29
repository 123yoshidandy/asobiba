/**
 * CPU の手を決める（DOM に依存しない）
 * これから出る目と、まだ公開されていないほかの人の選択は見ない。迷いはシードと手数と席から作った別の乱数を使う
 *
 * 強さ
 * - やさしい：付けられる手と「付けない」から、でたらめに選ぶ
 * - ふつう：飛ばしが3つまでなら、いちばん飛ばしの少ない手を選ぶ
 * - つよい：公開されている紙から、候補の手ごとに終わりまで何度も試し打ちして、いちばん勝ちやすい手を選ぶ（回数で打ち切る）
 * - ヒント：付けて伸びる点と、飛ばして失う見込み（出やすい和ほど大きい）を比べる
 */

import { LAST, LOCK_NEED, MAX_PENALTY, PENALTY, numberAt, posOf, lastPos, crosses, movesFor, colorSums } from './game.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { kind: 'easy' },
    normal: { kind: 'normal' },
    // search：試し打ちの回数の合計・候補に残す見込みの差・点差を勝ちに足すときの割り算・紙の見込みを足す重み
    strong: { kind: 'strong', search: { rollouts: 1200, margin: 12, scale: 30, weight: 0.01 } },
    hint: { kind: 'strong' }
};

export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

export const normalizeLevel = createNormalizeLevel();

export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

const cpuRandom = (game, seat) => createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 2654435761) ^ Math.imul(seat + 1, 40503)) >>> 0);

const skipOf = (rows, move) => posOf(move.row, move.num) - lastPos(rows[move.row]) - 1;

// 2個の和の出やすさ（6の目2つ）
const chance = (num) => (6 - Math.abs(7 - num)) / 36;

const WEIGHTS = { gap: 0.2, prob: 10, right: 0.57, lock: 0.8, pen: 1.5, flat: 0.47 };

// 付ける価値（点に換算）。飛ばした位置ごとに、のちに付けられたはずの見込みを引く
export function moveValue(rows, move, w = WEIGHTS) {
    const marks = rows[move.row];
    const pos = posOf(move.row, move.num);
    const n = crosses(marks);
    let value = (n + 1) * w.flat;
    if (pos === LAST) value += n + 2;
    const from = lastPos(marks) + 1;
    for (let p = from; p < pos; p++) {
        const num = move.row < 2 ? p + 2 : 12 - p;
        value -= w.gap + chance(num) * w.prob;
    }
    // 序盤に右へ進みすぎると、あとが続かない
    value -= Math.max(0, pos - (n + 1) * 1.6 - 2) * w.right;
    // 5つそろうと右端を狙える
    if (n + 1 === LOCK_NEED) value += w.lock;
    return value;
}

const bestOf = (rows, moves, w) => moves.reduce((best, m) => {
    const value = moveValue(rows, m, w);
    return !best || value > best.value ? { move: m, value } : best;
}, null);

const toCommand = (move) => (move ? { type: 'mark', row: move.row, num: move.num } : { type: 'pass' });

// 白の手を、番の人は色の手と合わせて考える
function strongMove(game, seat, w = WEIGHTS) {
    const player = game.players[seat];
    const moves = game.moves(seat);
    const active = seat === game.turn;
    // 失敗の重み（終わりを早める分も足す）
    const penalty = PENALTY * (player.penalty + 1 >= MAX_PENALTY ? 1.4 : w.pen);
    if (game.phase === 'color') {
        const best = bestOf(player.rows, moves, w);
        const floor = game.activeMarked ? 0 : -penalty;
        return best && best.value > floor ? best.move : null;
    }
    if (!active) {
        const best = bestOf(player.rows, moves, w);
        return best && best.value > 0 ? best.move : null;
    }
    const later = (rows) => bestOf(rows, movesFor(rows, colorSums(game.dice), game.locked), w);
    let pick = null;
    for (const move of [null, ...moves]) {
        const rows = player.rows.map(r => [...r]);
        let value = 0;
        if (move) {
            value = moveValue(rows, move, w);
            rows[move.row].push(posOf(move.row, move.num));
        }
        const second = later(rows);
        const floor = move ? 0 : -penalty;
        value += Math.max(floor, second?.value ?? floor);
        if (!pick || value > pick.value) pick = { move, value };
    }
    return pick.move;
}

// ---- 試し打ち（つよい） ----
// 公開されている紙・目・手番だけを写して、終わりまで進める。ほかの人の白の選択は見ずに、同じ考え方で選ばせる

const rollValue = (s, k, row, pos) => {
    const n = s.n[k], last = s.last[k];
    let value = (n + 1) * WEIGHTS.flat;
    if (pos === LAST) value += n + 2;
    for (let p = last + 1; p < pos; p++) value -= WEIGHTS.gap + chance(row < 2 ? p + 2 : 12 - p) * WEIGHTS.prob;
    const over = pos - (n + 1) * 1.6 - 2;
    if (over > 0) value -= over * WEIGHTS.right;
    if (n + 1 === LOCK_NEED) value += WEIGHTS.lock;
    return value;
};

const fits = (s, seat, row, pos) => !s.locked[row] && pos > s.last[seat * 4 + row] && pos <= LAST && (pos < LAST || s.n[seat * 4 + row] >= LOCK_NEED);

const mark = (s, seat, move) => {
    const k = seat * 4 + move.row;
    s.n[k] += move.pos === LAST ? 2 : 1;
    s.last[k] = move.pos;
};

const scoreAt = (s, seat) => {
    let total = -s.pen[seat] * PENALTY;
    for (let row = 0; row < 4; row++) total += (s.n[seat * 4 + row] * (s.n[seat * 4 + row] + 1)) / 2;
    return total;
};

// 付けるなら一番の手（価値が floor を超えるもの）。なければ null
function bestIn(s, seat, dice, color, floor) {
    let move = null;
    let value = floor;
    for (let row = 0; row < 4; row++) {
        for (let i = 0; i < (color ? 2 : 1); i++) {
            const num = color ? dice[i] + dice[2 + row] : dice[0] + dice[1];
            const pos = row < 2 ? num - 2 : 12 - num;
            if (!fits(s, seat, row, pos)) continue;
            const v = rollValue(s, seat * 4 + row, row, pos);
            if (v > value) {
                value = v;
                move = { row, pos };
            }
        }
    }
    return { move, value };
}

const penaltyCost = (s, seat) => PENALTY * (s.pen[seat] + 1 >= MAX_PENALTY ? 1.4 : WEIGHTS.pen);

// 番の人の白の手（色の手と合わせて考える）
function activeWhite(s, seat, dice) {
    const penalty = penaltyCost(s, seat);
    let pick = null;
    let best = -Infinity;
    const none = bestIn(s, seat, dice, true, -penalty);
    best = none.value;
    for (let row = 0; row < 4; row++) {
        const num = dice[0] + dice[1];
        const pos = row < 2 ? num - 2 : 12 - num;
        if (!fits(s, seat, row, pos)) continue;
        const k = seat * 4 + row;
        const value = rollValue(s, k, row, pos);
        const n = s.n[k], last = s.last[k];
        mark(s, seat, { row, pos });
        const total = value + bestIn(s, seat, dice, true, 0).value;
        s.n[k] = n;
        s.last[k] = last;
        if (total > best) {
            best = total;
            pick = { row, pos };
        }
    }
    return pick;
}

const isEnd = (s) => s.locked[0] + s.locked[1] + s.locked[2] + s.locked[3] >= 2 || s.pen.some(p => p >= MAX_PENALTY);

const lockAll = (s) => {
    for (let row = 0; row < 4; row++) {
        for (let seat = 0; seat < s.players && !s.locked[row]; seat++) if (s.last[seat * 4 + row] === LAST) s.locked[row] = 1;
    }
};

// 白の公開 → 番の人の色 → 手番の終わり。mine は自分の白の手（省くと自分で選ぶ）
function playWhite(s, dice, seat, mine) {
    const picks = [];
    for (let p = 0; p < s.players; p++) {
        if (p === seat && mine !== undefined) picks.push(mine);
        else picks.push(p === s.turn ? activeWhite(s, p, dice) : bestIn(s, p, dice, false, 0).move);
    }
    picks.forEach((m, p) => { if (m) mark(s, p, m); });
    lockAll(s);
    if (isEnd(s)) return;
    const marked = !!picks[s.turn];
    const color = bestIn(s, s.turn, dice, true, marked ? 0 : -penaltyCost(s, s.turn)).move;
    finishTurn(s, color, marked);
}

function finishTurn(s, color, marked) {
    if (color) {
        mark(s, s.turn, color);
        lockAll(s);
    } else if (!marked) {
        s.pen[s.turn]++;
    }
    if (!isEnd(s)) s.turn = (s.turn + 1) % s.players;
}

function publicState(game) {
    const players = game.players.length;
    const s = { players, turn: game.turn, locked: game.locked.map(Number), pen: game.players.map(p => p.penalty), n: [], last: [] };
    for (const p of game.players) {
        for (const marks of p.rows) {
            s.n.push(crosses(marks));
            s.last.push(lastPos(marks));
        }
    }
    return s;
}

const copyState = (s) => ({ players: s.players, turn: s.turn, locked: s.locked.slice(), pen: s.pen.slice(), n: s.n.slice(), last: s.last.slice() });

// 試し打ちの乱数は、公開されている情報から作る
const rolloutSeed = (s, game) => {
    let h = game.turns * 31 + s.turn;
    for (const x of [...s.n, ...s.last, ...s.pen]) h = (Math.imul(h, 16777619) ^ (x + 2)) >>> 0;
    return h;
};

function rolloutMove(game, seat, cfg) {
    const moves = game.moves(seat);
    if (!moves.length) return null;
    const base = publicState(game);
    const dice = [...game.dice.white, ...game.dice.colors];
    const active = seat === game.turn;
    const color = game.phase === 'color';
    const floor = -penaltyCost(base, seat);
    const list = [null, ...moves.map(m => ({ row: m.row, pos: posOf(m.row, m.num) }))].map(move => {
        // 下見：紙の見込みでの価値
        let guess = 0;
        if (move) guess = rollValue(base, seat * 4 + move.row, move.row, move.pos);
        if (active && !color) {
            const after = copyState(base);
            if (move) mark(after, seat, move);
            const next = bestIn(after, seat, dice, true, move ? 0 : floor);
            guess += next.value;
        } else if (!move && active && color && !game.activeMarked) {
            guess = floor;
        }
        return { move, guess, sum: 0 };
    });
    const best = Math.max(...list.map(x => x.guess));
    const tries = list.filter(x => x.guess >= best - cfg.margin);
    if (tries.length > 1) {
        const samples = Math.ceil(cfg.rollouts / tries.length);
        const seed = rolloutSeed(base, game);
        for (let i = 0; i < samples; i++) {
            for (const item of tries) {
                const random = createRandom((seed + Math.imul(i, 2654435761)) >>> 0);
                const die = () => 1 + Math.floor(random() * 6);
                const s = copyState(base);
                if (color) finishTurn(s, item.move, game.activeMarked);
                else playWhite(s, dice, seat, item.move);
                for (let t = 0; t < 80 && !isEnd(s); t++) playWhite(s, [die(), die(), die(), die(), die(), die()], seat);
                let other = -Infinity;
                for (let p = 0; p < s.players; p++) if (p !== seat) other = Math.max(other, scoreAt(s, p));
                const diff = scoreAt(s, seat) - other;
                item.sum += (diff > 0 ? 1 : diff === 0 ? 0.5 : 0) + diff / cfg.scale;
            }
        }
        for (const item of tries) item.sum = item.sum / samples + item.guess * cfg.weight;
        tries.sort((a, b) => b.sum - a.sum);
    }
    const pick = tries[0].move;
    return pick ? { row: pick.row, num: numberAt(pick.row, pick.pos) } : null;
}

function normalMove(game, seat) {
    const player = game.players[seat];
    const moves = game.moves(seat);
    if (!moves.length) return null;
    const best = moves.reduce((a, b) => (skipOf(player.rows, b) < skipOf(player.rows, a) ? b : a));
    const forced = game.phase === 'color' && seat === game.turn && !game.activeMarked;
    return skipOf(player.rows, best) <= (forced ? 4 : 3) ? best : null;
}

function choose(game, seat, profile) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    if (game.phase === 'roll') return { type: 'roll' };
    if (profile.kind === 'strong') return toCommand(profile.search ? rolloutMove(game, seat, profile.search) : strongMove(game, seat, profile.w));
    if (profile.kind === 'normal') return toCommand(normalMove(game, seat));
    const all = [null, ...game.moves(seat)];
    return toCommand(all[Math.floor(cpuRandom(game, seat)() * all.length)]);
}

// CPU が1手打つ。打てたら true
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    const command = choose(game, seat, profile);
    return command ? game.applyCommand(seat, command) : false;
}

// おすすめの手（選んだ強さには左右されない）。打てなければ null
export function suggest(game, seat) {
    return choose(game, seat, PROFILES.hint);
}
