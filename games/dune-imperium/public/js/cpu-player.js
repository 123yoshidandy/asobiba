/**
 * CPU とヒント（DOM に依存しない）
 * 効果の部品ごとに「今の自分にとっての値打ち」を見積もり、一番値打ちの高い手を選ぶ
 *   ふつう：いつも一番の手。戦いでは、順位が上がるときだけ戦闘の陰謀カードを使う
 *   つよい：ふつうと同じ見積もりで、陰謀カードをもっと高く見る（試合で測ると、陰謀カードを手に入れ・使う方が勝ちやすい）
 *           加えて人数ごとの重み（STRONG_BY_PLAYERS）を使う。小さな紛争には部隊を出さずに温存し、3人戦ではほかの人が置きたい場所を先に取る
 *   やさしい：1割ほどだけふつうの手を打ち、あとは打てる手からでたらめに選ぶ
 * 迷いには、ゲームの乱数ではなく、手数と席から作った別の乱数を使う（ゲームの乱数を消費すると、記録の再現がずれる）
 */

import { CARD_BY_ID, SPACE_BY_ID, INTRIGUE_BY_ID, CONFLICT_BY_ID, LEADER_BY_ID, FACTIONS, SELL_RATES, RESERVE } from './cards.js';
import { canPay, intrigueBlocked } from './game.js';
import { createRandom } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
const EASY_SENSIBLE = 0.12; // やさしいが、ふつうの手を打つ割合

// 画面で選べる強さは3つ。古い保存や部屋の設定に残っている名前も読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// 陰謀カード1枚の値打ち（つよいは高く見る。chooseCommand が強さに合わせて決め、終わったら戻す）
const INTRIGUE_WORTH = { normal: 1.6, strong: 5 };
let intrigueWorth = INTRIGUE_WORTH.normal;

// つよいの、人数ごとの重み。「つよい1人・ほかはふつう」の対戦で合わせた。書いていない重みは、ふつうと同じ
// dep1・dep2：レベル1・2の紛争に出す部隊の上限／water・solari：資源の値打ちの倍率／pers・swords：説得力・剣の倍率／council・sword：評議会・剣術指南の倍率
// two：影響力が2になるときの上乗せ／early：レベル1の紛争で、戦闘の場所へ置く値打ちの倍率／deny：ほかの人が置きたい場所を先に取る重み
// cost・icons・bSwords：カードを買うときの、費用・置ける印の数・公開の剣の重み
const STRONG_BY_PLAYERS = {
    2: { dep1: 1, dep2: 3, water: 0.714, council: 0.667, sword: 1.5, bSwords: 0.6, icons: 0.6 },
    3: { dep1: 0, dep2: 3, water: 0.714, solari: 0.714, two: 2.667, pers: 1.35, council: 0.667, sword: 1.5, deny: 0.2, bSwords: 0.6 },
    4: { dep1: 0, dep2: 4, water: 0.714, pers: 1.35, swords: 1.6, sword: 1.5, early: 0.625, cost: 0.7, bSwords: 0.6 }
};
const NO_TUNE = {};
// 今決めている手の重み（chooseCommand が決めて、終わったら戻す）
let tune = NO_TUNE;

const TRASH_ORDER = ['dagger', 'recon', 'dunePlanet', 'diplomacy', 'convincing'];

const BASE = { solari: 0.9, spice: 1.5, water: 1.6 };
// ソラリは場所の費用にしか使わないので、払う値打ちは低めに見る
const PAY_RATE = { solari: 0.72, spice: 1, water: 1 };

// 資源1つの値打ち。持っている量が多いほど・終盤ほど下げる（使わずに抱えたまま終わらないように）
function unitValue(game, p, k) {
    const have = p[k];
    let v = BASE[k] * (tune[k] ?? 1) * (have >= 10 ? 0.45 : have >= 6 ? 0.75 : 1);
    if (game.round >= 9) v *= 0.6;
    if (k === 'solari' && p.swordmaster) v *= 0.85;
    return v;
}

// 払うものの値打ち（game と p がなければ、今の状態によらない見積もり）
function costValue(cost, game = null, p = null) {
    return Object.entries(cost ?? {}).reduce((sum, [k, n]) => sum + n * PAY_RATE[k] * (game ? unitValue(game, p, k) : BASE[k]), 0);
}

function influenceValue(game, seat, f) {
    const p = game.players[seat];
    const cur = p.influence[f];
    if (cur >= 6) return 0;
    let v = 1.5;
    if (cur + 1 === 2) v += tune.two ?? 6;
    if (cur + 1 === 4 && !p.bonusTaken[f]) v += 2;
    const holder = game.alliance[f];
    if (cur + 1 >= 4 && holder !== seat && (holder === null || cur + 1 > game.players[holder].influence[f])) v += 6;
    if (holder !== null && holder !== seat && game.players[holder].influence[f] - cur <= 2) v += 1;
    return v;
}

// 効果の並びの値打ち
export function valueOf(game, seat, effects, ctx = {}) {
    return (effects ?? []).reduce((sum, e) => sum + atomValue(game, seat, e, ctx), 0);
}

function atomValue(game, seat, e, ctx) {
    const p = game.players[seat];
    const level = CONFLICT_BY_ID[game.conflict]?.level ?? 1;
    if (e.solari) return e.solari * unitValue(game, p, 'solari');
    if (e.spice) return e.spice * unitValue(game, p, 'spice');
    if (e.water) return e.water * unitValue(game, p, 'water');
    if (e.troops) return e.troops * (0.9 + level * 0.25);
    if (e.draw) return e.draw * (game.phase === 'turns' && !p.hasRevealed ? 1.3 : 0.2);
    if (e.intrigue) return e.intrigue * intrigueWorth;
    if (e.vp) return e.vp * 7;
    if (e.persuasion) return e.persuasion * (tune.pers ?? 0.9);
    if (e.swords) return e.swords * (p.troopsIn > 0 ? 0.6 : 0.25) * (tune.swords ?? 1);
    if (e.influence) {
        if (e.influence === 'any') return Math.max(0, ...FACTIONS.map(f => influenceValue(game, seat, f)));
        const f = e.influence === 'space' ? SPACE_BY_ID[ctx.space]?.icon : e.influence;
        return FACTIONS.includes(f) ? influenceValue(game, seat, f) : 0;
    }
    if (e.trash) return [...p.hand, ...p.discard, ...p.deck].some(id => TRASH_ORDER.includes(id)) ? 1 : 0;
    if (e.trashSelf) return 0.5;
    if (e.pay) return canPay(p, e.pay) ? Math.max(0, valueOf(game, seat, e.then, ctx) - costValue(e.pay, game, p)) : 0;
    if (e.choice) return Math.max(...e.choice.map(c => valueOf(game, seat, c, ctx)));
    if (e.bond) return 0.5 * valueOf(game, seat, e.then, ctx);
    if (e.needInfluence) return Object.entries(e.needInfluence).every(([f, n]) => p.influence[f] >= n) ? valueOf(game, seat, e.then, ctx) : 0;
    if (e.ifCouncil) return p.council ? valueOf(game, seat, e.ifCouncil, ctx) : 0;
    if (e.signet) return valueOf(game, seat, LEADER_BY_ID[p.leader].signet, ctx);
    if (e.council) return p.council ? 0 : (game.round <= 6 ? 7 : 3) * (tune.council ?? 1);
    if (e.swordmaster) return (game.round <= 3 ? 10 : game.round <= 5 ? 7 : 1.5) * (tune.sword ?? 1);
    if (e.mentat) return 2.5;
    if (e.foldspace) return 1;
    if (e.steal) return game.players.filter(o => o.id !== seat && o.intrigue.length >= 4).length * 1.6;
    if (e.harvest) {
        const n = e.harvest + (game.bonusSpice[ctx.space] ?? 0);
        return p.leader === 'ariana' ? (n - 1) * 1.5 + 1.3 : n * 1.5;
    }
    if (e.sell) return Math.max(0, ...Object.entries(SELL_RATES).filter(([n]) => p.spice >= Number(n)).map(([n, s]) => (s + (p.leader === 'memnon' ? 2 : 0)) * unitValue(game, p, 'solari') - Number(n) * unitValue(game, p, 'spice')));
    if (e.control) return 2;
    return 0;
}

// カードの値打ち（買うときの見積もり。今の状態によらない）
const STATIC = { persuasion: 1, swords: 0.6, draw: 1.2, intrigue: 1.4, troops: 1, solari: 0.9, spice: 1.3, water: 1.4, vp: 7 };
function staticValue(effects) {
    return (effects ?? []).reduce((sum, e) => {
        const key = Object.keys(STATIC).find(k => e[k]);
        if (key) return sum + e[key] * STATIC[key];
        if (e.influence) return sum + 2.5;
        if (e.trash) return sum + 1;
        if (e.pay) return sum + Math.max(0.3, staticValue(e.then) - costValue(e.pay));
        if (e.bond || e.needInfluence) return sum + 0.5 * staticValue(e.then);
        return sum;
    }, 0);
}

export function cardWorth(id) {
    const c = CARD_BY_ID[id];
    return 0.7 * staticValue(c.agent) + staticValue(c.reveal) + staticValue(c.acquire) + 0.25 * c.icons.length + (c.anySpace ? 1 : 0);
}

function revealValue(game, seat, id) {
    return valueOf(game, seat, CARD_BY_ID[id].reveal, { card: id });
}

// エージェントを置く手の値打ち
export function placementValue(game, seat, { card, space }) {
    const p = game.players[seat];
    const id = p.hand[card];
    const s = SPACE_BY_ID[space];
    const c = CARD_BY_ID[id];
    const ctx = { space, card: id };
    let v = valueOf(game, seat, s.effects, ctx) + valueOf(game, seat, c.agent, ctx) - costValue(game.spaceCost(seat, s), game, p);
    if (FACTIONS.includes(s.icon)) v += influenceValue(game, seat, s.icon);
    if (s.control && game.control[space] === seat) v += valueOf(game, seat, [s.control], ctx);
    if (s.combat) {
        const level = CONFLICT_BY_ID[game.conflict]?.level ?? 1;
        const troops = (s.effects.find(e => e.troops)?.troops ?? 0) + Math.min(2 + (game.options.rules >= 2 ? p.recruited : 0), p.garrison);
        v += Math.min(troops, 4) * (0.3 + 0.35 * level) * (level === 1 ? tune.early ?? 1 : 1);
    }
    if (tune.deny) v += tune.deny * denyValue(game, seat, space);
    return v - 0.7 * revealValue(game, seat, id);
}

// ほかの人がその場所に置くとうれしい度合い（いちばん大きいもの）。公開されている資源・影響力・持ち札の中身の合計だけで見る
function denyValue(game, seat, space) {
    const s = SPACE_BY_ID[space];
    let top = 0;
    for (const o of game.players) {
        if (o.id === seat || o.hasRevealed) continue;
        const cost = game.spaceCost(o.id, s);
        if (!canPay(o, cost)) continue;
        let v = valueOf(game, o.id, s.effects.filter(e => !e.signet), { space }) - costValue(cost, game, o);
        if (FACTIONS.includes(s.icon)) v += influenceValue(game, o.id, s.icon);
        if (v > top) top = v;
    }
    return top;
}

// 紛争に出す部隊の数。小さな紛争では控えて、あとの大きな紛争に残す
function deployCount(game, seat, max) {
    const level = CONFLICT_BY_ID[game.conflict]?.level ?? 1;
    const limit = level === 1 ? tune.dep1 : level === 2 ? tune.dep2 : undefined;
    return limit === undefined ? max : Math.min(max, Math.max(0, limit - game.players[seat].troopsIn));
}

// 買うカードを比べる点
function buyScore(id) {
    const c = CARD_BY_ID[id];
    const swords = (c.reveal ?? []).reduce((sum, e) => sum + (e.swords ?? 0), 0);
    return cardWorth(id) + c.cost * (tune.cost ?? 0.35) + c.icons.length * (tune.icons ?? 0) + swords * (tune.bSwords ?? 0);
}

const ranked = (list, score) => list.map(item => ({ item, v: score(item) })).sort((a, b) => b.v - a.v);

function randomFor(game, seat) {
    return createRandom((game.commands.length * 7919 + seat * 104729 + game.round * 31 + 17) >>> 0);
}

function choosePending(game, seat) {
    const pd = game.pending;
    const p = game.players[seat];
    const index = (() => {
        switch (pd.kind) {
            case 'deploy':
                return deployCount(game, seat, pd.options.length - 1);
            case 'faction': {
                const list = ranked(pd.options.map((f, i) => i), i => influenceValue(game, seat, pd.options[i]));
                return list[0].item;
            }
            case 'pay':
                return valueOf(game, seat, pd.then, pd.ctx) > costValue(pd.cost, game, p) - 0.2 ? 0 : 1;
            case 'choice': {
                const list = ranked(pd.options.map((_, i) => i), i => valueOf(game, seat, pd.options[i], pd.ctx));
                return list[0].item;
            }
            case 'trash': {
                for (const id of TRASH_ORDER) {
                    const i = pd.options.findIndex(o => o.id === id && o.zone !== 'hand');
                    if (i >= 0) return i;
                }
                for (const id of TRASH_ORDER) {
                    const i = pd.options.findIndex(o => o.id === id);
                    if (i >= 0) return i;
                }
                return pd.options.length - 1;
            }
            case 'sell':
                return pd.options.length - 1;
            default:
                return 0;
        }
    })();
    return { type: 'choose', index };
}

function chooseCombat(game, seat) {
    const p = game.players[seat];
    const mine = game.strength(seat);
    const others = game.players.filter(o => o.id !== seat).map(o => game.strength(o.id));
    const rankOf = (s) => others.filter(o => o >= s).length;
    const now = rankOf(mine);
    if (now === 0) return { type: 'pass' };
    let best = null;
    p.intrigue.forEach((id, index) => {
        const c = INTRIGUE_BY_ID[id];
        if (c.kind !== 'combat') return;
        const swords = c.effects.reduce((s, e) => s + (e.swords ?? 0) + (e.pay && canPay(p, e.pay) ? (e.then.find(t => t.swords)?.swords ?? 0) : 0), 0);
        const rank = rankOf(mine + swords);
        if (rank < now && (!best || rank < best.rank || (rank === best.rank && swords < best.swords))) best = { index, rank, swords };
    });
    return best ? { type: 'combat', index: best.index } : { type: 'pass' };
}

function chooseTurn(game, seat) {
    const p = game.players[seat];
    if (game.stage === 'buy') {
        const slots = [...game.row.map((_, i) => i), ...RESERVE.map(c => c.id)];
        const buys = slots.filter(slot => {
            const cost = game.buyCost(slot);
            return cost !== null && cost <= p.persuasion;
        });
        if (!buys.length) return { type: 'done' };
        const idOf = (slot) => (Number.isInteger(slot) ? game.row[slot] : slot);
        const list = ranked(buys, slot => buyScore(idOf(slot)));
        return { type: 'buy', slot: list[0].item };
    }
    // 策略の陰謀カード：得になるものは番の初めに使う
    const plot = p.intrigue.findIndex(id => {
        const c = INTRIGUE_BY_ID[id];
        return c.kind === 'plot' && !intrigueBlocked(p, id) && valueOf(game, seat, c.effects) > 0.3;
    });
    if (plot >= 0) return { type: 'plot', index: plot };
    const placements = game.legalPlacements(seat);
    if (!placements.length) return { type: 'reveal' };
    const list = ranked(placements, m => placementValue(game, seat, m));
    if (list[0].v < -0.5) return { type: 'reveal' };
    const move = list[0].item;
    return { type: 'agent', card: move.card, space: move.space };
}

// その席の手を選ぶ（状態は変えない）。打てる手がなければ null
export function chooseCommand(game, seat, level = 'normal') {
    if (!game.actors().includes(seat)) return null;
    level = normalizeLevel(level);
    const rand = randomFor(game, seat);
    // やさしい：ほとんどは、打てる手からでたらめに選ぶ
    if (level === 'easy') {
        if (rand() >= EASY_SENSIBLE) {
            const list = candidates(game, seat);
            return list.length ? list[Math.floor(rand() * list.length)] : null;
        }
        level = 'normal'; // 打つときは、ふつうの手
    }
    intrigueWorth = INTRIGUE_WORTH[level] ?? INTRIGUE_WORTH.normal;
    tune = level === 'strong' ? STRONG_BY_PLAYERS[game.players.length] ?? NO_TUNE : NO_TUNE;
    try {
        if (game.pending) return choosePending(game, seat);
        if (game.phase === 'combat') return chooseCombat(game, seat);
        if (game.phase === 'turns') return chooseTurn(game, seat);
        return null;
    } finally {
        intrigueWorth = INTRIGUE_WORTH.normal;
        tune = NO_TUNE;
    }
}

// ヒント：ふつうの CPU と同じ手
export function suggest(game, seat) {
    return chooseCommand(game, seat, 'normal');
}

// 今打てる手をすべて（テストと、CPU が進めないときの逃げ道）
export function candidates(game, seat) {
    if (!game.actors().includes(seat)) return [];
    const p = game.players[seat];
    if (game.pending) return game.pending.options.map((_, index) => ({ type: 'choose', index }));
    if (game.phase === 'combat') {
        return [{ type: 'pass' }, ...p.intrigue.map((id, index) => ({ id, index })).filter(x => INTRIGUE_BY_ID[x.id].kind === 'combat' && !intrigueBlocked(p, x.id)).map(x => ({ type: 'combat', index: x.index }))];
    }
    const plots = p.intrigue.map((id, index) => ({ id, index })).filter(x => INTRIGUE_BY_ID[x.id].kind === 'plot' && !intrigueBlocked(p, x.id)).map(x => ({ type: 'plot', index: x.index }));
    if (game.stage === 'buy') {
        const slots = [...game.row.map((_, i) => i), ...RESERVE.map(c => c.id)];
        return [{ type: 'done' }, ...slots.filter(slot => {
            const cost = game.buyCost(slot);
            return cost !== null && cost <= p.persuasion;
        }).map(slot => ({ type: 'buy', slot })), ...plots];
    }
    return [{ type: 'reveal' }, ...game.legalPlacements(seat).map(m => ({ type: 'agent', ...m })), ...plots];
}

export function isCpuTurn(game) {
    const [seat] = game.actors();
    return !game.isOver() && seat !== undefined && !!game.players[seat].isCPU;
}

// CPU の席の手を1つ打つ。進んだら true
export function runCpuStep(game) {
    const [seat] = game.actors();
    if (seat === undefined || game.isOver()) return false;
    const command = chooseCommand(game, seat, game.players[seat].cpuLevel);
    if (command && game.applyCommand(seat, command)) return true;
    // 思わぬ形で通らなければ、いちばん単純な手から試す
    for (const c of candidates(game, seat)) {
        if (game.applyCommand(seat, c)) return true;
    }
    return false;
}
