/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（自分の手札・全員のコインと失った札・名乗りの履歴）だけを見て決める。ほかの人の手札や山はのぞかない
 * ゲームの乱数は使わない（使うと記録の再現がずれる）。はったりの迷いは、ゲームが持つ cpuSalt と状態から作った別の乱数で決める
 *
 * 相手が役割を持つ見込み：
 * - 見えている枚数（自分の手札と、全員の失った札）が3枚なら、その役割を名乗るのは確実な嘘
 * - そうでなければ、見えていない札（ほかの人の手札と山）から、その人の手札の枚数だけ引いて当たる確率を出す
 * - 前にも同じ役割を名乗っていて、名乗った役割の種類が手札の枚数以下なら、見込みを上げる
 *   手札の枚数より多くの種類を名乗っていれば、どれかは嘘なので下げる。嘘がばれたことがあれば下げる
 *
 * ふつう：持っている役割を使い、ときどきはったり（税・強奪）をする。確実な嘘と、見込みの低い名乗りにチャレンジし、
 *        自分が損をする名乗り（自分への暗殺・強奪、自分の行動へのブロック）には厳しくする。最後の1枚への暗殺は、伯爵夫人のはったりで防ぐ
 * つよい：ふつうと同じ見込みで、暗殺・強奪のはったりはせず、税のはったりは多め（公爵がなければ、手札2枚で8割・1枚で4割。ふつうは、確実な嘘にしかチャレンジしないので通りやすい）。
 *        暗殺・強奪・援助のブロックは（持っていなくても）積極的に名乗り、船長があれば公爵より強奪を先にし、チャレンジのしきい値は広め（見込み 0.15 未満）。試合で測って選んだ
 *        3人以上では、この手を、見えない札を配り直した仮の局面で最後まで打つ読み（searchCommand）で見直す
 * やさしい：1割ほどだけふつうの手を打ち、あとは選べる手からでたらめに選ぶ
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { ROLE_ORDER, ACTIONS, COPIES } from './roles.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
const EASY_SENSIBLE = 0.12; // やさしいが、ふつうの手を打つ割合
const LONG_GAME_TURNS = 40; // 1人あたりこの手番を超えたら、長引いた対局とみなす

// 保存や部屋の設定に残っている古い強さの名前も読めるようにする（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();
// ふつう・つよいの違い（bluff：自分の行動ではったりをする割合の倍率。bluffTax：税だけの倍率（なければ bluff と同じ）。block*：持っていなくてもブロックを名乗る割合。thr*：チャレンジする見込みのしきい値）
const BASE = {
    thrThird: null, threatCards: 10, threatCoins: 1, threatRich: 6, contessaMax: 0.6, stealMin: 2, stealMax: 0.75,
    assassinScale: 0.4, stealScale: 0.5, taxPlus: 0.06, lastScale: 0.6, lastAssassin: 0.5, aidCoins: 5, aidThr: 0.5, coupAt: 7,
    exchangeUnder: 4, duke: 5, assassin: 4.5, captain: 4, contessa: 3.5, ambassador: 2.5
};
const STRONG = { ...BASE, bluff: 0, bluffTax: 2, blockAssassin: 1, blockSteal: 0.6, blockAid: 0.8, thr: 0.15, thrMe: 0.15, stealFirst: true };
export const TUNE = {
    normal: { ...BASE, bluff: 1, blockAssassin: 0.3, blockSteal: 0.3, blockAid: 0.12, thr: 0.12, thrMe: 0.28 },
    // つよいは、残っている人数で使い分ける（2人・3〜4人・5〜6人）
    strong: { ...STRONG, thrThird: 0.15, threatCoins: 1.33, threatRich: 13.38, contessaMax: 0.4, stealMax: 0.56, taxPlus: 0.08, lastScale: 0.8, lastAssassin: 0.31, aidThr: 0.35, exchangeUnder: 3.35, duke: 3.72, assassin: 5.42, captain: 5.55, contessa: 3.01, bluffTax: 2.2, blockAssassin: 0.99, thr: 0.2, thrMe: 0.1 },
    strongMid: { ...STRONG, thrThird: 0.15, threatCards: 6.65, stealMin: 1, stealScale: 0.35, lastAssassin: 0.37, exchangeUnder: 5.15, contessa: 5.31, bluffTax: 1.82, blockSteal: 0.73 },
    strongMany: { ...STRONG, thrThird: 0.03, threatRich: 13.72, stealMax: 0.86, aidCoins: 3, assassin: 3.8, captain: 4.68, blockAid: 0.97 }
};
const strongFor = (count) => (count === 2 ? TUNE.strong : count <= 4 ? TUNE.strongMid : TUNE.strongMany);

const count = (list, item) => list.filter(x => x === item).length;

function choose(n, k) {
    if (k < 0 || k > n) return 0;
    let r = 1;
    for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1);
    return r;
}

// ビューから見た、役割ごとの見えていない枚数（ビューは作ったあと変わらないので、1回だけ数える）
const unseenCache = new WeakMap();
function unseenCounts(view) {
    let unseen = unseenCache.get(view);
    if (unseen) return unseen;
    unseen = {};
    for (const r of ROLE_ORDER) unseen[r] = COPIES;
    const see = (cards) => { for (const r of cards) if (unseen[r] > 0) unseen[r]--; };
    see(view.players[view.you].hand);
    for (const p of view.players) see(p.lost);
    unseenCache.set(view, unseen);
    return unseen;
}

// seat の人が role を持っている見込み（0〜1）。excludeLast：今の名乗りを履歴から除く
export function belief(view, seat, role, { excludeLast = false } = {}) {
    const unseen = unseenCounts(view);
    if (!unseen[role]) return 0;
    const total = ROLE_ORDER.reduce((s, r) => s + unseen[r], 0);
    const k = view.players[seat].cardCount;
    let b = 1 - choose(total - unseen[role], k) / choose(total, k);
    // 読みで何度も呼ぶので、一覧を作らずに1回でたどる
    const claims = view.claims[seat];
    const end = claims.length - (excludeLast ? 1 : 0);
    const kinds = [];
    let caught = false;
    for (let i = 0; i < end; i++) {
        const c = claims[i];
        if (c.result === 'caught') caught = true;
        if (c.result === null && c.kind !== 'deny' && !kinds.includes(c.role)) kinds.push(c.role);
    }
    if (kinds.includes(role)) {
        const honesty = Math.min(1, k / kinds.length);
        b += (0.85 - b) * honesty * 0.8;
    } else if (kinds.length >= k) {
        b *= 0.45; // 手札の枚数だけ、もうほかの役割を名乗っている
    }
    if (caught) b *= 0.8;
    return Math.min(0.97, b);
}

// CPU 用の乱数（ゲームの乱数とは別）
const cpuRandom = (game, seat) => createRandom((game.cpuSalt ^ Math.imul(game.commands.length + 1, 0x9E3779B1) ^ Math.imul(seat + 1, 0x85EBCA6B)) >>> 0);

// 相手の怖さ（クーと暗殺の相手を選ぶ）
const threat = (view, p, t) => p.cardCount * t.threatCards + p.coins * t.threatCoins + (p.coins >= 7 ? t.threatRich : 0);

function pickTarget(view, seats, adjust = () => 0, strong = TUNE.normal) {
    return [...seats].sort((a, b) => (threat(view, view.players[b], strong) + adjust(b)) - (threat(view, view.players[a], strong) + adjust(a)) || a - b)[0];
}

// ---- 手を選ぶ ----

// ヒント：人が答える番に、CPU（ふつう）が選ぶ操作。CPU と同じく、その人のビューだけで決める。手は打たない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCommand(game, seat, 'normal');
}

// search：つよいの読みの量（null なら読まずに、決まりの手だけで打つ）
export function chooseCommand(game, seat, level = game.players[seat].cpuLevel, search = SEARCH) {
    level = normalizeLevel(level);
    const doubters = level === 'strong' ? readDoubters(game) : null;
    const command = ruleCommand(game, seat, level, undefined, doubters);
    // 3人以上のつよいは、決まりで選んだ手を、仮の局面を最後まで打つ読みで見直す
    return search && level === 'strong' && command && game.players.length > 2 ? searchCommand(game, seat, command, search, doubters) : command;
}

// ---- 相手の見立て（つよい） ----
// 席ごとに、聞かれてチャレンジした割合を、少ないうちはふつうの割合に寄せて見積もる
// 返すのは、ふつうより多くチャレンジする分（0〜1）。そういう席がなければ null（これまでと同じ手になる）
const DOUBT = { usual: 0.1, weight: 10, margin: 0.05 };
function readDoubters(game) {
    if (!game.reads) return null;
    const extra = game.reads.map(r => {
        const rate = (r.doubts + DOUBT.usual * DOUBT.weight) / (r.asks + DOUBT.weight);
        return Math.max(0, rate - DOUBT.usual - DOUBT.margin) / (1 - DOUBT.usual);
    });
    return extra.some(x => x > 0) ? extra : null;
}

// ほかの生きている人がだれも疑ってこない見込み（余分に疑う分は2倍に数える）。はったりを、この割合に減らす
const unchallenged = (view, extra) => view.players.reduce((p, q) => (q.alive && q.id !== view.you ? p * (1 - Math.min(1, extra[q.id] * 2)) : p), 1);

// 決まり（しきい値と割合）だけで手を選ぶ
function ruleCommand(game, seat, level, view = createGameView(game, seat), doubters = null) {
    const rand = cpuRandom(game, seat);
    if (level === 'easy' && rand() >= EASY_SENSIBLE) return randomCommand(game, seat, view, rand);
    let strong = level === 'strong' ? strongFor(view.players.filter(p => p.alive).length) : TUNE.normal;
    if (level === 'strong' && doubters) {
        const free = unchallenged(view, doubters);
        // 最後の1枚の暗殺は、ブロックしなければ負けなので、そのまま名乗る（chooseBlock の下限）
        strong = { ...strong, bluffTax: strong.bluffTax * free, blockAssassin: strong.blockAssassin * free, blockSteal: strong.blockSteal * free, blockAid: strong.blockAid * free };
    }
    switch (view.phase) {
        case 'action': return chooseAction(view, rand, strong);
        case 'challengeAction': case 'challengeBlock': return chooseChallenge(view, rand, strong);
        case 'block': return chooseBlock(view, rand, strong);
        case 'lose': return { type: 'lose', role: worstCard(view.players[seat].hand, strong) };
        case 'exchange': return { type: 'exchange', keep: bestKeep([...view.players[seat].hand, ...view.drawn], view.players[seat].cardCount, strong) };
        default: return null;
    }
}

const pickOf = (list, rand) => list[Math.floor(rand() * list.length)];

// やさしい：選べる手からでたらめに選ぶ（評価はしない）
function randomCommand(game, seat, view, rand) {
    const hand = view.players[seat].hand;
    switch (view.phase) {
        case 'action': {
            const action = pickOf(game.legalActions(seat), rand);
            return { type: 'action', action, target: ACTIONS[action].target ? pickOf(game.targets(seat, action), rand) : null };
        }
        case 'challengeAction': case 'challengeBlock': return { type: rand() < 0.4 ? 'challenge' : 'allow' };
        case 'block': {
            const choice = pickOf(['allow', ...ACTIONS[view.turn.action].blockers], rand);
            return choice === 'allow' ? { type: 'allow' } : { type: 'block', role: choice };
        }
        case 'lose': return { type: 'lose', role: pickOf(hand, rand) };
        case 'exchange': {
            const pool = [...hand, ...view.drawn];
            const keep = [];
            while (keep.length < view.players[seat].cardCount) keep.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]);
            return { type: 'exchange', keep };
        }
        default: return null;
    }
}

function chooseAction(view, rand, strong) {
    const me = view.players[view.you];
    const hand = me.hand;
    const legal = view.legalActions;
    // 改革派の拡張では、狙える（違う派閥の）相手だけ
    const others = view.players.filter(p => p.alive && p.id !== me.id && canTarget(view, me.id, p.id)).map(p => p.id);
    const unseen = unseenCounts(view);
    const has = (role) => hand.includes(role);
    const act = (action, target = null) => ({ type: 'action', action, target });

    if (legal.length === 1) return act('coup', pickTarget(view, others, undefined, strong));
    if (me.coins >= strong.coupAt) return act('coup', pickTarget(view, others, undefined, strong));
    // 奪い合いやブロックが続いて長引いたら、収入を重ねてクーで決める
    if (view.turnNumber > view.players.length * LONG_GAME_TURNS) return act('income');

    if (view.reformation) {
        const reform = chooseReform(view, rand, strong);
        if (reform) return reform;
    }

    // 暗殺：伯爵夫人を持っていそうな相手は避ける
    const bluffTax = (me.cardCount === 1 ? 0.2 : 0.4) * (strong.bluffTax ?? strong.bluff);
    const bluffSteal = (me.cardCount === 1 ? 0.2 : 0.4) * (strong.bluffSteal ?? strong.bluff);
    const bluffAssassin = (me.cardCount === 1 ? 0.2 : 0.4) * (strong.bluffAssassin ?? strong.bluff);
    if (me.coins >= (strong.assassinMin ?? 3) && (has('assassin') || (unseen.assassin && rand() < bluffAssassin * strong.assassinScale))) {
        const target = pickTarget(view, others, id => -belief(view, id, 'contessa') * 20, strong);
        if (belief(view, target, 'contessa') < strong.contessaMax) return act('assassinate', target);
    }
    // 強奪：2コイン以上持っていて、ブロックしそうにない相手
    // ブロックされ続けると進まないので、船長か大使を持っていそうな相手からは奪わない
    // 最近（全員が2周するうち）に、強奪を船長か大使でブロックした人も外す
    const blocksSteal = (id) => belief(view, id, 'captain') + belief(view, id, 'ambassador');
    const recent = view.turnNumber - view.players.length * 2;
    const blockedLately = (id) => view.claims[id].some(c => c.kind === 'block' && c.turn > recent && (c.role === 'captain' || c.role === 'ambassador'));
    const stealTargets = others.filter(id => view.players[id].coins >= strong.stealMin && blocksSteal(id) < strong.stealMax && !blockedLately(id));
    const stealFrom = stealTargets.length ? pickTarget(view, stealTargets, id => view.players[id].coins * 3 - (belief(view, id, 'captain') + belief(view, id, 'ambassador')) * 15, strong) : null;
    if (has('duke') && !(strong.stealFirst && has('captain') && stealFrom !== null)) return act('tax');
    if (has('captain') && stealFrom !== null) return act('steal', stealFrom);
    // はったり
    if (unseen.duke && rand() < bluffTax) return act('tax');
    if (stealFrom !== null && unseen.captain && rand() < bluffSteal * strong.stealScale) return act('steal', stealFrom);
    if (has('ambassador') && ((hand.length === 2 && (hand[0] === hand[1] || hand.every(r => strong[r] < strong.exchangeUnder))))) return act('exchange');
    // 援助：だれかが公爵を名乗っていれば、ブロックされやすいので収入
    const dukeClaimed = others.some(id => belief(view, id, 'duke') > strong.aidThr);
    if (!dukeClaimed) return act('foreignAid');
    return act('income');
}

// view で a が b を狙えるか（ゲームの opposes と同じ）
function canTarget(view, a, b) {
    if (!view.reformation || view.players[a].faction !== view.players[b].faction) return true;
    return new Set(view.players.filter(p => p.alive).map(p => p.faction)).size === 1;
}

// 改革派の拡張だけの手。使わないなら null
function chooseReform(view, rand, strong) {
    const me = view.players[view.you];
    // 最後の1枚でクーが届くなら、相手の多くと同じ派閥になって身を守る
    if (me.cardCount === 1 && me.coins >= 1 && view.legalActions.includes('convert')) {
        const others = view.players.filter(p => p.alive && p.id !== me.id);
        const rich = others.filter(p => p.coins >= 7);
        const now = rich.filter(p => p.faction !== me.faction).length;
        const after = rich.filter(p => p.faction === me.faction).length;
        // 変えると全員が同じ派閥になるなら、制限がなくなるので意味がない
        const allSame = others.every(p => p.faction !== me.faction);
        if (!allSame && after < now && rand() < 0.6) return { type: 'action', action: 'convert', target: me.id };
    }
    if (view.legalActions.includes('embezzle') && view.reserve >= 2) {
        if (!me.hand.includes('duke')) return { type: 'action', action: 'embezzle', target: null };
        if (view.reserve >= 4 && rand() < 0.2 * strong.bluff) return { type: 'action', action: 'embezzle', target: null };
    }
    return null;
}

function chooseChallenge(view, rand, strong) {
    const t = view.turn;
    // 横領：公爵を持っていそうな人の「公爵はない」を疑う
    if (t.deny && view.phase === 'challengeAction') {
        const has = belief(view, t.actor, t.deny, { excludeLast: true });
        const careful = view.players[view.you].cardCount === 1 ? 0.1 : 0;
        return has > 0.7 + careful + rand() * 0.05 ? { type: 'challenge' } : { type: 'allow' };
    }
    const me = view.players[view.you];
    const onBlock = view.phase === 'challengeBlock';
    const claimant = onBlock ? t.blocker : t.actor;
    const role = onBlock ? t.blockRole : t.claim;
    const b = belief(view, claimant, role, { excludeLast: true });
    const allow = { type: 'allow' };
    if (b === 0) return { type: 'challenge' };
    const againstMe = onBlock ? t.actor === me.id : t.target === me.id;
    // 3人以上：自分に関係のない名乗りを疑う基準
    let threshold = view.players.filter(p => p.alive).length > 2 ? strong.thrThird ?? strong.thr : strong.thr;
    if (againstMe) threshold = strong.thrMe;
    // 最後の1枚を暗殺される：伯爵夫人がなければ、あやしい暗殺者にはチャレンジする（通れば負け）
    if (!onBlock && t.action === 'assassinate' && t.target === me.id && me.cardCount === 1 && !me.hand.includes('contessa')) {
        threshold = strong.lastAssassin;
    }
    if (!onBlock && t.action === 'tax' && view.players[t.actor].coins >= 4) threshold += strong.taxPlus;
    if (me.cardCount === 1 && threshold < 0.5) threshold *= strong.lastScale;
    return b < threshold - rand() * 0.05 ? { type: 'challenge' } : allow;
}

function chooseBlock(view, rand, strong) {
    const t = view.turn;
    const me = view.players[view.you];
    const blockers = ACTIONS[t.action].blockers;
    const real = blockers.find(r => me.hand.includes(r));
    if (real) return { type: 'block', role: real };
    const unseen = unseenCounts(view);
    const possible = blockers.filter(r => unseen[r] > 0);
    if (!possible.length) return { type: 'allow' };
    const role = possible.sort((a, b) => unseen[b] - unseen[a])[0];
    let rate = 0;
    if (t.action === 'assassinate') rate = me.cardCount === 1 ? Math.max(0.9, strong.blockAssassin) : strong.blockAssassin;
    else if (t.action === 'steal' && me.coins >= 2) rate = strong.blockSteal;
    else if (t.action === 'foreignAid' && view.players[t.actor].coins >= strong.aidCoins) rate = strong.blockAid;
    return rand() < rate ? { type: 'block', role } : { type: 'allow' };
}

function worstCard(hand, value) {
    return [...hand].sort((a, b) => value[a] - value[b])[0];
}

// 残す札：価値の高い順。同じ役割の2枚目は低く見る
function bestKeep(pool, n, value) {
    const keep = [];
    const rest = [...pool];
    while (keep.length < n) {
        rest.sort((a, b) => (value[b] - (keep.includes(b) ? 3 : 0)) - (value[a] - (keep.includes(a) ? 3 : 0)));
        keep.push(rest.shift());
    }
    return keep;
}

// ---- 読み（3人以上のつよい） ----
// 見えない札（ほかの人の手札・山・交換で引かれた札）は、本当の並びを使わず、見えていない札から配り直して仮の局面を作る。
// 仮の局面ごとに候補の手を打ち、自分は決まりの手、ほかは「ふつう」で最後まで進めて、勝ちの多い手を選ぶ。打ち切りは対局の数で決める

// rollouts：1手あたりの仮の対局の数の目安、minWorlds：配り直しの最少の数
const SEARCH = { rollouts: 300, minWorlds: 30 };
// オンラインは、1回の呼び出しで CPU が続けて打つので少なくする
export const ONLINE_SEARCH = { rollouts: 100, minWorlds: 10 };
const SEARCH_MARGIN = 1;     // 決まりの手より、ばらつきのこの倍を超えてよいときだけ乗り換える
const DOUBTER_MARGIN = 2;     // よく疑う席があるときは、乗り換える条件をこの倍にする
const LIE_WEIGHT = 0.4;      // 名乗った役割を持っていない配り方は、この重みで数える
const ROLLOUT_STEPS = 400;

function copyGame(game) {
    const copy = Object.assign(Object.create(Object.getPrototypeOf(game)), game);
    copy.players = game.players.map(p => ({ ...p, hand: [...p.hand], lost: [...p.lost] }));
    copy.deck = [...game.deck];
    copy.turn = game.turn && { ...game.turn };
    copy.waiting = [...game.waiting];
    copy.losses = [...game.losses];
    copy.drawn = [...game.drawn];
    copy.claims = game.claims.map(list => list.map(c => ({ ...c })));
    copy.logs = [];
    copy.events = [];
    copy.reads = null;
    copy.commands = new Array(game.commands.length);
    return copy;
}

// seat から見えない札を配り直した仮の局面と、その重み
function guessWorld(game, seat, rand) {
    const world = copyGame(game);
    const mine = game.phase === 'exchange' && game.turn.actor === seat;
    const seen = [...game.players[seat].hand, ...game.players.flatMap(p => p.lost), ...(mine ? game.drawn : [])];
    const pool = ROLE_ORDER.flatMap(r => Array(Math.max(0, COPIES - count(seen, r))).fill(r));
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    let weight = 1;
    world.players.forEach(p => {
        if (p.id === seat || !p.hand.length) return;
        p.hand = pool.splice(0, p.hand.length);
        const claimed = new Set(world.claims[p.id].filter(c => c.result === null && c.kind !== 'deny').map(c => c.role));
        claimed.forEach(r => { if (!p.hand.includes(r)) weight *= LIE_WEIGHT; });
    });
    if (game.phase === 'exchange' && !mine) world.drawn = pool.splice(0, game.drawn.length);
    world.deck = pool;
    world.cpuSalt = (rand() * 4294967296) >>> 0;
    return { world, weight };
}

function candidates(game, seat) {
    const hand = game.players[seat].hand;
    const t = game.turn;
    switch (game.phase) {
        case 'action': return game.legalActions(seat).flatMap(action => (ACTIONS[action].target
            ? game.targets(seat, action).map(target => ({ type: 'action', action, target }))
            : [{ type: 'action', action, target: null }]));
        case 'block': return [{ type: 'allow' }, ...ACTIONS[t.action].blockers.map(role => ({ type: 'block', role }))];
        case 'lose': return [...new Set(hand)].map(role => ({ type: 'lose', role }));
        case 'exchange': {
            const pool = [...hand, ...game.drawn];
            const keeps = new Map();
            pool.forEach((a, i) => {
                if (hand.length === 1) keeps.set(a, [a]);
                else pool.slice(i + 1).forEach(b => keeps.set([a, b].sort().join(), [a, b]));
            });
            return [...keeps.values()].map(keep => ({ type: 'exchange', keep }));
        }
        default: return [];
    }
}

const commandKey = (c) => [c.type, c.action, c.target, c.role, c.keep && [...c.keep].sort().join()].join('|');

// 仮の対局で使う軽いビュー（createGameView のうち、決まりの手が読む項目だけ。読むだけなので、写しは作らない）
function playoutView(game, seat) {
    const t = game.turn;
    const acting = game.phase === 'action' && game.current === seat;
    return {
        you: seat,
        players: game.players.map(p => ({
            id: p.id, coins: p.coins, cardCount: p.hand.length, hand: p.id === seat ? p.hand : null, lost: p.lost, alive: p.hand.length > 0, faction: p.faction
        })),
        reformation: game.reformation,
        reserve: game.reserve,
        turnNumber: game.turnNumber,
        phase: game.phase,
        turn: t ? { actor: t.actor, action: t.action, target: t.target, blocker: t.blocker, blockRole: t.blockRole, claim: ACTIONS[t.action].claim, deny: ACTIONS[t.action].deny } : null,
        drawn: game.phase === 'exchange' && t.actor === seat ? game.drawn : null,
        legalActions: acting ? game.legalActions(seat) : [],
        claims: game.claims
    };
}

// 仮の対局のほかの人：ふつうの決まりで打ち、よくチャレンジする席は、その分だけ余分にチャレンジする
function opponentCommand(game, seat, doubters) {
    const answer = ruleCommand(game, seat, 'normal', playoutView(game, seat));
    if (!doubters?.[seat] || answer?.type !== 'allow' || (game.phase !== 'challengeAction' && game.phase !== 'challengeBlock')) return answer;
    const rand = createRandom((game.cpuSalt ^ Math.imul(game.commands.length + 3, 0x2C1B3C6D) ^ Math.imul(seat + 1, 0x297A2D39)) >>> 0);
    return rand() < doubters[seat] ? { type: 'challenge' } : answer;
}

// 仮の局面で command を打ってから最後まで進め、seat が勝てば 1
function playout(world, seat, command, createRandomFor, doubters) {
    const game = copyGame(world);
    game.random = createRandomFor(world.cpuSalt);
    // 仮の対局では、記録と演出を残さない
    game.log = game.emit = () => {};
    if (!game.applyCommand(seat, command)) return null;
    for (let n = 0; n < ROLLOUT_STEPS && !game.isOver() && game.players[seat].hand.length; n++) {
        const next = game.actors()[0];
        const answer = next === seat ? ruleCommand(game, next, 'strong', playoutView(game, next), doubters) : opponentCommand(game, next, doubters);
        if (!answer || !game.applyCommand(next, answer)) break;
    }
    return game.isOver() && game.winner === seat ? 1 : 0;
}

function searchCommand(game, seat, base, search, doubters) {
    // チャレンジするかは、読みで変えない。仮の局面の相手ははったりをするので、正直な相手の名乗りを嘘と読んで外す（測ると、決まりの手のほうがはっきり強い）
    if (game.phase === 'challengeAction' || game.phase === 'challengeBlock') return base;
    // 持っている役割でのブロックは、そのまま名乗る
    if (base.type === 'block' && game.players[seat].hand.includes(base.role)) return base;
    const list = candidates(game, seat);
    if (list.length < 2) return base;
    const rand = createRandom((game.cpuSalt ^ Math.imul(game.commands.length + 7, 0x9E3779B1) ^ Math.imul(seat + 1, 0x27D4EB2F)) >>> 0);
    const baseKey = commandKey(base);
    const stats = list.map(command => ({ command, key: commandKey(command), total: 0, diff: 0, diff2: 0 }));
    const baseIndex = Math.max(0, stats.findIndex(s => s.key === baseKey));
    const worlds = Math.max(search.minWorlds, Math.round(search.rollouts / list.length));
    for (let k = 0; k < worlds; k++) {
        const { world, weight } = guessWorld(game, seat, rand);
        const results = stats.map(s => playout(world, seat, s.command, createRandom, doubters));
        results.forEach((r, i) => {
            if (r === null) return;
            const d = (r - (results[baseIndex] ?? 0)) * weight;
            stats[i].total += weight;
            stats[i].diff += d;
            stats[i].diff2 += d * d;
        });
    }
    let best = base;
    let bestGain = 0;
    for (const s of stats) {
        if (!s.total || s.key === baseKey) continue;
        const gain = (s.diff - SEARCH_MARGIN * (doubters ? DOUBTER_MARGIN : 1) * Math.sqrt(s.diff2)) / s.total;
        if (gain > bestGain) {
            bestGain = gain;
            best = s.command;
        }
    }
    return best;
}

// ---- 進める ----

// 答えを待っている CPU（席の順で最初の人）
export function nextCpuSeat(game) {
    return game.actors().find(seat => game.players[seat].isCPU) ?? null;
}

export function isCpuTurn(game) {
    return !game.isOver() && nextCpuSeat(game) !== null;
}

// 答えを待っている CPU に1手打たせる。思わぬ選択を求められたら、いちばん単純な手で進める
export function runCpuStep(game, seat = nextCpuSeat(game), level, search) {
    if (seat === null) return null;
    const command = chooseCommand(game, seat, level, search);
    if (command && game.applyCommand(seat, command)) return command;
    const p = game.players[seat];
    const fallbacks = [{ type: 'allow' }, { type: 'lose', role: p.hand[0] }, { type: 'exchange', keep: [...p.hand] },
        { type: 'action', action: game.legalActions(seat).includes('coup') ? 'coup' : 'income', target: game.targets(seat, 'coup')[0] }];
    for (const fallback of fallbacks) {
        if (fallback.action === 'income') delete fallback.target;
        if (game.applyCommand(seat, fallback)) return fallback;
    }
    return null;
}

