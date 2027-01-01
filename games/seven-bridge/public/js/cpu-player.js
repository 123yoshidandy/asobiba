/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札・山札の並びはのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 1回に1つの操作を返す（組を出す・付ける・入れ替える・捨てる）。操作のたびに、今の手札から考え直す
 * - easy（やさしい）：山札から引き、出せる組をそのまま出して、あとは適当に捨てる。付け札や入れ替えはしない
 * - normal（ふつう）：出せる組を最大に出し、付け札もする（ジョーカーの入れ替えはしない）。捨てるのは、組を作りやすい札（同じ数字・同じマークで続く札）から遠い札。
 *   使える捨て札は取る。ジョーカーは持ち続けず、使えるときに使う。ときどき（15%）、考えずに捨てる
 * - strong（つよい）：見えていない札（山札・相手の手札）の中で、手札の待ちになる札が多く残る捨て方を選ぶ。
 *   場・捨て札に出た札と、相手が捨て札から取った札を数える。相手が欲しがりそうな札は捨てず、相手が上がりそうなら点の高い札から捨てる。
 *   ジョーカーは温存し、上がれるとき・相手が上がりそうなときだけ使う。場のジョーカーは、本物の札で取り返す
 * - ヒントにも strong の決め方を使う（選んだ強さに左右されない）
 */

import {
    DECK, isJoker, rankOf, suitOf, cardPoints, handPoints, isSeven,
    enumerateMelds, analyzeMeld, attachCards, swapJoker, cardUsable, usableTaken, bridgeAttach
} from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { greedy: false, attach: false, swap: false, takeDiscard: false, discard: 'random' },
    normal: { greedy: true, attach: true, swap: false, takeDiscard: true, discard: 'link', blunder: 0.15 },
    strong: { greedy: true, attach: true, swap: true, takeDiscard: true, discard: 'reading', keepJoker: true, pointWeight: 0.4, dangerWeight: 1 },
    random: { random: true }    // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

const MAX_TURN_ACTIONS = 24;   // 1回の番にする操作の数の上限（ぐるぐる回らないように）
const DANGER_COUNT = 3;        // だれかの手札がこの枚数以下なら、上がりを警戒する

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    return decide(view, cpuRandom(game, seat), profile);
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
    if (game.phase === 'draw') return game.applyCommand(seat, { type: 'draw', from: 'stock' });
    const hand = game.players[seat].hand;
    // 取った捨て札を先に使う手があれば、それを出す
    const must = game.mustUse;
    if (must && hand.includes(must)) {
        const meld = enumerateMelds(hand).find(m => m.includes(must));
        if (meld && game.applyCommand(seat, { type: 'meld', cards: meld })) return true;
        // 取った札まで続く付け札（先に付けると届く札）も含めて、付けられる札を付ける
        for (const card of hand.filter(c => !isJoker(c) || c === must)) {
            for (const m of game.melds) {
                if (swapJoker(m, card) && game.applyCommand(seat, { type: 'swap', card, meld: m.id })) return true;
                if (attachCards(m, [card]) && game.applyCommand(seat, { type: 'attach', cards: [card], meld: m.id })) return true;
            }
        }
    }
    return game.applyCommand(seat, { type: 'discard', card: hand.find(c => c !== must && !isJoker(c)) ?? hand[0] });
}

// ---- 決め方 ----

function decide(view, random, profile) {
    if (view.phase === 'draw') return { type: 'draw', from: chooseDraw(view, random, profile) };
    // ジョーカーで間を埋める形で取った札（抜けた人の代わりをするとき・ヒント）は、先にその形で付ける
    const bridge = view.bridged ? bridgeAttach(view.hand, view.melds, view.mustUse) : null;
    if (bridge) return { type: 'attach', ...bridge };
    return chooseMain(view, random, profile);
}

function chooseDraw(view, random, profile) {
    const top = view.discard.at(-1);
    if (profile.random) return top !== undefined && random() < 0.5 && cardUsable([...view.hand, top], view.melds, top) ? 'discard' : 'stock';
    if (profile.takeDiscard && top !== undefined && cardUsable([...view.hand, top], view.melds, top)) return 'discard';
    return 'stock';
}

// 出した組の価値：枚数を第一に、次に点（高い札を出すほどよい）。取った捨て札を使う組は最優先
const meldValue = (cards, must) => cards.length * 100 + handPoints(cards) + cards.filter(isSeven).length * 3 + (must && cards.includes(must) ? 10000 : 0);

// 手札から、重ならない組を選んで、出せる札が最も多い組み合わせを返す
export function bestPartition(hand, { must = null, allowJoker = true } = {}) {
    const melds = enumerateMelds(hand).filter(m => allowJoker || !m.some(isJoker));
    let best = { value: 0, melds: [] };
    const used = new Set();
    const chosen = [];
    const search = (from, value) => {
        if (value > best.value) best = { value, melds: [...chosen] };
        for (let i = from; i < melds.length; i++) {
            const m = melds[i];
            if (m.some(c => used.has(c))) continue;
            m.forEach(c => used.add(c));
            chosen.push(m);
            search(i + 1, value + meldValue(m, must));
            chosen.pop();
            m.forEach(c => used.delete(c));
        }
    };
    search(0, 0);
    return best;
}

const laidCount = (partition) => partition.melds.reduce((n, m) => n + m.length, 0);

// 場に付けられる札（と付け先）を探す。points の高い札から
function findAttach(view, hand, { allowJoker }) {
    const cards = [...hand].sort((a, b) => cardPoints(b) - cardPoints(a));
    for (const card of cards) {
        if (isJoker(card) && !allowJoker) continue;
        for (const meld of view.melds) {
            if (attachCards(meld, [card])) return { type: 'attach', cards: [card], meld: meld.id };
        }
    }
    return null;
}

function findSwap(view, hand) {
    for (const meld of view.melds) {
        for (const card of hand) {
            if (swapJoker(meld, card)) return { type: 'swap', card, meld: meld.id };
        }
    }
    return null;
}

function chooseMain(view, random, profile) {
    const hand = view.hand;
    const discardCard = () => ({ type: 'discard', card: pickDiscard(view, random, profile) });
    if (view.turnActions >= MAX_TURN_ACTIONS) return discardCard();
    if (profile.random) return randomMain(view, random);
    const opponents = view.players.filter(p => p.id !== view.you);
    const minOpp = Math.min(99, ...opponents.map(p => p.count));
    const danger = minOpp <= DANGER_COUNT || view.stockCount <= 3;

    if (profile.swap) {
        const swap = findSwap(view, hand);
        if (swap) return swap;
    }
    // 組を出す。ジョーカーを温存するなら、ジョーカーを使う組は、上がれるとき・相手が上がりそうなときだけ
    let partition = bestPartition(hand, { must: view.mustUse });
    if (profile.keepJoker && partition.melds.some(m => m.some(isJoker))) {
        const left = hand.length - laidCount(partition);
        const outNow = left <= 1 || (left <= 2 && findAttachAfter(view, hand, partition));
        if (!outNow && !danger) {
            // ジョーカーを使わない組だけにする（取った捨て札を使うためのジョーカーは、使う）
            const plain = bestPartition(hand, { must: view.mustUse, allowJoker: false });
            if (!view.mustUse || !hand.includes(view.mustUse) || plain.melds.some(m => m.includes(view.mustUse))) partition = plain;
        }
    }
    if (partition.melds.length > 0) {
        const first = partition.melds.find(m => view.mustUse && m.includes(view.mustUse)) ?? partition.melds[0];
        return { type: 'meld', cards: first };
    }
    if (!profile.greedy) return discardCard();
    // 付け札（ジョーカーは、温存するなら、残りがわずかなときだけ）
    if (profile.attach) {
        const allowJoker = profile.keepJoker ? hand.length <= 2 || danger : hand.length <= 3;
        const attach = findAttach(view, hand, { allowJoker });
        if (attach) return attach;
    }
    return discardCard();
}

// 出す組を出し切ったあと、残りを付け札で出し切れるか（ざっくり）
function findAttachAfter(view, hand, partition) {
    const used = new Set(partition.melds.flat());
    const rest = hand.filter(c => !used.has(c));
    return rest.length === 1 && view.melds.some(m => attachCards(m, rest));
}

// でたらめ：組が出せれば半分の確率で出し、あとは付け札・捨てる札をでたらめに選ぶ
function randomMain(view, random) {
    const hand = view.hand;
    const melds = enumerateMelds(hand);
    if (melds.length > 0 && random() < 0.5) return { type: 'meld', cards: melds[Math.floor(random() * melds.length)] };
    const must = view.mustUse;
    const choices = hand.filter(c => c !== must || !usableTaken(hand, view.melds, c, view.bridged));
    return { type: 'discard', card: choices.length > 0 ? choices[Math.floor(random() * choices.length)] : hand[0] };
}

// ---- 捨てる札 ----

// 取った捨て札が、まだ使えるうちは捨てられない（使えなくなったら捨ててよい）
function discardable(view) {
    const hand = view.hand;
    const must = view.mustUse;
    const blocked = must && hand.includes(must) && usableTaken(hand, view.melds, must, view.bridged);
    return blocked ? [] : hand;
}

function pickDiscard(view, random, profile) {
    const hand = view.hand;
    let choices = discardable(view);
    if (choices.length === 0) choices = hand; // 断られたら、runCpuStep が別の手を試す
    if (profile.discard === 'random') return choices[Math.floor(random() * choices.length)];
    // ジョーカーは、ほかに捨てる札があるかぎり捨てない
    const plain = choices.filter(c => !isJoker(c));
    const pool = plain.length > 0 ? plain : choices;
    // ふつうは、ときどき（blunder の確率で）考えずに捨てる
    if (random() < (profile.blunder ?? 0)) return pool[Math.floor(random() * pool.length)];
    if (profile.discard === 'link') return byLink(pool, hand);
    return byReading(view, pool, hand, profile);
}

// 2枚の札のつながり：同じ数字、同じマークで続く
export function linkScore(a, b) {
    if (isJoker(a) || isJoker(b)) return 0;
    if (rankOf(a) === rankOf(b)) return 3;
    if (suitOf(a) !== suitOf(b)) return 0;
    const d = Math.abs(rankOf(a) - rankOf(b));
    const aceD = rankOf(a) === 1 ? 14 - rankOf(b) : rankOf(b) === 1 ? 14 - rankOf(a) : 99; // A は K の次（14）にもなる
    const gap = Math.min(d, aceD);
    return gap === 1 ? 3 : gap === 2 ? 1.5 : 0;
}

// ふつう：ほかの札とのつながりが一番少ない札（同じなら点の高い札）
function byLink(pool, hand) {
    let best = null;
    for (const card of pool) {
        const link = hand.reduce((sum, other) => (other === card ? sum : sum + linkScore(card, other)), 0);
        const key = link * 100 - cardPoints(card);
        if (!best || key < best.key) best = { card, key };
    }
    return best.card;
}

// hand を、場の組 melds に、出せるだけ出したとき、残る札の数（組を作り、残りは付け札にする。最後の1枚は捨てて上がる）
export function leftoverAfterLaying(hand, melds) {
    const partition = bestPartition(hand);
    const used = new Set(partition.melds.flat());
    let rest = hand.filter(c => !used.has(c));
    const table = [...melds, ...partition.melds.map(cards => analyzeMeld(cards))];
    for (let progress = rest.length > 0; progress;) {
        progress = false;
        for (const card of rest) {
            const i = table.findIndex(m => attachCards(m, [card]));
            if (i < 0) continue;
            table[i] = attachCards(table[i], [card]);
            rest = rest.filter(c => c !== card);
            progress = true;
            break;
        }
    }
    return rest.length;
}

// つよい：捨てたあとの手札で、次の番に上がれる札（上がり牌）と、組が進む札（待ち）が多く、点が低くなる捨て方
function byReading(view, pool, hand, profile) {
    const seen = new Set([...hand, ...view.discard, ...view.melds.flatMap(m => m.cards)]);
    const opponents = view.players.filter(p => p.id !== view.you);
    // 相手が持っている（捨て札から取って、まだ使っていない）札は、山札からは引けない
    opponents.forEach(p => p.known.forEach(c => seen.add(c)));
    const unseen = DECK.filter(c => !seen.has(c));
    const minOpp = Math.min(99, ...opponents.map(p => p.count));
    const pointWeight = minOpp <= DANGER_COUNT ? (profile.dangerWeight ?? 0.7) : (profile.pointWeight ?? 0.15);
    let best = null;
    for (const card of pool) {
        const rest = hand.filter(c => c !== card);
        let outs = 0;
        let winning = 0;
        for (const u of unseen) {
            const next = [...rest, u];
            if (!enumerateMelds(next).some(m => m.includes(u)) && !view.melds.some(m => attachCards(m, [u]) || swapJoker(m, u))) continue;
            outs++;
            if (leftoverAfterLaying(next, view.melds) <= 1) winning++;
        }
        let score = handPoints(rest) * pointWeight - outs - winning * 4;
        // 相手が捨て札から取った札とつながる札は、相手に取られやすい
        for (const p of opponents) {
            if (p.known.some(k => linkScore(card, k) >= 1.5)) score += 3 + (p.count <= DANGER_COUNT ? 2 : 0);
        }
        // 相手がすでに捨てた札の近くは、相手が要らない所なので、少し安全
        if (opponents.some(p => p.thrown.some(t => linkScore(card, t) >= 3))) score -= 0.5;
        // 場の組に付けられる札は、相手がすぐ使える
        if (view.melds.some(m => attachCards(m, [card]) || swapJoker(m, card))) score += 6;
        if (!best || score < best.score) best = { card, score };
    }
    return best.card;
}

// ヒント：人が操作する番に、CPU（つよい）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
