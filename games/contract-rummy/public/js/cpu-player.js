/**
 * CPU とヒント。その席から見えるもの（自分の手札・場の組・捨て札・ほかの人の枚数と、捨て札から取った札）だけで考える
 * - やさしい：出せる組や足せる札を見落とし、でたらめに捨てることがある。買わない
 * - ふつう：課題にいちばん近い形を残して捨てる
 * - つよい：そろう札の残り枚数と失点の危険も見て選び、必要なときに買う。課題を出したあとは、次の人が取りそうな札を避けて捨てる。
 *   2人のときは、課題を出す前も避ける（3人・4人では、避けずに自分の手を優先するほうが勝てた）
 * - ヒントは、人数によらず、課題を出す前も避ける
 * 迷いの乱数は、シード・手数・席から作る（ゲームの乱数は使わない）
 */

import { createRandom } from './random.js';
import { CPU_LEVELS, CPU_LEVEL_LABELS, createNormalizeLevel } from './cpu-levels.js';
import { analyze, findContracts } from './contract.js';
import { SUITS, RANK_CHARS, isJoker, rankOf, cardPoints, jokerCount, layoffEnds, swapPlan } from './rules.js';

export const LEVELS = Object.fromEntries(CPU_LEVELS.map(id => [id, CPU_LEVEL_LABELS[id]]));
export const normalizeLevel = createNormalizeLevel();
// ownFirst：3人以上で、課題を出す前の捨て札は、次の人を気にせず自分の手を優先する。hint はヒントの決め方（選べる強さではない）
export const PROFILES = { easy: { id: 'easy' }, normal: { id: 'normal' }, strong: { id: 'strong', ownFirst: true }, hint: { id: 'strong' } };

const rngFor = (game, seat) => createRandom((game.options.seed ^ (game.commands.length * 2654435761) ^ ((seat + 1) * 40503)) >>> 0);

export function cpuActors(game) {
    const seat = game.actor();
    return seat !== null && game.players[seat].isCPU ? [seat] : [];
}

// まだ見えていない札の枚数
function unseenCounts(game, seat) {
    const seen = new Map();
    const add = (card) => {
        const key = isJoker(card) ? 'X' : card.slice(0, 2);
        seen.set(key, (seen.get(key) ?? 0) + 1);
    };
    game.players[seat].hand.forEach(add);
    game.players.forEach((p, i) => { if (i !== seat) p.known.forEach(add); });
    game.table.forEach(m => m.cards.forEach(add));
    game.discard.forEach(add);
    return (key) => Math.max(0, (key === 'X' ? jokerCount(game.players.length) : 2) - (seen.get(key) ?? 0));
}

// 札どうしのつながり（同じ数・同じマークの近い数）
function links(card, hand) {
    if (isJoker(card)) return 20;
    let score = 0;
    for (const other of hand) {
        if (other === card || isJoker(other) || other.slice(0, 2) === card.slice(0, 2)) continue;
        if (other[0] === card[0]) score += 3;
        else if (other[1] === card[1]) {
            const gap = Math.abs(rankOf(other) - rankOf(card));
            const d = Math.min(gap, 13 - gap);
            if (d === 1) score += 2;
            else if (d === 2) score += 1;
        }
    }
    return score;
}

// 手札の良さ。strong は、そろう札がまだ何枚残っているかも見る
function handValue(game, seat, hand, strong, unseen) {
    const a = analyze(hand, game.round);
    const used = [...a.used];
    let loose = 0;
    let points = 0;
    for (const card of hand) {
        if (isJoker(card)) continue;
        const i = used.indexOf(card.slice(0, 2));
        if (i >= 0) used.splice(i, 1);
        else {
            loose += links(card, hand);
            points += cardPoints(card);
        }
    }
    const jokers = hand.filter(isJoker).length;
    let value = -a.miss * 1000 + jokers * 300 + loose;
    if (strong) {
        let outs = a.miss > 0 ? unseen('X') * 2 : 0;
        for (const key of a.wanted) outs += unseen(key);
        // 先に出した人がいたら、残った札の点を重く見る
        const danger = game.players.some((p, i) => i !== seat && p.down);
        value += outs * 12 - points * (danger ? 6 : 1);
    }
    return { value, miss: a.miss };
}

// 次の人が捨て札から取りに来そうな札（その人が前に取った札の仲間）
function feeds(game, seat, card) {
    const next = game.players[(seat + 1) % game.players.length];
    if (next.down) return false;
    return next.known.some(k => !isJoker(k) && (k[0] === card[0] || (k[1] === card[1] && Math.abs(rankOf(k) - rankOf(card)) <= 1)));
}

const unique = (cards) => [...new Map(cards.map(c => [isJoker(c) ? c : c.slice(0, 2), c])).values()];
const byPoints = (cards) => [...cards].sort((a, b) => cardPoints(b) - cardPoints(a) || (a < b ? -1 : 1));

function bestDiscard(game, seat, hand, level, ownFirst) {
    const naturals = unique(hand.filter(c => !isJoker(c)));
    if (naturals.length === 0) return { card: hand[0], value: 0, miss: 9 };
    const unseen = unseenCounts(game, seat);
    const guard = level === 'strong' && !(ownFirst && game.players.length > 2);
    let best = null;
    for (const card of naturals) {
        const rest = [...hand];
        rest.splice(rest.indexOf(card), 1);
        const { value, miss } = handValue(game, seat, rest, level === 'strong', unseen);
        const score = value - (guard && feeds(game, seat, card) ? 15 : 0) + cardPoints(card) * 0.1;
        if (!best || score > best.score) best = { card, value, miss, score };
    }
    return best;
}

function drawChoice(game, seat, level, rng, ownFirst) {
    const stock = { type: 'draw', from: 'stock' };
    const top = game.discard.at(-1);
    if (top === undefined) return stock;
    const player = game.players[seat];
    const take = { type: 'draw', from: 'discard' };
    if (player.down) return game.canAdd(seat) && game.table.some(m => layoffEnds(m, top).length > 0) ? take : stock;
    if (level === 'easy') return isJoker(top) || (links(top, player.hand) >= 6 && rng() < 0.35) ? take : stock;
    if (isJoker(top)) return take;
    const before = analyze(player.hand, game.round);
    const after = bestDiscard(game, seat, [...player.hand, top], level, ownFirst);
    if (after.card.slice(0, 2) === top.slice(0, 2)) return stock;
    if (after.miss < before.miss) return take;
    if (level === 'strong' && after.miss === before.miss) {
        const now = handValue(game, seat, player.hand, true, unseenCounts(game, seat)).value;
        if (after.value > now + 90) return take;
    }
    return stock;
}

function buyChoice(game, seat, level) {
    const pass = { type: 'pass' };
    if (level === 'easy') return pass;
    const player = game.players[seat];
    const top = game.discard.at(-1);
    const before = analyze(player.hand, game.round).miss;
    const after = analyze([...player.hand, top], game.round).miss;
    if (after >= before) return pass;
    if (level === 'normal') return after === 0 ? { type: 'buy' } : pass;
    const danger = game.players.some((p, i) => i !== seat && p.down && p.count <= 5);
    return after === 0 || (!danger && after <= 1) ? { type: 'buy' } : pass;
}

function playChoice(game, seat, level, rng, ownFirst) {
    const player = game.players[seat];
    const hand = player.hand;
    // やさしいは、出せる組や足せる札を、ときどき見落とす
    const sees = level !== 'easy' || rng() < 0.45;
    if (!player.down && sees) {
        const [groups] = findContracts(hand, game.round, { limit: 1 });
        if (groups) return { type: 'meld', melds: groups };
    }
    if (game.canAdd(seat) && sees) {
        if (level !== 'easy') {
            for (const card of hand) {
                for (const meld of game.table) {
                    if (swapPlan(game.table, meld.id, card)) return { type: 'swap', card, meld: meld.id };
                }
            }
        }
        // ジョーカーは、ほかに足せる札がなくなってから足す
        for (const card of [...byPoints(hand.filter(c => !isJoker(c))), ...hand.filter(isJoker)]) {
            const meld = game.table.find(m => layoffEnds(m, card).length > 0);
            if (meld) return { type: 'layoff', card, meld: meld.id };
        }
    }
    const naturals = hand.filter(c => !isJoker(c));
    if (naturals.length === 0) return { type: 'discard', card: hand[0] };
    if (player.down) {
        if (level === 'easy' && rng() < 0.5) return { type: 'discard', card: naturals[Math.floor(rng() * naturals.length)] };
        const safe = level === 'strong' ? naturals.filter(c => !feeds(game, seat, c)) : naturals;
        return { type: 'discard', card: byPoints(safe.length > 0 ? safe : naturals)[0] };
    }
    if (level === 'easy') {
        if (rng() < 0.45) return { type: 'discard', card: naturals[Math.floor(rng() * naturals.length)] };
        return { type: 'discard', card: [...naturals].sort((a, b) => links(a, hand) - links(b, hand))[0] };
    }
    return { type: 'discard', card: bestDiscard(game, seat, hand, level, ownFirst).card };
}

export function chooseCommand(game, seat, profile) {
    const level = profile?.id ?? 'normal';
    const rng = rngFor(game, seat);
    if (game.phase === 'buy') return buyChoice(game, seat, level);
    const ownFirst = !!profile?.ownFirst;
    if (game.phase === 'draw') return drawChoice(game, seat, level, rng, ownFirst);
    return playChoice(game, seat, level, rng, ownFirst);
}

// CPU を1操作すすめる。断られたら、必ず通る操作にする
export function runCpuStep(game, seat, profile) {
    if (game.applyCommand(seat, chooseCommand(game, seat, profile))) return true;
    if (game.phase === 'buy') return game.applyCommand(seat, { type: 'pass' });
    if (game.phase === 'draw') return game.applyCommand(seat, { type: 'draw', from: 'stock' }) || game.applyCommand(seat, { type: 'draw', from: 'discard' });
    return game.players[seat].hand.some(card => game.applyCommand(seat, { type: 'discard', card }));
}

export function suggest(game, seat) {
    if (game.actor() !== seat) return null;
    return chooseCommand(game, seat, PROFILES.hint);
}
