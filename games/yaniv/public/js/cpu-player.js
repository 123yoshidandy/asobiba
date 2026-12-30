/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（相手の手札・山札の並びはのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 1回に1つの操作を返す（捨てる・ヤニブ・引く）。捨てる手を決めるときは、そのあとに引く札（山札の平均か、捨て札の端）まで見て選ぶ
 * - easy（やさしい）：ほとんど（97%）は、捨てられる形をでたらめに選び、山札から引く。ヤニブは、できても3回に1回ほどしかしない
 * - normal（ふつう）：「捨てて、引いたあとの手札の点」が最も低くなる組み合わせを選ぶ（まとめて捨てられる形が残る手札を、少し好む）。
 *   山札から引く札の点は、デッキ全体の平均で見積もる。ヤニブは、7点以下になったらいつでも宣言する。ときどき（5%）でたらめに捨てる
 * - strong（つよい）：strong-player.js。見えていない札を何度も配り直し、手ごとにラウンドの終わりまで試し打ちして選ぶ
 * - ヒントは、試し打ちをしない決め方（選んだ強さに左右されない）：見えていない札の平均で山札から引く札の点を見積もり、次の人に
 *   引かれると得をさせる端の札を避け、ヤニブは相手の手札を仮に配ってアサフされる見込みが低いときに勧める
 */

import { DECK, YANIV_MAX, cardPoints, handPoints, rankOf, suitOf, discardOptions, groupEnds } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { chooseStrongCommand } from './strong-player.js';

export const PROFILES = {
    easy: { name: 'easy', sensible: 0.03, yanivRate: 0.35 },
    normal: { name: 'normal', blunder: 0.05, synergy: 0.5, ready: 0.8, yaniv: 'always', stock: 'deck' },
    strong: { name: 'strong', synergy: 1.0, ready: 2.5, yaniv: 'reading', stock: 'unseen', expose: true, search: true },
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

// ヒント：おすすめの手（試し打ちをしない決め方。操作する番でなければ null）
export function suggest(game, seat) {
    if (!game.actors().includes(seat)) return null;
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    return decide(view, cpuRandom(game, seat), { ...PROFILES.strong, search: false });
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
    if (game.phase === 'draw') {
        if (game.applyCommand(seat, { type: 'draw', from: 'stock' })) return true;
        const group = game.pile.at(-2);
        return Boolean(group) && game.applyCommand(seat, { type: 'draw', from: 'discard', card: group.cards[0] });
    }
    const hand = game.players[seat].hand;
    const high = [...hand].sort((a, b) => cardPoints(b) - cardPoints(a))[0];
    return game.applyCommand(seat, { type: 'discard', cards: [high] });
}

// ---- 決め方 ----

function decide(view, random, profile) {
    if (profile.search) {
        const command = chooseStrongCommand(view, random);
        if (command) return command;
    }
    if (view.phase === 'draw') return chooseDraw(view, random, profile);
    return chooseTurnStart(view, random, profile);
}

const pickOne = (list, random) => list[Math.floor(random() * list.length)];

// 見えていない札（自分の手札・捨て札・ほかの人が引いて持っていると分かる札を除く）
function unseenPool(view) {
    const seen = new Set([...view.hand, ...view.pileCards, ...view.players.flatMap(p => (p.id === view.you ? [] : p.known))]);
    return DECK.filter(c => !seen.has(c));
}

// 山札から引く札の点の見積もりと、「n 点以下」の確率
function stockModel(view, profile) {
    const pool = profile.stock === 'unseen' ? unseenPool(view) : DECK;
    const points = pool.map(cardPoints);
    const mean = points.reduce((s, v) => s + v, 0) / Math.max(1, points.length);
    return { mean, atMost: (limit) => points.filter(v => v <= limit).length / Math.max(1, points.length) };
}

// 手札を見たときの「まとめて捨てられる得」：複数枚の形で一度に捨てられる点が、1枚だけ捨てるより多い分
function synergy(hand, weight) {
    if (weight === 0 || hand.length < 2) return 0;
    let group = 0;
    let single = 0;
    for (const option of discardOptions(hand)) {
        if (option.type === 'single') single = Math.max(single, option.points);
        else group = Math.max(group, option.points);
    }
    return weight * Math.max(0, group - single);
}

// 札の組み合わせ（捨てる形・引く札）の悪さ（小さいほどよい）。手札の点に、次にヤニブできる見込みと、まとめて捨てられる得を加える
function handCost(hand, profile, drawn, model) {
    if (drawn === null) {
        // 山札から引く：見積もりの点を足す。引いたあとに7点以下になる確率で、ヤニブできる見込みを加える
        const rest = handPoints(hand);
        return rest + model.mean - synergy(hand, profile.synergy) - profile.ready * model.atMost(YANIV_MAX - rest);
    }
    const next = [...hand, drawn];
    const points = handPoints(next);
    return points - synergy(next, profile.synergy) - (points <= YANIV_MAX ? profile.ready : 0);
}

// 捨てた形の端を、次の人に引かれると得をさせる度合い（strong だけ見る）
function exposure(view, shape, model) {
    const next = view.players[(view.you + 1) % view.players.length];
    const ends = groupEnds(shape.cards);
    let worst = 0;
    for (const end of ends) {
        let gain = Math.max(0, model.mean - cardPoints(end)) * 0.5;
        for (const k of next.known) {
            if (k === end) continue;
            if (rankOf(k) === rankOf(end) || (suitOf(k) !== null && suitOf(k) === suitOf(end) && Math.abs(rankOf(k) - rankOf(end)) <= 2)) gain += 1.2;
        }
        worst = Math.max(worst, gain);
    }
    return worst;
}

// ---- 番の初め：ヤニブか、捨てる ----

function chooseTurnStart(view, random, profile) {
    const hand = view.hand;
    const options = discardOptions(hand);
    const call = handPoints(hand) <= YANIV_MAX;
    if (profile.random) {
        if (call && random() < 0.5) return { type: 'yaniv' };
        return { type: 'discard', cards: pickOne(options, random).cards };
    }
    if (profile.name === 'easy') {
        if (call && random() < profile.yanivRate) return { type: 'yaniv' };
        if (random() >= profile.sensible) return { type: 'discard', cards: pickOne(options, random).cards };
        return { type: 'discard', cards: bestDiscard(view, options, PROFILES.normal).cards };
    }
    if (call && wantsYaniv(view, random, profile)) return { type: 'yaniv' };
    if (profile.blunder && random() < profile.blunder) return { type: 'discard', cards: pickOne(options, random).cards };
    return { type: 'discard', cards: bestDiscard(view, options, profile).cards };
}

// 捨てる形と、そのあとに引く札の組み合わせのうち、いちばん悪さが小さいものの、捨てる形
function bestDiscard(view, options, profile) {
    const model = stockModel(view, profile);
    const draws = [null, ...groupEnds(view.pickable)];
    let best = null;
    for (const option of options) {
        const rest = view.hand.filter(c => !option.cards.includes(c));
        let cost = Infinity;
        for (const drawn of draws) cost = Math.min(cost, handCost(rest, profile, drawn, model));
        if (profile.expose) cost += exposure(view, option, model);
        // 同じなら、点の多い形を捨てる
        if (!best || cost < best.cost - 1e-9 || (Math.abs(cost - best.cost) <= 1e-9 && option.points > best.option.points)) best = { option, cost };
    }
    return best.option;
}

// ---- ヤニブ ----

function wantsYaniv(view, random, profile) {
    if (profile.yaniv === 'always') return true;
    const mine = handPoints(view.hand);
    const risk = assafRisk(view, mine, random);
    const limit = mine <= 2 ? 0.75 : mine <= 4 ? 0.5 : mine <= 6 ? 0.36 : 0.3;
    return risk <= limit;
}

// 相手の手札を、見えていない札から何度も仮に配って、だれかが自分（mine 点）以下になる（アサフされる）割合を数える
// 相手は低い札を残しがちなので、高い札は少し選ばれにくくする
function assafRisk(view, mine, random, samples = 60) {
    const pool = unseenPool(view);
    const opponents = view.players.filter(p => p.id !== view.you);
    let hit = 0;
    for (let s = 0; s < samples; s++) {
        const deck = [...pool];
        for (let i = deck.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [deck[i], deck[j]] = [deck[j], deck[i]];
        }
        let low = Infinity;
        for (const opp of opponents) {
            let total = handPoints(opp.known);
            let need = opp.count - opp.known.length;
            const skipped = [];
            while (need > 0 && deck.length > 0) {
                const card = deck.pop();
                if (random() < 0.04 * cardPoints(card)) skipped.push(card);
                else { total += cardPoints(card); need--; }
            }
            while (need > 0 && skipped.length > 0) { total += cardPoints(skipped.pop()); need--; }
            deck.push(...skipped);
            low = Math.min(low, total);
        }
        if (low <= mine) hit++;
    }
    return hit / samples;
}

// ---- 引く ----

function chooseDraw(view, random, profile) {
    const stock = { type: 'draw', from: 'stock' };
    const ends = groupEnds(view.pickable);
    const take = (card) => ({ type: 'draw', from: 'discard', card });
    if (view.stockCount === 0) return take(ends[0]);
    if (ends.length === 0) return stock;
    if (profile.random) return random() < 0.5 ? take(pickOne(ends, random)) : stock;
    if (profile.name === 'easy' && random() >= profile.sensible) return stock;
    const sensible = profile.name === 'easy' ? PROFILES.normal : profile;
    const model = stockModel(view, sensible);
    let best = { cost: handCost(view.hand, sensible, null, model), command: stock };
    for (const end of ends) {
        const cost = handCost(view.hand, sensible, end, model);
        if (cost < best.cost - 1e-9) best = { cost, command: take(end) };
    }
    return best.command;
}
