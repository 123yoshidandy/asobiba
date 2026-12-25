/**
 * CPU とヒント。使うのは、自分の手札と、全員に見えるもの（場・各席の枚数・上がり）だけ
 *
 * やさしい：出せる札からでたらめに選び、よくパスする。
 * ふつう：手をまとまりに分けて、弱いまとまりから出す（枚数や味方の様子は読まない）。味方の場にはかぶせない。爆弾は相手の残りが少ないときだけ。
 * つよい：順子なども含めて手を分け、出したあとの手が何回で出し切れるかを比べる。相手の残り枚数に合わせて形を選び、味方を助ける。
 */

import { createRandom } from './random.js';
import { createNormalizeLevel, CPU_LEVEL_LABELS } from './cpu-levels.js';
import { teamOf, partnerOf } from './game.js';
import { legalPlays, numberOf, valueOf, valueOfRank, isWild, suitOf, sortCards, SUITS } from './rules.js';

export const LEVELS = CPU_LEVEL_LABELS;
export const normalizeLevel = createNormalizeLevel();
export const PROFILES = { easy: { id: 'easy' }, normal: { id: 'normal' }, strong: { id: 'strong' } };

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

/**
 * 手札をまとまりに分ける。shapes が false なら、同じ数字のまとまりだけ
 * 返すのは [{ kind, key, size }]（kind: bomb・single・pair・triple・straight・tube・plate）
 */
export function splitHand(hand, level, shapes = true) {
    const counts = new Array(18).fill(0);
    const suits = SUITS.map(() => new Array(15).fill(0));
    let wild = 0;
    for (const card of hand) {
        if (isWild(card, level)) {
            wild++;
            continue;
        }
        const n = numberOf(card);
        counts[n]++;
        if (n <= 14) suits[SUITS.indexOf(suitOf(card))][n]++;
    }
    const groups = [];
    if (counts[16] === 2 && counts[17] === 2) {
        groups.push({ kind: 'bomb', key: 17, size: 4 });
        counts[16] = 0;
        counts[17] = 0;
    }
    const at = (i) => (i === 1 ? 14 : i);
    const value = (n) => (n >= 16 ? n : valueOfRank(n, level));
    if (shapes) {
        // 同じマークの続き（爆弾でない数字だけから）
        for (const suit of suits) {
            for (let start = 1; start <= 10; start++) {
                if ([0, 1, 2, 3, 4].every(i => suit[at(start + i)] > 0 && counts[at(start + i)] > 0 && counts[at(start + i)] < 4)) {
                    for (let i = 0; i < 5; i++) {
                        suit[at(start + i)]--;
                        counts[at(start + i)]--;
                    }
                    groups.push({ kind: 'bomb', key: start, size: 5 });
                }
            }
        }
    }
    for (let n = 2; n <= 14; n++) {
        if (counts[n] >= 4) {
            groups.push({ kind: 'bomb', key: value(n), size: counts[n] });
            counts[n] = 0;
        }
    }
    if (shapes) {
        const run = (kind, span, each, wanted) => {
            for (let start = 1; start + span - 1 <= 14; start++) {
                const numbers = Array.from({ length: span }, (_, i) => at(start + i));
                while (wanted(numbers)) {
                    numbers.forEach(n => { counts[n] -= each; });
                    groups.push({ kind, key: start, size: span * each });
                }
            }
        };
        // 半端な札が2枚以上減るときだけ順子にする
        run('straight', 5, 1, (ns) => ns.every(n => counts[n] > 0) && ns.filter(n => counts[n] === 1).length >= 3);
        run('tube', 3, 2, (ns) => ns.every(n => counts[n] === 2));
        run('plate', 2, 3, (ns) => ns.every(n => counts[n] === 3));
    }
    for (let n = 2; n <= 17; n++) {
        if (counts[n] === 3) groups.push({ kind: 'triple', key: value(n), size: 3 });
        else if (counts[n] === 2) groups.push({ kind: 'pair', key: value(n), size: 2 });
        else if (counts[n] === 1) groups.push({ kind: 'single', key: value(n), size: 1 });
    }
    // 万能札は、3枚を爆弾に、なければペアを3枚に、1枚をペアにする
    for (; wild > 0; wild--) {
        const target = ['triple', 'pair', 'single'].map(kind => groups.find(g => g.kind === kind && g.key < 16)).find(Boolean);
        if (!target) {
            groups.push({ kind: 'single', key: 15, size: 1 });
            continue;
        }
        target.size++;
        target.kind = target.size === 4 ? 'bomb' : target.size === 3 ? 'triple' : 'pair';
    }
    return groups;
}

// 小さいほど良い手：出し切るまでの回数のめやすから、主導権を取り返せる札の分を引く
export function handCost(groups) {
    let cost = 0;
    let triples = 0;
    let pairs = 0;
    for (const g of groups) {
        if (g.kind === 'bomb') {
            cost -= 0.6 + (g.size - 4) * 0.2;
            continue;
        }
        cost += 1;
        if (g.key >= 16) cost -= 0.8;
        else if (g.key === 15) cost -= 0.6;
        else if (g.key === 14) cost -= 0.35;
        else if (g.key >= 12) cost -= 0.15;
        else if (g.kind === 'single' || g.kind === 'pair') cost += (12 - g.key) * 0.025;
        if (g.kind === 'triple') triples++;
        if (g.kind === 'pair') pairs++;
    }
    return cost - Math.min(triples, pairs) * 0.9;
}

function situation(game, seat) {
    const counts = game.players.map(p => p.hand.length);
    const opponents = counts.filter((n, s) => teamOf(s) !== teamOf(seat) && n > 0);
    return {
        hand: game.players[seat].hand,
        level: game.level,
        field: game.field,
        friendField: Boolean(game.field) && teamOf(game.field.seat) === teamOf(seat) && game.field.seat !== seat,
        partnerCount: counts[partnerOf(seat)],
        opponents,
        minOpponent: opponents.length ? Math.min(...opponents) : 27
    };
}

const without = (hand, cards) => hand.filter(c => !cards.includes(c));
const pickOne = (list, random) => list[Math.floor(random() * list.length)];

function easyPlay(s, random) {
    const plays = legalPlays(s.hand, s.field, s.level);
    if (plays.length === 0) return null;
    const all = plays.find(p => p.cards.length === s.hand.length);
    if (all) return all;
    if (s.field) {
        if (random() < 0.45) return null;
        const small = plays.filter(p => p.power === 0);
        return small.length ? pickOne(small, random) : (random() < 0.2 ? pickOne(plays, random) : null);
    }
    const singles = plays.filter(p => p.kind === 'single' || p.kind === 'pair');
    return pickOne(random() < 0.85 && singles.length ? singles : plays, random);
}

function normalPlay(s, random) {
    const plays = legalPlays(s.hand, s.field, s.level);
    if (plays.length === 0) return null;
    const all = plays.find(p => p.cards.length === s.hand.length);
    if (all) return all;
    const groups = splitHand(s.hand, s.level);
    // まとまりを崩さない出し方（同じ形・強さ・枚数のまとまりがある）
    const intact = (p) => groups.some(g => g.kind === p.kind && g.key === p.key && g.size === p.size);
    if (!s.field) {
        const full = plays.filter(p => p.kind === 'full' && groups.some(g => g.kind === 'triple' && g.key === p.key) && p.key < 14);
        const whole = plays.filter(p => p.power === 0 && intact(p) && (p.key < 14 || groups.length <= 3));
        const list = full.length ? full : whole.length ? whole : plays;
        return [...list].sort((a, b) => a.key - b.key || b.size - a.size)[0];
    }
    if (s.friendField) return null;
    const follow = plays.filter(p => p.power === 0 && (intact(p) || (p.kind === 'full' && p.key < 15))).sort((a, b) => a.key - b.key);
    if (follow.length && random() < 0.93) return follow[0];
    if (s.minOpponent <= 8 || groups.length <= 3) {
        const bombs = plays.filter(p => p.power > 0).sort((a, b) => a.power - b.power || a.key - b.key);
        return bombs[0] ?? null;
    }
    return null;
}

function strongPlay(s) {
    const plays = legalPlays(s.hand, s.field, s.level);
    if (plays.length === 0) return null;
    const all = plays.find(p => p.cards.length === s.hand.length);
    if (all) return all;
    const now = handCost(splitHand(s.hand, s.level));
    const urgent = s.minOpponent <= 10;
    let best = null;
    let bestScore = Infinity;
    for (const p of plays) {
        const rest = without(s.hand, p.cards);
        const groups = splitHand(rest, s.level);
        const wilds = p.cards.filter(c => isWild(c, s.level)).length;
        let score = handCost(groups) + wilds * 0.5;
        // 残りが1回で出せるなら、強く出て取りにいく
        const closing = groups.length <= 1;
        if (p.power > 0) score += closing ? 0 : urgent ? 0.4 : 1.5 + (p.power > 5 ? 0.5 : 0);
        else score += (p.key / 17) * (s.field && urgent ? -0.3 : 0.9);
        if (!s.field) {
            score -= p.size * 0.03;
            // 相手が出し切れる枚数の形は、弱いと上がられる
            if (p.power === 0 && s.opponents.includes(p.size) && p.key < 14) score += 1.2 - p.key * 0.05;
            if (p.size === 1 && s.partnerCount === 1) score -= 1.5 - p.key * 0.08;
        }
        if (score < bestScore) {
            best = p;
            bestScore = score;
        }
    }
    if (!s.field) return best;
    if (s.friendField) {
        // 味方の場は、弱い札で自分の手が大きく進むときだけかぶせる
        const restGroups = splitHand(without(s.hand, best.cards), s.level).length;
        if (restGroups <= 1) return best;
        return best.power === 0 && best.key <= 11 && s.field.key <= 10 && bestScore < now - 0.6 && s.partnerCount > 4 ? best : null;
    }
    let threshold = now + 0.25;
    if (s.minOpponent <= 10) threshold += 0.6;
    if (s.minOpponent <= 5) threshold += 1.5;
    return bestScore <= threshold ? best : null;
}

function chooseReturn(game, seat, profile, random) {
    const list = game.returnable(seat);
    if (profile.id === 'easy') return pickOne(list, random);
    if (profile.id === 'normal') return list[list.length - 1];
    const hand = game.players[seat].hand;
    let best = list[0];
    let bestScore = Infinity;
    for (const card of sortCards(list, game.level)) {
        const score = handCost(splitHand(without(hand, [card]), game.level)) - valueOf(card, game.level) * -0.01;
        if (score < bestScore) {
            best = card;
            bestScore = score;
        }
    }
    return best;
}

export function chooseCommand(game, seat, profile = PROFILES.normal) {
    const random = createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 2654435761) ^ seat) >>> 0);
    if (game.phase === 'return') return { type: 'give', card: chooseReturn(game, seat, profile, random) };
    const s = situation(game, seat);
    const play = profile.id === 'easy' ? easyPlay(s, random) : profile.id === 'strong' ? strongPlay(s) : normalPlay(s, random);
    if (!play) return { type: 'pass' };
    return { type: 'play', cards: play.cards };
}

export function runCpuStep(game, seat = cpuActors(game)[0], profile) {
    if (seat === undefined || game.isOver()) return false;
    const chosen = profile ?? PROFILES[normalizeLevel(game.players[seat].cpuLevel ?? game.options.cpuLevel)];
    if (game.applyCommand(seat, chooseCommand(game, seat, chosen))) return true;
    // 念のため：打てなければ、パスか、いちばん弱い1枚
    if (game.field) return game.applyCommand(seat, { type: 'pass' });
    const hand = game.players[seat].hand;
    return game.applyCommand(seat, { type: 'play', cards: [hand[hand.length - 1]] });
}

export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCommand(game, seat, PROFILES.strong);
}
