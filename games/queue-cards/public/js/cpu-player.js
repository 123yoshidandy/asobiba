/**
 * CPU の手を決める（DOM に依存しない）
 * 使うのは公開された情報（列・引き取った札）と自分の手札だけ。ほかの人の手札と山札は見ない
 * ゲームの乱数は使わず、迷いは、シードと手数と席から作った別の乱数を使う
 *
 * 強さ
 * - やさしい：打てる手からでたらめに選ぶ
 * - ふつう：今引き取る数の合計がいちばん小さい札を出す
 * - つよい：見えていない札を配り直し、出せる札（最後は加える2枚の組）ごとに終わりまで試し打ちして選ぶ（search.js）
 * - ヒント：試し打ちをせず、色の多数を含めた点の増え方、次の番の逃げ道、次の人に残る列、手に残す札を考える
 */

import { DECK, colorOf, valueOf, takenBy, scoresOf } from './game.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { createGameView } from './game-view.js';
import { choose as searchCards } from './search.js';

export const PROFILES = {
    easy: { kind: 'easy' },
    normal: { kind: 'normal' },
    // search：試し打ちの回数の合計・最初に全部の候補に使う割合・残す候補の数・打ち方の揺れと1枚の重さ・勝ちと点差の混ぜ方・手の点を足す重み
    strong: { kind: 'strong', search: { rollouts: 2000, first: 0.4, keepers: 3, noise: 1, card: 1, win: 10, lead: 0.7, prior: 0 } },
    hint: { kind: 'strong' } // ヒントの決め方（試し打ちをしない）
};

export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

export const normalizeLevel = createNormalizeLevel();

export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

const cpuRandom = (game, seat) => createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 2654435761) ^ Math.imul(seat + 1, 40503)) >>> 0);

const pairs = (hand) => hand.flatMap((a, i) => hand.slice(i + 1).map(b => [a, b]));
const sumValues = (cards) => cards.reduce((sum, c) => sum + valueOf(c), 0);

// 自分の札が pile になったときの損得（自分の点と、相手の点の平均の差）
function standing(piles, seat, pile) {
    const scores = scoresOf(piles.map((p, i) => (i === seat ? pile : p)));
    const others = scores.filter((_, i) => i !== seat);
    return scores[seat] - others.reduce((a, b) => a + b, 0) / others.length * 0.35;
}

// 手札から2枚を加えるときの、いちばんよい選び方
function bestKeep(piles, seat, hand) {
    let best = null;
    for (const cards of pairs(hand)) {
        const value = standing(piles, seat, [...piles[seat], ...cards]);
        if (!best || value < best.value) best = { cards, value };
    }
    return best;
}

// 配り直しの試し打ちで選ぶ。values は候補ごとの点の見積もり（小さいほどよい）で、重み prior を付けて足す
function searchChoose(game, seat, search, candidates, values) {
    const view = createGameView(game, seat, { since: game.logTotal });
    const random = cpuRandom(game, seat);
    return candidates[searchCards(view, candidates, values.map(v => -search.prior * v), random, search)];
}

function decideStrong(game, seat, search) {
    const piles = game.players.map(p => p.taken);
    const hand = game.players[seat].hand;
    if (game.phase === 'keep') {
        if (!search) return { type: 'keep', cards: bestKeep(piles, seat, hand).cards };
        const all = pairs(hand);
        return { type: 'keep', cards: searchChoose(game, seat, search, all, all.map(cards => standing(piles, seat, [...piles[seat], ...cards]))) };
    }
    const seen = new Set([...game.line, ...piles.flat(), ...hand]);
    const unseen = DECK.filter(c => !seen.has(c));
    const base = standing(piles, seat, piles[seat]);
    // 終わりに近いほど、引き取った札の色の多数が確かになる
    const late = game.finalLeft !== null || game.deck.length < game.players.length * 3;
    let best = null;
    const values = [];
    for (const card of hand) {
        const taken = takenBy(game.line, card);
        const pile = [...piles[seat], ...taken];
        const mine = piles.map((p, i) => (i === seat ? pile : p));
        const line = [...game.line.filter(c => !taken.includes(c)), card];
        const rest = hand.filter(c => c !== card);
        const majority = standing(piles, seat, pile) - base;
        // 序盤は多数が入れ替わりやすいので、数の合計も重く見る
        let value = majority * (late ? 1 : 0.45) + (sumValues(taken) * 0.55 + taken.length * 0.8) * (late ? 0.1 : 1);
        if (game.finalLeft !== null && rest.length === 4) value += bestKeep(mine, seat, rest).value - base;
        else {
            // 次の番の逃げ道：残りの手札で、いちばん軽い手の重さ
            const escape = Math.min(...rest.map(c => sumValues(takenBy(line, c)) * 0.5 + takenBy(line, c).length));
            value += escape * 0.45;
            // 次の人に重い列を残す
            const pressure = unseen.reduce((sum, c) => sum + takenBy(line, c).length, 0) / Math.max(1, unseen.length);
            value -= pressure * 0.5;
            // 手に残る大きい数は、安全な枚数が多く、小さい数は最後に加えやすい
            value += rest.reduce((sum, c) => sum + (valueOf(c) >= 3 && valueOf(c) <= 6 ? 0.25 : 0), 0);
        }
        values.push(value);
        if (!best || value < best.value) best = { card, value };
    }
    if (search && hand.length > 1) return { type: 'play', card: searchChoose(game, seat, search, [...hand], values) };
    return { type: 'play', card: best.card };
}

function decideNormal(game, seat, random) {
    const hand = game.players[seat].hand;
    if (game.phase === 'keep') return { type: 'keep', cards: [...hand].sort((a, b) => valueOf(a) - valueOf(b)).slice(0, 2) };
    let best = null;
    for (const card of hand) {
        const taken = takenBy(game.line, card);
        const value = sumValues(taken) + taken.length * 0.5 + random() * 2;
        if (!best || value < best.value) best = { card, value };
    }
    return { type: 'play', card: best.card };
}

function decideEasy(game, seat, random) {
    const hand = game.players[seat].hand;
    if (game.phase === 'keep') {
        const all = pairs(hand);
        return { type: 'keep', cards: all[Math.floor(random() * all.length)] };
    }
    return { type: 'play', card: hand[Math.floor(random() * hand.length)] };
}

function choose(game, seat, profile) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    if (profile.kind === 'strong') return decideStrong(game, seat, profile.search);
    const random = cpuRandom(game, seat);
    return profile.kind === 'normal' ? decideNormal(game, seat, random) : decideEasy(game, seat, random);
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
