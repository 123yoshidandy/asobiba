/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（相手の手札と、使っていない札はのぞかない。見えているのは、場の札と、相手が場から取った札）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 *
 * 1回に1つの操作（交換・全交換・ノック）を返す
 * - やさしい：ほとんどでたらめ（交換する札も、全交換も、ノックも、でたらめ）。15% だけ、ふつうの決め方。長引いたら、ノックして終わらせる
 * - ふつう：1回の交換で手札の点がいちばん上がる手を選ぶ（上がらなければ、点を保てる手）。点が高い（27以上）か、
 *   これ以上上がらず点が19以上か、番が続いたら、ノックする。ときどき（10%）考えずに交換する
 * - つよい：見えていない札から相手の手札を何通りも仮に決め（相手が場から取った札は、そのまま持っているとする）、
 *   すべての手（交換・全交換・ノック）について、そのあと「ふつう」の人たちが終わりまで打ったときに、自分がライフを失うかを数える。
 *   失う割合がいちばん小さい手を選ぶ（同じなら、最後の点が高い手）。ノックして終わらせるか、続けるかも、同じ数え方で決める
 *   ノックできた番のうち、ノックした割合が少ない席は、先の読みでノックを遅らせる（patienceOf。数は game.habits で、全員に見えた操作だけ）
 * - ヒントにも、つよいの決め方を使う（選んだ強さに左右されない）
 */

import { DECK, HAND_SIZE, WIN_SCORE, handScore, cardValue } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom, shuffle } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { name: 'easy', sensible: 0.15 },
    normal: { name: 'normal', blunder: 0.1 },
    // watch：ほかの席のノックの少なさの見立て（patienceOf）
    strong: { name: 'strong', samples: 40, watch: { usual: 0.25, weight: 8, from: 0.2, to: 0.08, score: 8, turns: 3 } },
    random: { name: 'random' } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

const TURN_LIMIT = 6; // 自分の番がこれだけ続いたら、ノックして終わらせる（止まらないように）

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ (game.commands.length + 1) * 7919, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// ---- 手の候補 ----

// 手札と場から作れる手（交換 9 通りと全交換）。newHand・newTable は、その手を打ったあとの札
export function movesOf(hand, table) {
    const moves = [];
    for (const h of hand) {
        for (const t of table) {
            moves.push({
                type: 'swap', hand: h, table: t,
                newHand: hand.map(c => (c === h ? t : c)), newTable: table.map(c => (c === t ? h : c))
            });
        }
    }
    moves.push({ type: 'swapAll', newHand: [...table], newTable: [...hand] });
    return moves;
}

const commandOf = (move) => (move.type === 'swap' ? { type: 'swap', hand: move.hand, table: move.table } : { type: move.type });
const sumValues = (hand) => hand.reduce((sum, c) => sum + cardValue(c), 0);
// 手札のよさ：まず点。同じ点なら、札の点が高いほど（のちに同じマークへ寄せやすい）よい
const quality = (hand) => handScore(hand) + 0.02 * sumValues(hand);

function bestMove(hand, table) {
    let best = null;
    for (const move of movesOf(hand, table)) {
        move.value = quality(move.newHand);
        if (!best || move.value > best.value) best = move;
    }
    return best;
}

// ---- ふつうの決め方（つよいの「先の読み」でも、みんなの打ち方として使う） ----

// ctx：{ canKnock, turns, stuck, limit }。返すのは { type: 'knock' } か、交換の手
// stuck・limit は、伸びないときにノックする点と、ノックする番の数（先の読みで、待つ相手には大きくする）
function normalDecide(hand, table, { canKnock, turns, stuck = 19, limit = TURN_LIMIT }) {
    const best = bestMove(hand, table);
    if (canKnock) {
        const now = handScore(hand);
        const next = handScore(best.newHand);
        if (now >= 27 || turns >= limit || (next <= now && now >= stuck)) return { type: 'knock' };
    }
    return best;
}

// ---- つよい：先を読む ----

// 場とほかの人の見えている札から、使っていない札
function unseenPool(view) {
    const seen = new Set([...view.hand, ...view.table]);
    view.players.forEach(p => { if (p.id !== view.you) p.known.forEach(c => seen.add(c)); });
    return DECK.filter(c => !seen.has(c));
}

// 見えていない札を相手に配って、相手の手札を仮に決める
function sampleHands(view, random) {
    const pool = shuffle(unseenPool(view), random);
    return view.players.map(p => {
        if (p.lives <= 0) return null;
        if (p.id === view.you) return [...view.hand];
        const hand = [...p.known];
        while (hand.length < HAND_SIZE) hand.push(pool.pop());
        return hand;
    });
}

function nextAlive(state, seat) {
    const n = state.hands.length;
    for (let i = 1; i <= n; i++) {
        const id = (seat + i) % n;
        if (state.hands[id]) return id;
    }
    return seat;
}

// state に、seat の手を打つ。ラウンドが終わったら { kind } を返す（そうでなければ null）
function applyMove(state, seat, move) {
    state.turns[seat]++;
    if (move.type === 'knock') {
        state.knocker = seat;
        state.remaining = state.hands.filter(Boolean).length - 1;
        state.turn = nextAlive(state, seat);
        return null;
    }
    state.hands[seat] = move.newHand;
    state.table = move.newTable;
    if (handScore(move.newHand) >= WIN_SCORE) return { kind: 'thirtyone' };
    if (state.knocker !== null && --state.remaining <= 0) return { kind: 'knock' };
    state.turn = nextAlive(state, seat);
    return null;
}

// ラウンドの終わりに、seat がライフを失うか
function loses(state, result, seat) {
    const scores = state.hands.map(h => (h ? handScore(h) : null));
    if (result.kind === 'thirtyone') return scores[seat] < WIN_SCORE;
    const alive = scores.filter(s => s !== null);
    const lowest = Math.min(...alive);
    return lowest !== Math.max(...alive) && scores[seat] === lowest;
}

// ほかの席が、ノックをどれだけ待つかの見立て（0：ふつう 〜 1：ほとんどノックしない）
// ノックできた番のうち、ノックした割合が少ないほど大きい。番の数が少ないうちは、ふつうの割合に寄せる
export function patienceOf(habit, { usual, weight, from, to }) {
    const rate = (habit.knocks + weight * usual) / (habit.chances + weight);
    return Math.max(0, Math.min(1, (from - rate) / (from - to)));
}

// 終わるまで、みんながふつうに打ったとして進める。ways は、席ごとのノックの決め方（normalDecide の stuck・limit）
function playOut(state, seat, ways) {
    for (let step = 0; step < 60; step++) {
        const who = state.turn;
        const move = normalDecide(state.hands[who], state.table, { canKnock: state.knocker === null, turns: state.turns[who], ...ways[who] });
        const result = applyMove(state, who, move);
        if (result) return loses(state, result, seat);
    }
    return loses(state, { kind: 'knock' }, seat);
}

function strongDecide(view, random, profile) {
    const me = view.you;
    const canKnock = view.knocker === null;
    if (canKnock && view.players[me].turns >= TURN_LIMIT + 1) return { type: 'knock' }; // 先を読んでも決まらないときは、終わらせる
    const candidates = movesOf(view.hand, view.table);
    if (canKnock) candidates.push({ type: 'knock' });
    const stats = candidates.map(() => ({ lose: 0, score: 0 }));
    const samples = profile.samples ?? 40;
    // 自分の席は「ふつう」のまま。ほかの席は、待つ分だけノックを遅らせる
    const ways = view.players.map((p, seat) => {
        if (!profile.watch || !view.habits || seat === me) return {};
        const patience = patienceOf(view.habits[seat], profile.watch);
        return { stuck: 19 + profile.watch.score * patience, limit: TURN_LIMIT + Math.round(profile.watch.turns * patience) };
    });
    for (let s = 0; s < samples; s++) {
        const hands = sampleHands(view, random);
        candidates.forEach((move, i) => {
            const state = {
                hands: hands.map(h => (h ? [...h] : null)), table: [...view.table], turn: me, knocker: view.knocker,
                remaining: view.remaining, turns: view.players.map(p => p.turns)
            };
            const result = applyMove(state, me, move);
            const lost = result ? loses(state, result, me) : playOut(state, me, ways);
            if (lost) stats[i].lose++;
            stats[i].score += handScore(state.hands[me]);
        });
    }
    let bestIndex = 0;
    candidates.forEach((move, i) => {
        const a = stats[i];
        const b = stats[bestIndex];
        if (a.lose < b.lose || (a.lose === b.lose && a.score > b.score)) bestIndex = i;
    });
    return candidates[bestIndex];
}

// ---- でたらめ ----

function randomDecide(view, random, { allowKnock = true } = {}) {
    const canKnock = allowKnock && view.knocker === null;
    const turns = view.players[view.you].turns;
    if (canKnock && turns >= TURN_LIMIT + 2) return { type: 'knock' };
    const moves = movesOf(view.hand, view.table);
    const roll = random();
    if (canKnock && roll < 0.12) return { type: 'knock' };
    if (roll < 0.22) return moves.at(-1);
    return moves[Math.floor(random() * (moves.length - 1))];
}

function decide(view, random, profile) {
    if (profile.name === 'random') return randomDecide(view, random);
    if (profile.name === 'easy') {
        if (random() >= profile.sensible) return randomDecide(view, random);
        return decide(view, random, PROFILES.normal);
    }
    if (profile.name === 'strong') return strongDecide(view, random, profile);
    // ふつう
    if (profile.blunder && random() < profile.blunder) return randomDecide(view, random, { allowKnock: false });
    return normalDecide(view.hand, view.table, { canKnock: view.knocker === null, turns: view.players[view.you].turns });
}

// CPU に渡すビュー。habits（全員に見えた打ち方の数）は、送るビューには入れず、ここで足す
function cpuView(game, seat) {
    return { ...createGameView(game, seat, { since: game.logTotal }), habits: game.habits };
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = cpuView(game, seat);
    return commandOf(decide(view, cpuRandom(game, seat), profile));
}

// ヒント：おすすめの手（つよいの決め方。操作する番でなければ null）
export function suggest(game, seat) {
    if (!game.actors().includes(seat)) return null;
    return commandOf(decide(cpuView(game, seat), cpuRandom(game, seat), PROFILES.strong));
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手を試す（必ず前に進める）
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    if (game.knocker === null && game.applyCommand(seat, { type: 'knock' })) return true;
    return game.applyCommand(seat, { type: 'swapAll' });
}
