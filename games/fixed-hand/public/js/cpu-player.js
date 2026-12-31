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

// 出せる組（showsOf と同じ）のうち、いちばん枚数の多い組（同じなら弱いほう。それも同じなら先のもの）。なければ null
// 読みの中で何度も呼ぶので、組の一覧を作らずに調べる
function longestShow(hand, table) {
    const on = table.length ? comboOfCards(table) : null;
    let found = null;
    let bestValue = -Infinity;
    for (let start = 0; start < hand.length; start++) {
        let previous = topOf(hand[start]);
        let step = 0;
        let high = previous;
        for (let end = start; end < hand.length; end++) {
            if (end > start) {
                const value = topOf(hand[end]);
                const d = value - previous;
                if (end === start + 1) {
                    if (d !== 0 && d !== 1 && d !== -1) break;
                    step = d;
                } else if (d !== step) break;
                previous = value;
                if (value > high) high = value;
            }
            const length = end - start + 1;
            const same = length === 1 || step === 0;
            // beats と同じ比べ方
            if (on && !(length !== on.length ? length > on.length : same !== on.same ? same : high > on.high)) continue;
            const value = length * 100 - (same ? 20 : 0) - high;
            if (value > bestValue) {
                bestValue = value;
                found = { start, count: length };
            }
        }
    }
    return found;
}

// 手札の上の数の置き場（札は全部で45枚）
const TOPS = new Int8Array(46);
const INSERTED = new Int8Array(46);

// ふつうの打ち方（つよいの読みの中でも使う）
function quickMove(r, random) {
    const seat = r.turn;
    const hand = r.hands[seat];
    const show = longestShow(hand, r.table);
    if (show) return { type: 'show', ...show };
    // 取る：入れたあとに、いちばん長い組ができる所
    let bestScore = -Infinity;
    let bestEnd = null, bestFlip = false, bestAt = 0;
    const n = hand.length;
    for (let i = 0; i < n; i++) TOPS[i] = topOf(hand[i]);
    for (const end of r.table.length > 1 ? ['left', 'right'] : ['left']) {
        for (const flip of [false, true]) {
            const value = topOf(takenCard(r.table, end, flip));
            // value を at に入れたあとの並び（at を1つ進めるたびに、2か所だけ直す）
            INSERTED[0] = value;
            for (let i = 0; i < n; i++) INSERTED[i + 1] = TOPS[i];
            for (let at = 0; at <= n; at++) {
                if (at > 0) {
                    INSERTED[at - 1] = TOPS[at - 1];
                    INSERTED[at] = value;
                }
                const score = longestAt(INSERTED, n + 1, at) * 10 + value * 0.3 + random() * 3;
                if (bestEnd === null || score > bestScore) {
                    bestScore = score;
                    bestEnd = end;
                    bestFlip = flip;
                    bestAt = at;
                }
            }
        }
    }
    return { type: 'scout', end: bestEnd, at: bestAt, flip: bestFlip, both: false };
}

// 上の数 value の札を at に入れたとき、その札を含むいちばん長い組の枚数（5枚ずつ前後まで。最小は1）
// tops は入れたあとの上の数の並び、length はその枚数
function longestAt(tops, length, at) {
    const last = Math.min(length, at + 5);
    let longest = 1;
    for (let from = Math.max(0, at - 4); from <= at; from++) {
        let step = 0;
        let to = from + 1;
        for (; to < last; to++) {
            const d = tops[to] - tops[to - 1];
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
