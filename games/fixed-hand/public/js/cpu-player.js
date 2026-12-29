/**
 * CPU の手を決める（DOM に依存しない）
 * 使うのは、その席のビュー（自分の手札・場・公開されている枚数）だけ。ほかの人の手札は見ない
 * ゲームの乱数は使わず、迷いは、ビューから作った別の乱数を使う
 *
 * 強さ
 * - やさしい：出せるときも8回に1回くらいだけ出し、ほかはでたらめに選ぶ
 * - ふつう：出せるなら、枚数の多い組を出す。出せなければ、手札が組になりやすい取り方を選ぶ
 * - つよい：見えない札を配り直した手札を何通りも作り、候補の手から回の終わりまで進めて、点の差がいちばん良い手を選ぶ
 * - ヒント：つよいと同じ
 */

import { showsOf, comboOfCards, deckIds, idOf, turned, topOf } from './cards.js';
import { createRound, cloneRound, applyMove, moveError, scoresOfRound, inserted, takenCard, tableAfter } from './round.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { kind: 'easy' },
    normal: { kind: 'normal' },
    strong: { kind: 'strong', search: { candidates: 10, rollouts: 2000 } },
    hint: { kind: 'strong' }
};

export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const SEARCH = { candidates: 7, rollouts: 280 };   // ヒント：読む候補の数と、試す回の合計（つよいは PROFILES.strong.search で多く読む）

export const normalizeLevel = createNormalizeLevel();

export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

const cpuRandom = (view) => {
    let seed = Math.imul(view.moves + 1, 0x9E3779B1) ^ Math.imul(view.round * 8 + view.you + 1, 0x85EBCA6B);
    for (const c of [...view.hand, -1, ...view.table, ...view.players.map(p => p.handCount)]) seed = Math.imul(seed ^ (c + 2), 0x165667B1);
    return createRandom(seed >>> 0);
};
const pick = (list, random) => list[Math.floor(random() * list.length)];

// 手札をいくつの組で出し切れるかの見積もり。組が少なく、強いほど大きい
export function handValue(hand) {
    const n = hand.length;
    const best = new Float64Array(n + 1);
    for (let start = n - 1; start >= 0; start--) {
        const first = topOf(hand[start]);
        let step = null;
        let value = -Infinity;
        for (let end = start; end < n; end++) {
            const v = topOf(hand[end]);
            if (end > start) {
                const d = v - topOf(hand[end - 1]);
                if (step === null) step = d;
                if (d !== step || Math.abs(d) > 1) break;
            }
            const length = end - start + 1;
            const same = length === 1 || step === 0;
            const high = step === 1 ? v : first;
            const strength = (length - 1) * 2.2 + (same && length > 1 ? 1.1 : 0) + high * 0.09;
            value = Math.max(value, strength - 3 + best[end + 1]);
        }
        best[start] = value;
    }
    return best[0];
}

// 自分の番の手の一覧（取ってすぐ出す取り方は、出せる組があるものだけ）
export function movesOf(r, seat) {
    const hand = r.hands[seat];
    const moves = showsOf(hand, r.table).map(s => ({ type: 'show', ...s }));
    if (r.must || !r.table.length) return moves;
    const ends = r.table.length > 1 ? ['left', 'right'] : ['left'];
    for (const end of ends) {
        for (const flip of [false, true]) {
            const card = takenCard(r.table, end, flip);
            const rest = tableAfter(r.table, end);
            for (let at = 0; at <= hand.length; at++) {
                moves.push({ type: 'scout', end, at, flip, both: false });
                if (!r.used[seat] && showsOf(inserted(hand, card, at), rest).length) moves.push({ type: 'scout', end, at, flip, both: true });
            }
        }
    }
    return moves;
}

const without = (hand, { start, count }) => [...hand.slice(0, start), ...hand.slice(start + count)];

// いちばん枚数の多い組（同じなら弱いほう）
function longestShow(shows, hand) {
    let best = null;
    for (const show of shows) {
        const combo = comboOfCards(hand.slice(show.start, show.start + show.count));
        const value = show.count * 100 - (combo.same ? 20 : 0) - combo.high;
        if (!best || value > best.value) best = { show, value };
    }
    return best.show;
}

// ふつうの打ち方（つよいの読みの中でも使う）
function quickMove(r, random) {
    const seat = r.turn;
    const hand = r.hands[seat];
    const shows = showsOf(hand, r.table);
    if (shows.length) return { type: 'show', ...longestShow(shows, hand) };
    // 取る：入れたあとに、いちばん長い組ができる所
    let best = null;
    const tops = hand.map(topOf);
    for (const end of r.table.length > 1 ? ['left', 'right'] : ['left']) {
        for (const flip of [false, true]) {
            const value = topOf(takenCard(r.table, end, flip));
            for (let at = 0; at <= tops.length; at++) {
                const score = longestAt(tops, value, at) * 10 + value * 0.3 + random() * 3;
                if (!best || score > best.score) best = { score, move: { type: 'scout', end, at, flip, both: false } };
            }
        }
    }
    return best.move;
}

// 上の数 value の札を at に入れたとき、その札を含むいちばん長い組の枚数（5枚ずつ前後まで。最小は1）
// 手札を作り直さずに、入れたあとの並びを tops から読む
function longestAt(tops, value, at) {
    const length = tops.length + 1;
    const topAt = (i) => (i < at ? tops[i] : i === at ? value : tops[i - 1]);
    const last = Math.min(length, at + 5);
    let longest = 1;
    for (let from = Math.max(0, at - 4); from <= at; from++) {
        let step = 0;
        let to = from + 1;
        for (; to < last; to++) {
            const d = topAt(to) - topAt(to - 1);
            if (to === from + 1) {
                if (d !== 0 && d !== 1 && d !== -1) break;
                step = d;
            } else if (d !== step) break;
        }
        if (to > at && to - from > longest) longest = to - from;
    }
    return longest;
}

// 読む前の、手のよさの見積もり
function guess(r, seat, move) {
    const hand = r.hands[seat];
    if (move.type === 'show') {
        const rest = without(hand, move);
        if (!rest.length) return 1000;
        const combo = comboOfCards(hand.slice(move.start, move.start + move.count));
        return handValue(rest) - handValue(hand) + r.table.length + move.count * 1.2 + (move.count - 1) * 1.5 + (combo.same ? 0.8 : 0) + combo.high * 0.1;
    }
    const next = inserted(hand, takenCard(r.table, move.end, move.flip), move.at);
    if (!move.both) return handValue(next) - handValue(hand) - 2;
    const rest = tableAfter(r.table, move.end);
    let best = -Infinity;
    for (const show of showsOf(next, rest)) {
        const left = without(next, show);
        const value = left.length ? handValue(left) - handValue(hand) + rest.length + show.count * 1.2 + (show.count - 1) * 1.5 - 4 : 900;
        if (value > best) best = value;
    }
    return best;
}

const roundFromView = (view, hands) => ({
    ...createRound(hands, view.turn),
    table: [...view.table], owner: view.owner, passes: view.passes, must: view.must, moves: view.moves,
    captured: view.players.map(p => p.captured), chips: view.players.map(p => p.chips), used: view.players.map(p => p.used)
});

// 見えない札を混ぜて、ほかの人の手札の枚数だけ配る（実際の手札は見ていない）
function deal(view, random) {
    const seen = new Set([...view.hand, ...view.table].map(idOf));
    const unseen = deckIds(view.players.length).filter(id => !seen.has(id));
    for (let i = unseen.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [unseen[i], unseen[j]] = [unseen[j], unseen[i]];
    }
    let used = 0;
    return view.players.map((p) => {
        if (p.id === view.you) return [...view.hand];
        const hand = unseen.slice(used, used + p.handCount).map(id => id * 2 + (random() < 0.5 ? 1 : 0));
        used += p.handCount;
        return hand;
    });
}

function standing(r, seat) {
    const rows = scoresOfRound(r);
    const others = rows.filter((_, i) => i !== seat).map(x => x.score);
    return rows[seat].score - (others.reduce((a, b) => a + b, 0) / others.length) * 0.5 - Math.max(...others) * 0.5;
}

function playOut(r, seat, random) {
    for (let i = 0; i < 60 && !r.over; i++) applyMove(r, quickMove(r, random));
    return standing(r, seat);
}

function searchMove(view, random, cfg = SEARCH) {
    const seat = view.you;
    const base = roundFromView(view, view.players.map(p => (p.id === seat ? [...view.hand] : Array(p.handCount).fill(0))));
    const moves = movesOf(base, seat);
    const win = moves.find(m => m.type === 'show' && m.count === view.hand.length);
    if (win) return win;
    const ranked = moves.map(move => ({ move, guess: guess(base, seat, move), sum: 0 })).sort((a, b) => b.guess - a.guess);
    // 出す手と取る手の両方を、候補に残す
    const list = ranked.slice(0, cfg.candidates - 2);
    for (const type of ['show', 'scout']) {
        const found = ranked.find(x => x.move.type === type && !list.includes(x));
        if (found) list.push(found);
    }
    if (list.length === 1) return list[0].move;
    const samples = Math.ceil(cfg.rollouts / list.length);
    for (let i = 0; i < samples; i++) {
        const hands = deal(view, random);
        const seed = Math.floor(random() * 2 ** 32);
        for (const item of list) {
            const r = roundFromView(view, hands.map(h => h.slice()));
            applyMove(r, item.move);
            item.sum += playOut(cloneRound(r), seat, createRandom(seed));
        }
    }
    const score = (x) => x.sum / samples + x.guess * 0.12;
    return list.reduce((a, b) => (score(b) > score(a) ? b : a)).move;
}

// ビューから手を決める。打てる番でなければ null。search を省くと、つよいの読みは SEARCH の量
export function decide(view, level = 'normal', search) {
    const kind = PROFILES[level]?.kind ?? normalizeLevel(level);
    if (view.you === null || view.you === undefined || !view.actors.includes(view.you)) return null;
    const random = cpuRandom(view);
    if (view.phase === 'flip') {
        if (kind === 'easy') return { type: 'flip', flip: random() < 0.5 };
        return { type: 'flip', flip: handValue(view.hand.map(turned)) > handValue(view.hand) };
    }
    if (kind === 'strong') return searchMove(view, random, search);
    const r = roundFromView(view, view.players.map(p => (p.id === view.you ? [...view.hand] : [])));
    if (kind === 'normal') return quickMove(r, random);
    const shows = showsOf(view.hand, view.table);
    if (shows.length && random() < 0.12) return { type: 'show', ...pick(shows, random) };
    return pick(movesOf(r, view.you), random);
}

// CPU が1手打つ。打てたら true
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (seat === undefined || game.isOver() || !game.actors().includes(seat)) return false;
    const command = decide(createGameView(game, seat), profile.kind, profile.search);
    if (command && game.applyCommand(seat, command)) return true;
    const view = createGameView(game, seat);
    if (view.phase === 'flip') return game.applyCommand(seat, { type: 'flip', flip: false });
    const fallback = movesOf(game.state, seat).find(m => !moveError(game.state, seat, m));
    return fallback ? game.applyCommand(seat, fallback) : false;
}

// おすすめの手（選んだ強さには左右されない）。打てなければ null
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return decide(createGameView(game, seat), 'hint');
}
