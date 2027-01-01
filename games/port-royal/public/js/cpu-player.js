/**
 * CPU の判断（DOM に依存しない）
 * 山の並びはのぞかない。見えているカード（港・遠征の場・捨て札の中身・全員の人物と遠征）を全体から引いて、
 * 山（とコインとして持たれているカード）の中身の割合を見積もる。ゲームの乱数は使わない（記録の再現がずれないように）
 *
 * ふつう：
 * - めくるか止めるか：次の1枚で失敗する確率（港にある色の船のうち、撃退できないもの）を出し、
 *   「今止めたときの港の価値」と「もう1枚めくったときの見込み」を比べる
 * - 取るカード：取れる枚数ぶん、取る順を全部試し、点（雇う人物の点と力の見込み）とコインの合計が最も大きい組を選ぶ
 * - 手番でないときは、1コイン払っても得になるときだけ取る。遠征は条件を満たしたらすぐ取る
 * やさしい：1手ごとに85% は打てる手（めくる・止める・撃退・取る・取らない）からでたらめに選び、残りの15% だけふつうの判断をする
 * つよい：ふつうと同じ見積もりで、「もう1枚めくって増える見込み」を小さく見て（欲張らない）、雇う人物の重みも変える（TUNING）
 */

import { createRandom } from './random.js';
import { CARDS, CARD_COUNT, FIVE_PLAYER_EXPEDITION, WIN_POINTS } from './cards.js';
import { countRole, swordsOf, pointsOf, traderBonus, hireCost, baseTakes, expeditionPayment } from './game.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };

// 旧い強さの id（hard・expert・practice など）を今の id に読み替える（保存した設定や遊びかけを読むときに通す）
export const normalizeLevel = createNormalizeLevel();

// やさしい以外の判断の調整値
// gainEarly・gainLate：もう1枚めくって増える見込み（コイン）。ほかは、雇う人物の見込みの重み
const WEIGHTS = { trader: 0.9, sword: 0.6, moreSword: 0.2, governor: 2.4, mademoiselle: 1.6, admiral: 1.0, jester: 0.8, symbol: 0.5, coin: 1 };
export const TUNING = {
    normal: { ...WEIGHTS, gainEarly: 1.2, gainLate: 0.35 },
    // もう1枚めくる見込みを小さく見て失敗しやすい欲張りをやめ、コインと提督を重く、交易商・剣・道化師を軽く見る
    strong: { ...WEIGHTS, gainEarly: 0.2, gainLate: 0.2, coin: 1.5, admiral: 2, trader: 0.3, sword: 0.1, jester: 0.2 }
};
const EASY_RANDOM_RATE = 0.85;

// 見えていないカード（山とコインとして持たれているもの）の一覧。見えているものだけから数える
export function unseenCards(game) {
    const seen = new Set([...game.harbor, ...game.expeditions, ...game.discardPile, ...game.players.flatMap(p => [...p.display, ...p.expeditions])]);
    if (game.players.length < 5) seen.add(FIVE_PLAYER_EXPEDITION);
    if (game.pendingShip !== null) seen.add(game.pendingShip);
    return Array.from({ length: CARD_COUNT }, (_, i) => i).filter(i => !seen.has(i));
}

// 次の1枚で失敗する確率（撃退できない、港と同じ色の船）
export function bustChance(game, seat) {
    const colors = new Set(game.harbor.map(id => CARDS[id]).filter(c => c.kind === 'ship').map(c => c.color));
    const unseen = unseenCards(game);
    if (!unseen.length) return 0;
    const swords = swordsOf(game.players[seat]);
    const bad = unseen.filter(id => {
        const c = CARDS[id];
        return c.kind === 'ship' && colors.has(c.color) && (c.swords === null || c.swords > swords);
    }).length;
    return bad / unseen.length;
}

// コイン1枚の価値（点に直す）。たくさん持つほど下げる（使い道は人物を雇うことなので、貯め込まない）
const coinWorthOf = (p) => (p.coins.length < 6 ? 0.25 : p.coins.length < 10 ? 0.18 : 0.1);

// 人物を雇ったときの見込みの価値（点に直す）
function personValue(game, seat, id, w) {
    const p = game.players[seat];
    const c = CARDS[id];
    const points = pointsOf(p);
    const late = points >= WIN_POINTS - 4;
    let value = c.vp * (late ? 1.6 : 1.0);
    if (!late) {
        if (c.role === 'trader') value += w.trader;
        if (c.role === 'sailor' || c.role === 'pirate') value += c.swords * (swordsOf(p) < 4 ? w.sword : w.moreSword);
        if (c.role === 'governor') value += w.governor;
        if (c.role === 'mademoiselle') value += w.mademoiselle;
        if (c.role === 'admiral') value += w.admiral;
        if (c.role === 'jester') value += w.jester;
    }
    // 遠征に近づくなら足す
    if (c.symbol) {
        for (const e of game.expeditions) {
            if (!expeditionPayment(p, e) && expeditionPayment({ ...p, display: [...p.display, id] }, e)) value += CARDS[e].vp * 0.8 + CARDS[e].coins * 0.3;
        }
        value += w.symbol;
    }
    return value;
}

// 取る順を全部試して、一番よい組の最初の1枚を返す（null なら取らない）
function bestTake(game, seat, takes, fee, w) {
    const p = game.players[seat];
    const coinWorth = coinWorthOf(p) * w.coin;
    let best = { score: 0, first: null };
    const search = (coins, display, harbor, left, score, first) => {
        if (score > best.score) best = { score, first };
        if (left === 0) return;
        for (const id of harbor) {
            const c = CARDS[id];
            const rest = harbor.filter(h => h !== id);
            const me = { ...p, display };
            if (c.kind === 'ship') {
                const income = c.coins + traderBonus(me, c.color);
                if (coins + income < fee) continue;
                search(coins + income - fee, display, rest, left - 1, score + (income - fee) * coinWorth, first ?? id);
            } else {
                const cost = hireCost(me, id) + fee;
                if (coins < cost) continue;
                // 版3からは、総督を雇うともう1枚取れる
                const extra = game.options.rules >= 3 && c.role === 'governor' ? 1 : 0;
                search(coins - cost, [...display, id], rest, left - 1 + extra, score + personValue(game, seat, id, w) - cost * coinWorth, first ?? id);
            }
        }
    };
    search(p.coins.length, p.display, [...game.harbor], Math.min(takes, 3), 0, null);
    return best.first;
}

// 今止めたときに取れるものの価値（コインの単位。人物は、点の見込みをコインに直して費用を引く）
function harborValue(game, seat, w) {
    const takes = baseTakes(game.harbor) + countRole(game.players[seat], 'governor');
    const p = game.players[seat];
    const values = game.harbor.map(id => {
        const c = CARDS[id];
        if (c.kind === 'ship') return c.coins + traderBonus(p, c.color);
        return hireCost(p, id) <= p.coins.length ? personValue(game, seat, id, w) * 3 - hireCost(p, id) : 0;
    }).sort((a, b) => b - a);
    return values.slice(0, takes).reduce((s, v) => s + Math.max(0, v), 0);
}

// 打てる手から、でたらめに選ぶ（やさしいが使う）
function randomCommand(game, seat, random) {
    if (game.phase === 'repel') return { type: random() < 0.5 ? 'repel' : 'keep' };
    if (game.phase === 'discover') {
        if (game.drawnThisTurn === 0) return { type: 'draw' };
        return { type: random() < 0.5 ? 'draw' : 'stop' };
    }
    if (game.phase === 'trade') {
        const options = game.harbor.filter(id => game.canTake(seat, id));
        const i = Math.floor(random() * (options.length + 1));
        return i === options.length ? { type: 'pass' } : { type: 'take', card: options[i] };
    }
    return null;
}

export function chooseCommand(game, seat, level = game.players[seat].cpuLevel) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    level = normalizeLevel(level);
    const random = createRandom((game.cpuSalt ^ Math.imul(game.commands.length + 1, 0x9E3779B1)) >>> 0);
    if (level === 'easy' && random() < EASY_RANDOM_RATE) return randomCommand(game, seat, random);
    const tuning = TUNING[level === 'strong' ? 'strong' : 'normal'];
    const p = game.players[seat];
    // 遠征は、取れたらすぐ取る
    if (seat === game.current && (game.phase === 'discover' || (game.phase === 'trade' && game.taker === seat))) {
        const e = game.expeditions.find(id => expeditionPayment(p, id));
        if (e !== undefined) return { type: 'claim', card: e };
    }
    if (game.phase === 'repel') {
        // 同じ色の船なら撃退。そうでなければ、港の取れる枚数が増えるので置く
        const c = CARDS[game.pendingShip];
        const clash = game.harbor.some(h => CARDS[h].kind === 'ship' && CARDS[h].color === c.color);
        return { type: clash || c.coins <= 1 ? 'repel' : 'keep' };
    }
    if (game.phase === 'discover') {
        if (game.drawnThisTurn === 0) return { type: 'draw' };
        const risk = bustChance(game, seat);
        const now = harborValue(game, seat, tuning);
        // もう1枚で増える見込み（コイン）。港が少ないうちは良いカードが来やすく、色が増えると取れる枚数も増える
        const gain = game.harbor.length < 3 ? tuning.gainEarly : tuning.gainLate;
        // 失うもの（失敗の確率 × 今の価値）が、得るもの（成功の確率 × 増える見込み）より小さければ、もう1枚
        return { type: risk * now < (1 - risk) * gain ? 'draw' : 'stop' };
    }
    if (game.phase === 'trade') {
        const active = seat === game.current;
        const fee = active ? 0 : 1;
        const first = bestTake(game, seat, game.takesLeft, fee, tuning);
        return first === null ? { type: 'pass' } : { type: 'take', card: first };
    }
    return null;
}

export function nextCpuSeat(game) {
    const seat = game.actors()[0];
    return seat !== undefined && game.players[seat].isCPU ? seat : null;
}

export function isCpuTurn(game) {
    return !game.isOver() && nextCpuSeat(game) !== null;
}

// CPU の1手を打つ。断られたら、いちばん単純な答え（止める・置く・取らない）で必ず進める
export function runCpuStep(game, seat = nextCpuSeat(game), level) {
    if (seat === null || seat === undefined) return null;
    const command = chooseCommand(game, seat, level);
    if (command && game.applyCommand(seat, command)) return command;
    for (const fallback of [{ type: 'stop' }, { type: 'draw' }, { type: 'keep' }, { type: 'pass' }]) {
        if (game.applyCommand(seat, fallback)) return fallback;
    }
    return null;
}

// ヒント：人の番に、CPU（いちばん強い設定）が選ぶ手を返す。CPU と同じく、その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (!(!game.isOver() && game.actors().includes(seat))) return null;
    return chooseCommand(game, seat, 'normal');
}
