/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（相手の手札・山札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 1回に1つの操作を返す（クリブに出す・札を出す・次へ）
 * - easy（やさしい）：クリブに出す札も、出す札も、ほとんどでたらめ（ときどき、ふつうの選び方をする）
 * - normal（ふつう）：クリブには、手札4枚の点が最も高くなるように2枚を出す（クリブの得失は考えない）。
 *   ペギングは、その場で最も点が入る札を出す（同じなら、でたらめ）。ときどき（5%）考えずに出す
 * - 3人・4人：クリブに出すのは1枚。4人は、親が味方ならクリブを加点・相手なら減点にする。ペギングの返しは、次に出す人（味方なら加点）で見積もる
 * - strong（つよい）：クリブに出す2枚を、期待値で選ぶ。手札4枚は、まだ見えていないスターター（46枚）の平均の点で比べ、
 *   クリブは、親なら自分に入る点・親でなければ相手に入る点を、相手の2枚とスターターを見えていない札から引いた見本で見積もって足し引きする。
 *   ペギングは、その場の点から、相手が次に出して取れそうな点（見えていない札の確率から見積もる）を引いて選ぶ。
 *   2人は加えて、相手の手札の見本を60通り作り、ペギングの終わりまで読み切った点の差を足す
 * - 自分で数える遊び方：つよいは正しく数える。ふつうは15%、やさしいは40%で、内訳を1つ数え落とす
 * - ヒントにも strong の決め方を使う（選んだ強さに左右されない）
 */

import { DECK, COUNT_LIMIT, KEEP_SIZE, cardValue, pegPoints, scoreHand, sideOf } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { name: 'easy', crib: 'random', play: 'random', sensible: 0.15, miss: 0.4 },
    normal: { name: 'normal', crib: 'hand', play: 'greedy', blunder: 0.05, miss: 0.15 },
    strong: { name: 'strong', crib: 'expect', play: 'expect' },
    random: { name: 'random', crib: 'random', play: 'random', sensible: 0 }    // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.waiting().filter(seat => game.players[seat].isCPU);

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

// ヒント：おすすめの手（strong の決め方。操作する番でなければ null）
export function suggest(game, seat) {
    if (!game.waiting().includes(seat)) return null;
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    return decide(view, cpuRandom(game, seat), { ...PROFILES.strong });
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手を試す（必ず前に進める）
export function runCpuStep(game, seat, profile) {
    if (!game.waiting().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    if (game.counting()) return game.applyCommand(seat, { type: 'count', points: 0 });
    if (game.phase === 'show') return game.applyCommand(seat, { type: 'next' });
    const hand = game.players[seat].hand;
    if (game.phase === 'crib') return game.applyCommand(seat, { type: 'crib', cards: hand.slice(0, game.giveCount) });
    return game.applyCommand(seat, { type: 'play', card: hand.find(c => game.count + cardValue(c) <= COUNT_LIMIT) });
}

// ---- 決め方 ----

function decide(view, random, profile) {
    if (view.phase === 'crib') return { type: 'crib', cards: chooseCrib(view, random, profile) };
    if (view.phase === 'play') return { type: 'play', card: choosePlay(view, random, profile) };
    if (view.phase === 'show' && view.show.total === null) return { type: 'count', points: countShow(view.show, random, profile) };
    return { type: 'next' };
}

// ショウの申告。強さによって、内訳を1つ数え落とす
function countShow(show, random, profile) {
    const { items, total } = scoreHand(show.cards, show.starter, { crib: show.kind === 'crib' });
    if (items.length === 0 || random() >= (profile.miss ?? 0)) return total;
    return total - items[Math.floor(random() * items.length)].points;
}

const pick = (list, random) => list[Math.floor(random() * list.length)];

// 最も大きい値の候補から、でたらめに1つ（値が同じなら、先に見つけたものに偏らないように）
function best(candidates, score, random) {
    let top = -Infinity;
    let found = [];
    for (const c of candidates) {
        const s = score(c);
        if (s > top + 1e-9) {
            top = s;
            found = [c];
        } else if (Math.abs(s - top) <= 1e-9) found.push(c);
    }
    return pick(found, random);
}

// 6枚から2枚（3人・4人は5枚から1枚）を選ぶ組み合わせ（出す札と、残す4枚）
function discardOptions(hand) {
    if (hand.length === KEEP_SIZE + 1) return hand.map((card, i) => ({ give: [card], keep: hand.filter((_, k) => k !== i) }));
    const options = [];
    for (let i = 0; i < hand.length; i++) {
        for (let j = i + 1; j < hand.length; j++) {
            options.push({ give: [hand[i], hand[j]], keep: hand.filter((_, k) => k !== i && k !== j) });
        }
    }
    return options;
}

function chooseCrib(view, random, profile) {
    const options = discardOptions(view.hand);
    const level = profile.crib;
    if (level === 'random' && random() >= (profile.sensible ?? 0)) return pick(options, random).give;
    if (level === 'expect') {
        const dealer = sideOf(view.dealer, view.players.length) === sideOf(view.you, view.players.length);
        const rest = KEEP_SIZE - (view.hand.length - KEEP_SIZE); // クリブのうち、自分が出さない分
        const seen = new Set(view.hand);
        const starters = DECK.filter(c => !seen.has(c));
        // クリブは、相手の2枚とスターターを見えていない札から引いた見本（どの組み合わせにも同じ見本）で数える
        const samples = Array.from({ length: CRIB_SAMPLES }, () => sampleCards(starters, rest + 1, random));
        const value = ({ give, keep }) => {
            const hand = starters.reduce((sum, s) => sum + scoreHand(keep, s).total, 0) / starters.length;
            const crib = samples.reduce((sum, drawn) => sum + scoreHand([...give, ...drawn.slice(0, rest)], drawn[rest], { crib: true }).total, 0) / samples.length;
            return hand + (dealer ? 1 : -1) * crib;
        };
        return best(options, value, random).give;
    }
    return best(options, ({ keep }) => scoreHand(keep, null).total, random).give;
}

const CRIB_SAMPLES = 40;

// 重ならないように n 枚を引く
function sampleCards(cards, n, random) {
    const pool = [...cards];
    const drawn = [];
    for (let i = 0; i < n; i++) drawn.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
    return drawn;
}

function choosePlay(view, random, profile) {
    const legal = view.hand.filter(c => view.count + cardValue(c) <= COUNT_LIMIT);
    const sequence = view.sequence.map(s => s.card);
    const immediate = (card) => pegPoints([...sequence, card]).total;
    const level = profile.play;
    if (legal.length === 1) return legal[0];
    if (level === 'random' && random() >= (profile.sensible ?? 0)) return pick(legal, random);
    if (level === 'greedy') {
        if (random() < (profile.blunder ?? 0)) return pick(legal, random);
        return best(legal, immediate, random);
    }
    if (level === 'expect') {
        const old = expectedPlay(view, sequence, immediate);
        if (view.players.length !== 2) return best(legal, old, random);
        const look = lookAhead(view, random, legal);
        return best(legal, (card) => look(card) + old(card), random);
    }
    return best(legal, immediate, random);
}

// 見本の数（打ち切りは時間でなく数で）
const PEG_SAMPLES = 60;

// 2人のとき：相手の手札を、見えていない札から見本で配り直して、ペギングの終わりまで読み切る（自分の点 − 相手の点）
function lookAhead(view, random, legal) {
    const me = view.you;
    const foe = 1 - me;
    const known = new Set([...view.hand, ...view.myCrib, ...view.players.flatMap(p => p.played), view.starter]);
    let unseen = DECK.filter(c => !known.has(c));
    // 今の場で相手がゴーを言ったときの「残り」以下の札は、相手は持っていない
    let count = 0;
    let room = 0;
    view.sequence.forEach((s, i) => {
        count += cardValue(s.card);
        const next = view.sequence[i + 1];
        const skipped = s.seat === me && (next ? next.seat === me : true);
        if (skipped && count < COUNT_LIMIT) room = room ? Math.min(room, COUNT_LIMIT - count) : COUNT_LIMIT - count;
    });
    if (room) unseen = unseen.filter(c => cardValue(c) > room);
    const n = view.players[foe].count;
    const need = [view.target - view.players[0].score, view.target - view.players[1].score];
    const totals = new Map(legal.map(c => [c, 0]));
    for (let k = 0; k < PEG_SAMPLES; k++) {
        const hands = [];
        hands[me] = view.hand;
        hands[foe] = sampleCards(unseen, Math.min(n, unseen.length), random);
        const sequence = view.sequence.map(s => s.card);
        for (const card of legal) totals.set(card, totals.get(card) + afterCard(hands, sequence, view.count, me, card, need, me, -Infinity, Infinity));
    }
    return (card) => totals.get(card) / PEG_SAMPLES;
}

const WIN = 40;

// seat が card を出した値（seat から見た点の差）
function afterCard(hands, sequence, count, seat, card, need, me, alpha, beta) {
    const after = [...sequence, card];
    const total = count + cardValue(card);
    const gain = pegPoints(after).total;
    if (gain >= need[seat]) return WIN;
    const rest = [hands[0], hands[1]];
    rest[seat] = hands[seat].filter(c => c !== card);
    const left = [need[0], need[1]];
    left[seat] -= gain;
    const other = 1 - seat;
    const fits = (h, t) => h.some(c => t + cardValue(c) <= COUNT_LIMIT);
    if (total < COUNT_LIMIT) {
        if (fits(rest[other], total)) return gain - search(rest, after, total, other, left, me, gain - beta, gain - alpha);
        if (fits(rest[seat], total)) return gain + search(rest, after, total, seat, left, me, alpha - gain, beta - gain);
    }
    // 場が流れる（31 でなければ、最後に出した人に1点）
    const point = total === COUNT_LIMIT ? 0 : 1;
    if (point >= left[seat] && point > 0) return WIN;
    left[seat] -= point;
    const got = gain + point;
    if (rest[other].length > 0) return got - search(rest, [], 0, other, left, me, got - beta, got - alpha);
    if (rest[seat].length > 0) return got + search(rest, [], 0, seat, left, me, alpha - got, beta - got);
    return got;
}

function search(hands, sequence, count, seat, need, me, alpha, beta) {
    let top = -Infinity;
    for (const card of hands[seat]) {
        if (count + cardValue(card) > COUNT_LIMIT) continue;
        const v = afterCard(hands, sequence, count, seat, card, need, me, Math.max(alpha, top), beta);
        if (v > top) top = v;
        if (top >= beta) break;
    }
    return top;
}

// 見えていない札（ほかの人の手札・山札・クリブ）から、次の人が出して取れそうな点を見積もる。
// 見えていない札は、どれも同じ確率（次の人の残り枚数 / 見えていない札の数）で、相手の手札にあるとみなす
function expectedPlay(view, sequence, immediate) {
    const known = new Set([...view.hand, ...view.myCrib, ...view.players.flatMap(p => p.played)]);
    if (view.starter) known.add(view.starter);
    const unseen = DECK.filter(c => !known.has(c));
    const n = view.players.length;
    const opp = view.players.map((_, k) => view.players[(view.you + k + 1) % n]).find(p => p.id !== view.you && p.count > 0);
    const chance = opp && unseen.length > 0 ? Math.min(1, opp.count / unseen.length) : 0;
    const against = opp && sideOf(opp.id, n) === sideOf(view.you, n) ? -1 : 1; // 次が味方なら、返しは得になる
    return (card) => {
        const points = immediate(card);
        const after = [...sequence, card];
        const count = after.reduce((sum, c) => sum + cardValue(c), 0);
        let reply = 0;
        if (count < COUNT_LIMIT) {
            for (const c of unseen) {
                if (count + cardValue(c) > COUNT_LIMIT) continue;
                reply += chance * pegPoints([...after, c]).total;
            }
        }
        // 31になって場が流れるときは、相手の返しはない。出し切るときの1点（ラスト）は、残りの札が少ないほうへ寄せる
        const rest = view.hand.length - 1;
        return points - (count === COUNT_LIMIT ? 0 : against * reply) + (rest === 0 ? 0.6 : 0) + cardValue(card) * 0.02;
    };
}
