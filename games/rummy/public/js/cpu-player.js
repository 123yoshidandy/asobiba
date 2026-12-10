/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札・山札の並びはのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 1回に1つの操作を返す（引く・出す・足す・捨てる）。操作のたびに手札から考え直す
 * - easy（やさしい）：山札から引き、出来た組も半分ほどしか出さない。場の組に足さない。捨てるのは、組に入らない札から適当に（ときどき点の高い札）
 * - normal（ふつう）：出来た組は出し、足せる札は足す。捨て札は、組になる（足せる）ときだけ取る。捨てるのは、点が高くて、組になりにくい札。ときどき（15%）考えずに捨てる
 * - strong（つよい）：見えていない札（山札とほかの人の手札）から、捨てたあとに1枚引いたときの手札の点が最も少なくなる札を捨てる（1手先を読む）。
 *   ほかの人が捨て札から取った札から、その人の組を読んで、組になりそうな札を捨てない。
 *   捨て札は、山札から引くより見込みがよいときに取る。
 *   出来た組は、場に出すとほかの人に札を足す先を与えるので、上がれるとき・ほかの人の手札が少ないとき・山札が少ないときまで手に持つ
 * - ヒントにも strong の決め方を使う（選んだ強さに左右されない。ただし、組は手に持たず、出せるときに出す手を勧める）
 */

import { DECK, rankOf, suitOf, cardPoints, handPoints, bestArrangement, canLayoff, layoffInto, meldShape } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';

export const PROFILES = {
    easy: { name: 'easy', takeDiscard: 'meld', meldRate: 0.5, layoff: false, discard: 'random' },
    normal: { name: 'normal', takeDiscard: 'used', meldRate: 1, layoff: true, discard: 'link', blunder: 0.15 },
    strong: { name: 'strong', takeDiscard: 'expect', meldRate: 1, hold: true, layoff: true, discard: 'reading' },
    random: { name: 'random', random: true }    // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export function normalizeLevel(id) {
    if (id === 'easy' || id === 'practice' || id === 'novice') return 'easy';
    if (id === 'strong' || id === 'hard' || id === 'expert' || id === 'master') return 'strong';
    return 'normal';
}

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logs.length, events: false });
    return decide(view, cpuRandom(game, seat), profile);
}

// ヒント：おすすめの手（strong の決め方。操作する番でなければ null）
export function suggest(game, seat) {
    if (!game.actors().includes(seat)) return null;
    const view = createGameView(game, seat, { since: game.logs.length, events: false });
    return decide(view, cpuRandom(game, seat), { ...PROFILES.strong, hold: false });   // 組は、持たずに出す手を勧める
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
    return game.applyCommand(seat, { type: 'discard', card: hand.find(c => c !== game.taken) ?? hand[0] });
}

// ---- 決め方 ----

function decide(view, random, profile) {
    return view.phase === 'draw' ? chooseDraw(view, random, profile) : choosePlay(view, random, profile);
}

const opponents = (view) => view.players.filter(p => p.id !== view.you);

// 手札から出せるものを出し切ったときの形：{ melds: 出せる組、layoffs: 足せる札、loose: 残る札、points: 残る札の点 }
// 足す先は、場の組と、いま出す組（出した順に足していく）。実際に操作するときは、出した後の場から組み直す
function plan(hand, table) {
    const arranged = bestArrangement(hand);
    const melds = structuredClone(table);
    arranged.melds.forEach((cards, i) => melds.push({ id: `n${i}`, ...meldShape(cards) }));
    let loose = arranged.deadwood;
    const layoffs = [];
    for (let again = true; again;) {
        again = false;
        for (const card of loose) {
            const meld = melds.find(m => canLayoff(m, card));
            if (!meld) continue;
            Object.assign(meld, layoffInto(meld, card));
            layoffs.push({ card, meld: meld.id });
            loose = loose.filter(c => c !== card);
            again = true;
            break;
        }
    }
    return { melds: arranged.melds, layoffs, loose, points: handPoints(loose) };
}

// 見えている札（自分の手札・捨て札・場の組・ほかの人が取って持っている札）
function unavailable(view) {
    const seen = new Set([...view.hand, ...view.discard]);
    view.table.forEach(m => m.cards.forEach(c => seen.add(c)));
    opponents(view).forEach(p => p.known.forEach(c => seen.add(c)));
    return seen;
}

function unseenCards(view) {
    const used = unavailable(view);
    return DECK.filter(c => !used.has(c));
}

// 1枚足した手札で、いちばん点の高い余り札を捨てたときの、残る札の点（速く見積もる）
function quickAfter(hand, table) {
    const { loose, points } = plan(hand, table);
    return loose.length === 0 ? 0 : points - Math.max(...loose.map(cardPoints));
}

// ---- 引く ----

function chooseDraw(view, random, profile) {
    const top = view.discard.at(-1);
    const stock = { type: 'draw', from: 'stock' };
    const discard = { type: 'draw', from: 'discard' };
    if (view.stockCount === 0) return discard;
    if (top === undefined) return stock;
    if (profile.random) return random() < 0.5 ? discard : stock;
    return takesDiscard(view, top, random, profile) ? discard : stock;
}

function takesDiscard(view, top, random, profile) {
    const after = plan([...view.hand, top], view.table);
    const used = !after.loose.includes(top);
    if (profile.takeDiscard === 'meld') return used && random() < 0.5;
    if (profile.takeDiscard === 'used') return used;
    // strong：山札から引いたときの見込み（見えていない札の平均）と比べる。取ると札を知られる分も引く
    const unseen = unseenCards(view);
    const expected = unseen.reduce((sum, c) => sum + quickAfter([...view.hand, c], view.table), 0) / Math.max(1, unseen.length);
    const reveals = used ? 0 : 0.9;
    return quickAfter([...view.hand, top], view.table) + reveals <= expected - 0.4;
}

// ---- 出す・足す・捨てる ----

function choosePlay(view, random, profile) {
    const allowed = view.hand.filter(c => c !== view.taken || view.hand.length === 1);
    if (profile.random) return playAtRandom(view, random, allowed);
    // ① 出せる組があれば出す（大きい組から）
    const arranged = bestArrangement(view.hand);
    if (arranged.melds.length > 0 && wantsMeld(view, random, profile)) {
        return { type: 'meld', cards: [...arranged.melds].sort((a, b) => b.length - a.length)[0] };
    }
    // ② 足せる札があれば足す（点の高い札から）
    if (profile.layoff) {
        const moves = [...view.hand].sort((a, b) => cardPoints(b) - cardPoints(a))
            .flatMap(card => view.table.filter(m => canLayoff(m, card)).map(m => ({ card, meld: m.id })));
        if (moves.length > 0) return { type: 'layoff', card: moves[0].card, meld: moves[0].meld };
    }
    // ③ 捨てる
    return { type: 'discard', card: pickDiscard(view, allowed, random, profile) };
}

// 出来た組を、いま場に出すか。つよいは、場に出すと、ほかの人に札を足す先を与えるので、上がれるときか、ほかの人の手札が少ないときまで手に持つ
function wantsMeld(view, random, profile) {
    if (!profile.hold) return random() < profile.meldRate;
    const left = plan(view.hand, view.table).loose.length;
    const closing = Math.min(...opponents(view).map(p => p.count)) <= (view.players.length > 2 ? 2 : 4);
    return left <= 1 || closing || view.stockCount <= 6;
}

function playAtRandom(view, random, allowed) {
    const arranged = bestArrangement(view.hand);
    if (arranged.melds.length > 0 && random() < 0.4) return { type: 'meld', cards: arranged.melds[0] };
    const moves = view.hand.flatMap(card => view.table.filter(m => canLayoff(m, card)).map(m => ({ card, meld: m.id })));
    if (moves.length > 0 && random() < 0.4) return { type: 'layoff', ...moves[Math.floor(random() * moves.length)] };
    return { type: 'discard', card: allowed[Math.floor(random() * allowed.length)] };
}

// 札のつながり（組になりそうな相手）の数：同じ数字・同じマークで近い数字の札
function links(card, hand) {
    let n = 0;
    for (const c of hand) {
        if (c === card) continue;
        if (rankOf(c) === rankOf(card)) n += 1;
        else if (suitOf(c) === suitOf(card)) {
            const gap = Math.abs(rankOf(c) - rankOf(card));
            n += gap === 1 ? 1 : gap === 2 ? 0.5 : 0;
        }
    }
    return n;
}

// 待ちの札の数（余り札どうしの組になる見込み）：見えていない札で、組を完成させられる札の数
function outs(hand, table, gone) {
    const { loose } = plan(hand, table);
    const wanted = new Set();
    const need = (rank, suit) => {
        const card = DECK.find(c => rankOf(c) === (rank === 14 ? 1 : rank) && suitOf(c) === suit);
        if (rank >= 1 && rank <= 14 && card && !gone.has(card) && !hand.includes(card)) wanted.add(card);
    };
    for (let i = 0; i < loose.length; i++) {
        for (let j = i + 1; j < loose.length; j++) {
            const a = loose[i];
            const b = loose[j];
            if (rankOf(a) === rankOf(b)) {
                SUITS_ALL.filter(s => s !== suitOf(a) && s !== suitOf(b)).forEach(s => need(rankOf(a), s));
            } else if (suitOf(a) === suitOf(b)) {
                const [lo, hi] = [rankOf(a), rankOf(b)].sort((x, y) => x - y);
                if (hi - lo === 1) {
                    need(lo - 1, suitOf(a));
                    need(hi + 1, suitOf(a));
                } else if (hi - lo === 2) need(lo + 1, suitOf(a));
            }
        }
    }
    return wanted.size;
}

const SUITS_ALL = ['S', 'H', 'D', 'C'];

// ほかの人が組にしそうな札を、捨てたときの危なさ（その人が捨て札から取った札・捨てた札から読む）
function danger(view, card) {
    let d = 0;
    for (const opp of opponents(view)) {
        for (const k of opp.known) {
            if (rankOf(k) === rankOf(card)) d += 2.5;
            else if (suitOf(k) === suitOf(card)) {
                const gap = Math.abs(rankOf(k) - rankOf(card));
                d += gap === 1 ? 2 : gap === 2 ? 0.8 : 0;
            }
        }
        // その人が捨てた札の近くは、その人が欲しがっていない
        for (const t of opp.thrown) {
            if (rankOf(t) === rankOf(card)) d -= 1;
            else if (suitOf(t) === suitOf(card) && Math.abs(rankOf(t) - rankOf(card)) <= 1) d -= 0.7;
        }
    }
    return Math.max(0, d);
}

function pickDiscard(view, allowed, random, profile) {
    const { loose } = plan(view.hand, view.table);
    const pool = allowed.filter(c => loose.includes(c));
    const options = pool.length > 0 ? pool : allowed;
    if (profile.discard === 'random') {
        if (random() < 0.2) return [...options].sort((a, b) => cardPoints(b) - cardPoints(a))[0];
        return options[Math.floor(random() * options.length)];
    }
    if (profile.blunder && random() < profile.blunder) return allowed[Math.floor(random() * allowed.length)];
    const gone = unavailable(view);
    const unseen = unseenCards(view);
    const scored = options.map(card => {
        const rest = view.hand.filter(c => c !== card);
        let value = cardPoints(card) - 3 * links(card, view.hand);
        if (profile.discard === 'reading') {
            // 1手先を読む：捨てたあとに、見えていない札を1枚引いたとき、残る札の点の平均がいちばん少なくなる札を捨てる
            const expected = unseen.reduce((sum, c) => sum + quickAfter([...rest, c], view.table), 0) / Math.max(1, unseen.length);
            // ほかの人の手札が少ないときは、上がられる前に、点の高い札から減らす
            const closing = Math.min(...opponents(view).map(p => p.count)) <= 3;
            value = -expected + (closing ? 1.2 : 0.2) * cardPoints(card) - 0.6 * danger(view, card);
        }
        return { card, value };
    });
    scored.sort((a, b) => b.value - a.value || cardPoints(b.card) - cardPoints(a.card));
    return scored[0].card;
}
