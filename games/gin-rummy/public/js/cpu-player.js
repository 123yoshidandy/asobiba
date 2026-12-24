/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（相手の手札・山札の並びはのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 1回に1つの操作を返す（引く・パス・捨てる・ノック・レイオフ・終える）
 * - easy（やさしい）：山札から引き、出来た組はそのままにして、デッドウッドの札から適当に捨てる。ノックは、できても半分ほどしかしない。レイオフはしない
 * - normal（ふつう）：デッドウッドが最も減る札を捨てる（同じなら、組になりやすい札を残す）。捨て札は、デッドウッドが大きく減るときに取る。
 *   ノックできる点が低い（7点以下）か、山札が少ないときにノックし、レイオフはデッドウッドが減るだけする。ときどき（8%）考えずに捨てる
 * - strong（つよい）：見えていない札（山札と相手の手札）を数えて、待ちの札が多く残る捨て方を選ぶ。
 *   相手が捨て札から取った札・捨てた札から、相手の組を読んで、組になりそうな札を捨てない。
 *   捨て札は、山札から引くより見込みがよいときに取る。ノックは、相手のデッドウッドの見込みと比べて、アンダーカットされにくいときに選ぶ
 * - ヒントにも strong の決め方を使う（選んだ強さに左右されない）
 */

import { DECK, KNOCK_MAX, rankOf, suitOf, cardPoints, bestArrangement, deadwoodOf, canLayoff } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { name: 'easy', takeDiscard: 'meld', discard: 'random', knockRate: 0.5, layoff: false },
    normal: { name: 'normal', takeDiscard: 'gain', discard: 'link', knockDW: 7, layoff: true, blunder: 0.08 },
    strong: { name: 'strong', takeDiscard: 'expect', discard: 'reading', knock: 'reading', layoff: true },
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
    return decide(view, cpuRandom(game, seat), { ...PROFILES.strong });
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
    if (game.phase === 'draw') return game.applyCommand(seat, game.offer === 1 || game.offer === 2 ? { type: 'pass' } : { type: 'draw', from: 'stock' });
    if (game.phase === 'layoff') return game.applyCommand(seat, { type: 'done' });
    const hand = game.players[seat].hand;
    return game.applyCommand(seat, { type: 'discard', card: hand.find(c => c !== game.taken) });
}

// ---- 決め方 ----

function decide(view, random, profile) {
    if (view.phase === 'draw') return chooseDraw(view, random, profile);
    if (view.phase === 'discard') return chooseDiscard(view, random, profile);
    return chooseLayoff(view, profile);
}

const opponentOf = (view) => view.players[1 - view.you];
// このハンドのノックの上限（オクラホマは毎回変わる）
const limitOf = (view) => view.knockMax ?? KNOCK_MAX;

// 11枚から1枚を捨てたときの、残りのデッドウッドの最小（捨てられない札 forbidden を除く）
function bestAfterDiscard(hand, forbidden) {
    let best = Infinity;
    for (const c of hand) {
        if (c === forbidden) continue;
        best = Math.min(best, deadwoodOf(hand.filter(x => x !== c)));
    }
    return best;
}

// 速く見積もる：デッドウッドの中で最も点の高い札を捨てた残り（ほぼ最小になる）
function quickAfter(hand) {
    const { points, deadwood } = bestArrangement(hand);
    return deadwood.length === 0 ? 0 : points - Math.max(...deadwood.map(cardPoints));
}

// 使えない札（自分の手札・捨て札・相手が取って持っている札）
function unavailable(view) {
    return new Set([...view.hand, ...view.discard, ...opponentOf(view).known]);
}

function unseenCards(view) {
    const used = unavailable(view);
    return DECK.filter(c => !used.has(c));
}

// ---- 引く ----

function chooseDraw(view, random, profile) {
    const top = view.discard.at(-1);
    const offering = view.offer === 1 || view.offer === 2;
    const stock = offering ? { type: 'pass' } : { type: 'draw', from: 'stock' };
    if (view.offer === 3 || top === undefined) return stock;
    if (profile.random) return random() < 0.5 ? { type: 'draw', from: 'discard' } : stock;
    return takesDiscard(view, top, random, profile) ? { type: 'draw', from: 'discard' } : stock;
}

function takesDiscard(view, top, random, profile) {
    const now = deadwoodOf(view.hand);
    const after = bestAfterDiscard([...view.hand, top], top);
    if (profile.takeDiscard === 'meld') return now - after >= cardPoints(top) && random() < 0.5;
    if (profile.takeDiscard === 'gain') return now - after >= 4;
    // strong：山札から引いたときの見込み（見えていない札の平均）と比べる。取ると相手に札を知られる分も引く
    const unseen = unseenCards(view);
    const expected = unseen.reduce((sum, c) => sum + quickAfter([...view.hand, c]), 0) / Math.max(1, unseen.length);
    const reveals = now - after >= cardPoints(top) ? 0 : 0.9;
    return after + reveals <= expected - 0.4;
}

// ---- 捨てる・ノック ----

// 札のつながり（組になりそうな相手）の数。デッドウッドの札について、同じ数字・同じマークで近い数字の札を数える
function links(hand) {
    let n = 0;
    const { deadwood } = bestArrangement(hand);
    for (const d of deadwood) {
        for (const c of hand) {
            if (c === d) continue;
            if (rankOf(c) === rankOf(d)) n += 1;
            else if (suitOf(c) === suitOf(d)) n += Math.abs(rankOf(c) - rankOf(d)) === 1 ? 1 : Math.abs(rankOf(c) - rankOf(d)) === 2 ? 0.5 : 0;
        }
    }
    return n;
}

// 待ちの札の数（デッドウッドの札どうしの組になる見込み）：見えていない札で、組を完成させられる札の数
function outs(hand, gone) {
    const { deadwood } = bestArrangement(hand);
    const wanted = new Set();
    const need = (rank, suit) => {
        if (rank < 1 || rank > 13) return;
        const card = DECK.find(c => rankOf(c) === rank && suitOf(c) === suit);
        if (!gone.has(card) && !hand.includes(card)) wanted.add(card);
    };
    for (let i = 0; i < deadwood.length; i++) {
        for (let j = i + 1; j < deadwood.length; j++) {
            const a = deadwood[i];
            const b = deadwood[j];
            if (rankOf(a) === rankOf(b)) {
                ['S', 'H', 'D', 'C'].filter(s => s !== suitOf(a) && s !== suitOf(b)).forEach(s => need(rankOf(a), s));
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

// 相手が組にしそうな札を、捨てたときの危なさ（相手が捨て札から取った札・捨てた札から読む）
function danger(view, card) {
    const opp = opponentOf(view);
    let d = 0;
    for (const k of opp.known) {
        if (rankOf(k) === rankOf(card)) d += 2.5;
        else if (suitOf(k) === suitOf(card)) {
            const gap = Math.abs(rankOf(k) - rankOf(card));
            d += gap === 1 ? 2 : gap === 2 ? 0.8 : 0;
        }
    }
    // 相手が捨てた（パスした）札の近くは、相手が欲しがっていない
    const refused = [...opp.thrown, ...(view.passed.includes(opp.id) ? [view.upcard] : [])];
    for (const t of refused) {
        if (rankOf(t) === rankOf(card)) d -= 1;
        else if (suitOf(t) === suitOf(card) && Math.abs(rankOf(t) - rankOf(card)) <= 1) d -= 0.7;
    }
    return Math.max(0, d);
}

// 相手のデッドウッドの見込み（相手が何回動いたかと、取った札から。見込みなので粗い）
function opponentEstimate(view) {
    const opp = opponentOf(view);
    const turns = opp.thrown.length;
    return Math.max(2, 36 - 4.2 * turns - 2.5 * opp.known.length);
}

function chooseDiscard(view, random, profile) {
    const hand = view.hand;
    const allowed = hand.filter(c => c !== view.taken);
    if (profile.random) return { type: random() < 0.3 ? 'knock' : 'discard', card: allowed[Math.floor(random() * allowed.length)] };
    const options = allowed.map(card => ({ card, rest: hand.filter(c => c !== card) }));
    options.forEach(o => { o.dw = deadwoodOf(o.rest); });
    const knockable = options.filter(o => o.dw <= limitOf(view));
    const lowest = Math.min(...knockable.map(o => o.dw), Infinity);
    if (knockable.length > 0 && wantsKnock(view, lowest, random, profile)) {
        const choice = knockable.filter(o => o.dw === lowest).sort((a, b) => cardPoints(b.card) - cardPoints(a.card))[0];
        return { type: 'knock', card: choice.card };
    }
    return { type: 'discard', card: pickDiscard(view, options, random, profile) };
}

function wantsKnock(view, points, random, profile) {
    if (points === 0) return true;
    if (profile.knockRate !== undefined) return random() < profile.knockRate;
    if (profile.knock === 'reading') {
        const mine = points;
        const stockLow = view.stockCount <= 8;
        // 低い点は、すぐノックする。高い点は、相手がまだ整っていない見込みのときだけ
        if (mine <= 3) return true;
        return stockLow || mine <= opponentEstimate(view) - 3;
    }
    return points <= profile.knockDW || view.stockCount <= 8;
}

function pickDiscard(view, options, random, profile) {
    if (profile.discard === 'random') {
        const { deadwood } = bestArrangement(view.hand);
        const loose = options.filter(o => deadwood.includes(o.card));
        const pool = loose.length > 0 ? loose : options;
        if (random() < 0.2) return [...pool].sort((a, b) => cardPoints(b.card) - cardPoints(a.card))[0].card;
        return pool[Math.floor(random() * pool.length)].card;
    }
    if (profile.blunder && random() < profile.blunder) return options[Math.floor(random() * options.length)].card;
    const gone = unavailable(view);
    const scored = options.map(o => {
        let value = -o.dw;
        if (profile.discard === 'link') value += 0.5 * links(o.rest);
        else value += 0.9 * outs(o.rest, gone) - 1.3 * danger(view, o.card);
        return { ...o, value };
    });
    scored.sort((a, b) => b.value - a.value || cardPoints(b.card) - cardPoints(a.card));
    return scored[0].card;
}

// ---- レイオフ ----

function chooseLayoff(view, profile) {
    if (!profile.layoff) return { type: 'done' };
    const now = deadwoodOf(view.hand);
    let best = null;
    for (const card of view.hand) {
        const gain = now - deadwoodOf(view.hand.filter(c => c !== card));
        if (gain <= 0 || (best && gain <= best.gain)) continue;
        const meld = view.show.melds.find(m => canLayoff(m, card));
        if (meld) best = { gain, card, meld: meld.id };
    }
    return best ? { type: 'layoff', card: best.card, meld: best.meld } : { type: 'done' };
}

