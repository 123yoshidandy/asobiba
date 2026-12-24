/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札も伏せ駒ものぞかない）
 * - ゲームの乱数は使わない。迷いには、シードと手数と席から作った別の乱数を使う
 * - easy（やさしい）：打てる手からでたらめに選ぶ
 * - normal（ふつう）：出た枚数を数えて、受けにくい駒で攻める。ときどきでたらめ
 * - strong（つよい）：見えていない駒の配り方を何通りも想定して、局の終わりまで試す。試す局面の数で打ち切る。ヒントにも使う
 */

import { TYPES, COUNTS, POINTS, canReceive, legalAttacks, teamOf, partnerOf } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom, shuffle } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { random: true },
    normal: { blunder: 0.15 },
    strong: { nodes: 90000 }
};
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const normalizeLevel = createNormalizeLevel();

export const cpuActors = (game) => game.actors().filter((seat) => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const pickAny = (list, random) => list[Math.floor(random() * list.length)];
const countOf = (list, t) => list.reduce((n, p) => n + (p === t ? 1 : 0), 0);

// 自分から見えていない駒の枚数
export function unseenCounts(hand, table, seat) {
    const left = { ...COUNTS };
    hand.forEach((p) => { left[p]--; });
    table.forEach((row, id) => row.forEach((t) => { if (t.piece && (t.kind !== 'hide' || id === seat || t.open)) left[t.piece]--; }));
    return left;
}

// 攻めの良さ：受けにくく、同じ駒を残しているほどよい。強い駒は上がりに残す
function attackValue(attack, rest, unseen) {
    const total = TYPES.reduce((n, t) => n + unseen[t], 0) || 1;
    const open = unseen[attack] + (attack !== 'K' && attack !== 'L' && attack !== 'P' ? unseen.K : 0);
    const left = rest.slice();
    left.splice(left.indexOf(attack), 1);
    return -open / total * 8 + (countOf(left, attack) > 0 ? 2.5 : 0) - POINTS[attack] / 40;
}

// 決まりに沿った1手。pos = { seat, hand, phase, attack, attacker, kingSeen, unseen }
export function heuristic(pos) {
    const { hand, seat, unseen } = pos;
    const rest = (first) => {
        const r = hand.slice();
        r.splice(r.indexOf(first), 1);
        return r;
    };
    const kinds = TYPES.filter((t) => hand.includes(t));
    let best = null;
    let bestScore = -Infinity;
    const consider = (command, score) => {
        if (score > bestScore) { best = command; bestScore = score; }
    };
    if (pos.phase === 'lead') {
        for (const hide of kinds) {
            const after = rest(hide);
            for (const attack of legalAttacks(hand, hide, pos.kingSeen)) {
                if (after.length === 1) consider({ type: 'lead', hide, attack }, POINTS[attack] * (hide === attack ? 2 : 1));
                else consider({ type: 'lead', hide, attack }, attackValue(attack, after, unseen) - POINTS[hide] / 15 + (countOf(hand, hide) > 1 ? 1 : 0) - (hide === 'K' ? 3 : 0));
            }
        }
        return best;
    }
    const last = hand.length === 2;
    for (const piece of kinds) {
        if (!canReceive(pos.attack, piece)) continue;
        const after = rest(piece);
        for (const attack of legalAttacks(hand, piece, pos.kingSeen)) {
            consider({ type: 'receive', piece, attack }, (last ? 100 + POINTS[attack] : attackValue(attack, after, unseen)) - (piece === 'K' && !last ? 2 : 0));
        }
    }
    if (!best) return { type: 'pass' };
    // 味方の攻めは、上がれるときのほかは通す
    if (!last && pos.attacker === partnerOf(seat)) return { type: 'pass' };
    return best;
}

// ---- つよい：配り方を想定して局の終わりまで試す ----

function legalMoves(pos) {
    const { hand } = pos;
    const kinds = TYPES.filter((t) => hand.includes(t));
    if (pos.phase === 'lead') return kinds.flatMap((hide) => legalAttacks(hand, hide, pos.kingSeen).map((attack) => ({ type: 'lead', hide, attack })));
    const list = kinds.filter((p) => canReceive(pos.attack, p))
        .flatMap((piece) => legalAttacks(hand, piece, pos.kingSeen).map((attack) => ({ type: 'receive', piece, attack })));
    return [...list, { type: 'pass' }];
}

// 想定した局面で、最初の1手 first を打って局の終わりまで進め、組 team の得点の差を返す
function playout(world, first, team, counter) {
    const hands = world.hands.map((h) => h.slice());
    const hidKing = world.hidKing.slice();
    let { turn, attacker, attack, phase, kingUp } = world;
    let command = first;
    for (let guard = 0; guard < 80; guard++) {
        counter.nodes++;
        const hand = hands[turn];
        if (!command) {
            const unseen = { ...world.open };
            hand.forEach((p) => { unseen[p]--; });
            command = heuristic({ seat: turn, hand, phase, attack, attacker, kingSeen: kingUp || hidKing[turn], unseen });
        }
        if (command.type === 'pass') {
            turn = (turn + 1) % 4;
            if (turn === attacker) phase = 'lead';
        } else {
            const one = command.type === 'lead' ? command.hide : command.piece;
            hand.splice(hand.indexOf(one), 1);
            hand.splice(hand.indexOf(command.attack), 1);
            if (command.type === 'receive' && one === 'K') kingUp = true;
            if (command.type === 'lead' && one === 'K') hidKing[turn] = true;
            if (command.attack === 'K') kingUp = true;
            if (hand.length === 0) {
                const points = POINTS[command.attack] * (command.type === 'lead' && command.hide === command.attack ? 2 : 1);
                return teamOf(turn) === team ? points : -points;
            }
            attacker = turn;
            attack = command.attack;
            phase = 'answer';
            turn = (turn + 1) % 4;
        }
        command = null;
    }
    return 0;
}

// 見えていない駒を、ほかの人の手札と伏せ駒に配り直した局面
function deal(view, unseenList, random) {
    const seat = view.you;
    const pool = shuffle(unseenList.slice(), random);
    let at = 0;
    const hidKing = view.table.map((row, id) => id === seat && row.some((t) => t.kind === 'hide' && t.piece === 'K'));
    const hands = view.players.map((p) => {
        if (p.id === seat) return view.hand.slice();
        view.table[p.id].forEach((t) => {
            if (t.kind !== 'hide' || t.piece) return;
            if (pool[at++] === 'K') hidKing[p.id] = true;
        });
        const hand = pool.slice(at, at + p.count);
        at += p.count;
        return hand;
    });
    // 表に出た駒と、自分の見たもの以外（局面の中で数えるための一覧）
    const open = { ...COUNTS };
    view.table.forEach((row) => row.forEach((t) => { if (t.kind !== 'hide' && t.piece) open[t.piece]--; }));
    return {
        hands, hidKing, open,
        turn: seat, attacker: view.attacker, attack: view.attack, phase: view.phase,
        kingUp: view.table.some((row) => row.some((t) => t.kind !== 'hide' && t.piece === 'K'))
    };
}

function search(view, random, nodes) {
    const seat = view.you;
    const moves = view.legal;
    const left = unseenCounts(view.hand, view.table, seat);
    const unseenList = TYPES.flatMap((t) => Array(Math.max(0, left[t])).fill(t));
    const totals = moves.map(() => 0);
    const counter = { nodes: 0 };
    let samples = 0;
    while (samples < 8 || (counter.nodes < nodes && samples < 400)) {
        const world = deal(view, unseenList, random);
        moves.forEach((move, i) => { totals[i] += playout(world, move, teamOf(seat), counter); });
        samples++;
    }
    // 同じくらいなら、決まりに沿った手を選ぶ
    const base = JSON.stringify(heuristic(positionOf(view)));
    let best = 0;
    const value = (i) => totals[i] / samples + (JSON.stringify(moves[i]) === base ? 0.6 : 0);
    moves.forEach((_, i) => { if (value(i) > value(best)) best = i; });
    return moves[best];
}

export function positionOf(view) {
    const seat = view.you;
    return {
        seat,
        hand: view.hand,
        phase: view.phase,
        attack: view.attack,
        attacker: view.attacker,
        kingSeen: view.table.some((row, id) => row.some((t) => t.piece === 'K' && (t.kind !== 'hide' || id === seat))),
        unseen: unseenCounts(view.hand, view.table, seat)
    };
}

export function decide(view, random, profile = PROFILES.normal) {
    const legal = view.legal;
    if (view.phase === 'shi') {
        if (profile.random) return pickAny(legal, random);
        // 王か飛車・角があれば、そのまま戦う
        return { type: 'shi', redeal: !view.hand.some((p) => p === 'K' || p === 'H' || p === 'B') };
    }
    if (legal.length === 1) return legal[0];
    if (profile.random || (profile.blunder && random() < profile.blunder)) return pickAny(legal, random);
    if (profile.nodes) return search(view, random, profile.nodes);
    return heuristic(positionOf(view));
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logTotal });
    return decide(view, cpuRandom(game, seat), profile);
}

// 手番の CPU に1手打たせる。決めた手が断られたら、打てる手の最後（受けでは「なし」）を打つ
export function runCpuStep(game, profile = PROFILES[normalizeLevel(game.options.cpuLevel)]) {
    const seat = cpuActors(game)[0];
    if (seat === undefined) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    return game.applyCommand(seat, game.legalFor(seat).at(-1));
}

// ヒント：手番の人に、つよい CPU が選ぶ手を返す。状態は変えない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
