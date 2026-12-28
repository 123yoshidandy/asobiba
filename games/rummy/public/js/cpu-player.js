/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札・山札の並びはのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 1回に1つの操作を返す（引く・出す・足す・捨てる）。操作のたびに手札から考え直す
 * - easy（やさしい）：山札から引き、出来た組も半分ほどしか出さない。場の組に足さない。捨てるのは、組に入らない札から適当に（ときどき点の高い札）
 * - normal（ふつう）：出来た組は出し、足せる札は足す。捨て札は、組になる（足せる）ときだけ取る。捨てるのは、点が高くて、組になりにくい札。ときどき（15%）考えずに捨てる
 * - strong（つよい）：見えていない札（山札とほかの人の手札）から、捨てたあとに1枚引いたときの手札の点が最も少なくなる札を捨てる（1手先を読む）。
 *   組の種になる札（同じ数字・同じマークの近い札）は残し、残りの札の待ち札が多い形にする。
 *   ほかの人が捨て札から取った札から、その人の組を読んで、組になりそうな札を捨てない。
 *   捨て札は、山札から引くより見込みがよいときに取る。
 *   出来た組は、場に出すとほかの人に札を足す先を与えるので、上がれるとき・ほかの人の手札が少ないとき・山札が少ないときまで手に持つ
 * - ラミー500（view.rummy500）は、置いた札が点になるので、決め方を分ける（chooseDraw500・choosePlay500）
 * - ヒントにも strong の決め方を使う（選んだ強さに左右されない。ただし、組は手に持たず、出せるときに出す手を勧める）
 */

import { DECK, rankOf, suitOf, cardPoints, handPoints, bestArrangement, canLayoff, layoffInto, meldShape, findMelds, takeableCards, points500, handPoints500 } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { name: 'easy', takeDiscard: 'meld', meldRate: 0.5, layoff: false, discard: 'random' },
    normal: { name: 'normal', takeDiscard: 'used', meldRate: 1, layoff: true, discard: 'link', blunder: 0.15 },
    strong: { name: 'strong', takeDiscard: 'expect', meldRate: 1, hold: true, layoff: true, discard: 'reading', linkWeight: 5, outWeight: 1 },
    random: { name: 'random', random: true }    // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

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

// ヒント：おすすめの手（strong の決め方。操作する番でなければ null）
export function suggest(game, seat) {
    if (!game.actors().includes(seat)) return null;
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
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
    if (game.phase === 'draw') return game.applyCommand(seat, { type: 'draw', from: game.stock.length > 0 ? 'stock' : 'pass' });
    const hand = game.players[seat].hand;
    return game.applyCommand(seat, { type: 'discard', card: hand.find(c => c !== game.taken) ?? hand[0] });
}

// ---- 決め方 ----

function decide(view, random, profile) {
    if (view.rummy500) return view.phase === 'draw' ? chooseDraw500(view, random, profile) : choosePlay500(view, random, profile);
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

// ---- ラミー500 ----

// 手札の値打ち：出せる組と足せる札の点から、残る札の点を引く（残る札は、組の見込みがあるので軽く数える）
function worth500(hand, table) {
    const arranged = bestArrangement(hand, true);
    const melds = structuredClone(table);
    arranged.melds.forEach((cards, i) => melds.push({ id: `n${i}`, ...meldShape(cards) }));
    let loose = arranged.deadwood;
    let gain = arranged.melds.reduce((sum, cards) => sum + handPoints500(cards), 0);
    for (let again = true; again;) {
        again = false;
        for (const card of loose) {
            const meld = melds.find(m => canLayoff(m, card));
            if (!meld) continue;
            Object.assign(meld, layoffInto(meld, card));
            gain += points500(card);
            loose = loose.filter(c => c !== card);
            again = true;
            break;
        }
    }
    return gain - 0.6 * handPoints500(loose);
}

function chooseDraw500(view, random, profile) {
    const stock = { type: 'draw', from: 'stock' };
    const end = view.stockCount > 0 ? stock : { type: 'draw', from: 'pass' };
    const pile = view.discard;
    const take = (card) => ({ type: 'draw', from: 'discard', card });
    const cards = takeableCards(pile, view.hand, view.table, view.stockCount);
    if (profile.random) return cards.length > 0 && random() < 0.4 ? take(cards[Math.floor(random() * cards.length)]) : end;
    const top = pile.at(-1);
    if (profile.takeDiscard === 'meld') {
        return cards.includes(top) && bestArrangement([...view.hand, top], true).melds.some(m => m.includes(top)) && random() < 0.5 ? take(top) : end;
    }
    const depth = profile.takeDiscard === 'used' ? 2 : 12;
    const now = worth500(view.hand, view.table);
    let best = null;
    let bestGain = view.stockCount > 0 ? 4 : 0; // 山札を引く見込みより、これだけよいときに取る
    for (const card of cards) {
        const taking = pile.slice(pile.indexOf(card));
        if (taking.length > depth) continue;
        const gain = worth500([...view.hand, ...taking], view.table) - now;
        if (gain > bestGain) {
            bestGain = gain;
            best = card;
        }
    }
    return best === null ? end : take(best);
}

function choosePlay500(view, random, profile) {
    const { hand, table, must } = view;
    const layoffs = hand.flatMap(card => table.filter(m => canLayoff(m, card)).map(m => ({ type: 'layoff', card, meld: m.id })))
        .sort((a, b) => points500(b.card) - points500(a.card));
    const arranged = bestArrangement(hand, true).melds.sort((a, b) => handPoints500(b) - handPoints500(a));
    if (must) {
        const cards = arranged.find(m => m.includes(must)) ?? findMelds(hand).filter(m => m.includes(must)).sort((a, b) => b.length - a.length)[0];
        return cards ? { type: 'meld', cards } : layoffs.find(m => m.card === must);
    }
    if (profile.random) {
        if (arranged.length > 0 && random() < 0.6) return { type: 'meld', cards: arranged[0] };
        if (layoffs.length > 0 && random() < 0.6) return layoffs[Math.floor(random() * layoffs.length)];
    } else {
        if (arranged.length > 0) return { type: 'meld', cards: arranged[0] };
        if (profile.layoff && layoffs.length > 0) return layoffs[0];
    }
    const allowed = hand.filter(c => c !== view.taken || hand.length === 1);
    return { type: 'discard', card: pickDiscard500(view, allowed, random, profile) };
}

function pickDiscard500(view, allowed, random, profile) {
    const any = () => allowed[Math.floor(random() * allowed.length)];
    if (profile.random) return any();
    if (profile.discard === 'random') {
        return random() < 0.3 ? [...allowed].sort((a, b) => points500(b) - points500(a))[0] : any();
    }
    if (profile.blunder && random() < profile.blunder) return any();
    const scored = allowed.map(card => ({ card, value: points500(card) - 5 * links(card, view.hand) }));
    scored.sort((a, b) => b.value - a.value);
    if (profile.discard !== 'reading') return scored[0].card;
    // つよい：捨てたあとに1枚引いたときの値打ちの平均と、相手に使われる損で選ぶ（手札が多いときは、候補を絞る）
    const unseen = unseenCards(view);
    const candidates = view.hand.length > 16 ? [] : scored.slice(0, 7);
    if (candidates.length === 0) return scored[0].card;
    const closing = Math.min(...opponents(view).map(p => p.count)) <= 3;
    candidates.forEach(entry => {
        const { card } = entry;
        const rest = view.hand.filter(c => c !== card);
        const expected = unseen.reduce((sum, c) => sum + worth500([...rest, c], view.table), 0) / Math.max(1, unseen.length);
        const feeds = view.table.some(m => canLayoff(m, card)) ? points500(card) : 0;
        entry.value = expected + (closing ? 0.8 : 0.1) * points500(card) - 1.5 * danger(view, card) - 0.7 * feeds;
    });
    candidates.sort((a, b) => b.value - a.value);
    return candidates[0].card;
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
            // 組の種になる札は残し、残りの札どうしが組になれる待ち札の数が多い形にする（1枚先の点だけでは、2枚先の組が見えない）
            value = -expected + (closing ? 1.2 : 0.2) * cardPoints(card) - 0.6 * danger(view, card)
                - (profile.linkWeight ?? 0) * links(card, view.hand) + (profile.outWeight ?? 0) * outs(rest, view.table, gone);
        }
        return { card, value };
    });
    scored.sort((a, b) => b.value - a.value || cardPoints(b.card) - cardPoints(a.card));
    return scored[0].card;
}
