/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - ビッド：手札の強さ（A・K・長いスペード・短いスートの切り札での取り）から取れるトリック数を見積もる。
 *   とても弱い手はニルにする
 * - 出す：組の目標（ビッドの合計）に足りているかで、取りにいくか、取らずに逃げるか（バッグを増やさない）を決める
 *   - ニルの本人は、取らない札を選ぶ。相方がニルのときは、相方の代わりにトリックを取る
 * - 個人戦は味方がいない。自分のビッドに足りているかで決め、ほかの3人を相手にする
 * - easy（やさしい）は、ビッドは単純な数え方、出す札は85%がでたらめで、15% だけふつうの決め方で選ぶ
 * - normal（ふつう）は、手札と場の札だけで決める。出た札は覚えず、ときどき誤る
 * - strong（つよい）は、出た札を覚え（まだ出ていない札・スートを切らした人）、相方の札が取れるかを見て無駄に重ねず、
 *   相手のニルは取らせにいき、相手の目標を外させ、誤りがない（ヒントにも使う）
 */

import { suitOf, rankOf, beats, partnerOf, trickWinner, TRUMP, RANKS, SUITS, PLAYERS, HAND_SIZE } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { bidNoise: 0.7, blunder: 0.08, memory: false },
    strong: { bidNoise: 0, blunder: 0, memory: true },
    random: { random: true } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// やさしいは、1手ごとに「でたらめ」か「ふつう」かを引く
const resolve = (profile, random) => (profile.sensible === undefined ? profile : random() < profile.sensible ? PROFILES.normal : PROFILES.random);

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
    const random = cpuRandom(game, seat);
    if (view.phase === 'bid') return { type: 'bid', bid: decideBid(view, random, profile) };
    return { type: 'play', card: decidePlay(view, random, profile) };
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
    if (game.phase === 'bid') return game.applyCommand(seat, { type: 'bid', bid: 3 });
    return game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[0] });
}

const lowest = (cards) => cards.reduce((a, b) => (rankOf(b) < rankOf(a) ? b : a));
const highest = (cards) => cards.reduce((a, b) => (rankOf(b) > rankOf(a) ? b : a));
const ofSuit = (cards, suit) => cards.filter(c => suitOf(c) === suit);
const nonTrump = (cards) => cards.filter(c => suitOf(c) !== TRUMP);

// ---- ビッド ----

// 手札から、取れるトリック数を見積もる（小数）
export function estimateTricks(hand) {
    const spades = ofSuit(hand, TRUMP);
    const n = spades.length;
    const has = (suit, rank) => hand.includes(rank + suit);
    let est = 0;
    if (has('S', 'A')) est += 1;
    if (has('S', 'K')) est += n >= 2 ? 0.85 : 0.35;
    if (has('S', 'Q')) est += n >= 3 ? 0.6 : 0.2;
    if (has('S', 'J')) est += n >= 4 ? 0.4 : 0.1;
    if (has('S', 'T')) est += n >= 5 ? 0.3 : 0;
    est += Math.max(0, n - 4) * 0.9; // 長いスペードは、高くなくても切り札として取れる
    let ruff = 0;
    SUITS.filter(s => s !== TRUMP).forEach(suit => {
        const len = ofSuit(hand, suit).length;
        if (has(suit, 'A')) est += 0.95;
        if (has(suit, 'K')) est += len >= 2 ? (has(suit, 'A') ? 0.8 : 0.55) : 0.2;
        if (has(suit, 'Q')) est += len >= 3 ? (has(suit, 'K') ? 0.4 : 0.25) : 0;
        // 短いスートは、切り札で切って取れる
        if (n >= 2) ruff += len === 0 ? 1 : len === 1 ? 0.55 : len === 2 && n >= 3 ? 0.2 : 0;
    });
    est += Math.min(ruff, Math.max(0, n - 1.5));
    return est;
}

// ニルにしてよいほど弱い手か。risk：取らされそうな札の重さ
export function nilRisk(hand) {
    let risk = 0;
    SUITS.forEach(suit => {
        const cards = ofSuit(hand, suit).sort((a, b) => rankOf(a) - rankOf(b));
        cards.forEach((card, i) => {
            const rank = rankOf(card);
            const floor = suit === TRUMP ? 8 : 9; // これより高い札が、取らされやすい
            if (rank <= floor) return;
            // 下に低い札が多いほど、取られる側にまわれる（守りがある）
            risk += (rank - floor) / 5 / (1 + i * 0.9);
        });
    });
    return risk;
}

// 単純な数え方（やさしい用）：A と K と、長いスペード
const naiveBid = (hand) => hand.filter(c => 'AK'.includes(c[0])).length + Math.max(0, ofSuit(hand, TRUMP).length - 3);

export function decideBid(view, random, profile = PROFILES.normal) {
    profile = resolve(profile, random);
    const hand = view.hand;
    if (profile.random) return Math.max(1, Math.min(HAND_SIZE, naiveBid(hand) + Math.floor(random() * 3) - 1));
    const you = view.you;
    const partner = view.solo ? null : view.players[partnerOf(you)];
    const bids = view.players.filter(p => p.bid !== null && p.id !== you).map(p => p.bid);
    const est = estimateTricks(hand) + (random() * 2 - 1) * profile.bidNoise;
    const risk = nilRisk(hand);
    const spadeHigh = ofSuit(hand, TRUMP).filter(c => rankOf(c) >= 11).length;
    if (profile.memory) {
        // つよい：相方がニルでなく、手が十分に弱ければニル。2人ともニルにはしない
        if (partner?.bid !== 0 && est < 1.3 && risk < 1.5 && spadeHigh === 0) return 0;
        let bid = Math.max(1, Math.round(est + (partner?.bid === 0 ? 0.4 : 0)));
        const others = bids.filter(b => b > 0).reduce((s, b) => s + b, 0);
        if (others + bid >= HAND_SIZE + 1) bid = Math.max(1, bid - 1);
        return Math.min(HAND_SIZE, bid);
    }
    if (est < 1.1 && risk < 2 && spadeHigh === 0) return 0;
    return Math.min(HAND_SIZE, Math.max(1, Math.round(est)));
}

// ---- 出す ----

// 場の状況をまとめる
function situation(view) {
    if (view.solo) return soloSituation(view);
    const you = view.you;
    const partner = partnerOf(you);
    const me = view.players[you];
    const mate = view.players[partner];
    const opps = [(you + 1) % PLAYERS, (you + 3) % PLAYERS];
    const active = (p) => p.bid === 0 && p.tricks === 0; // まだニルが生きている
    const contractOf = (a, b) => [a, b].filter(p => p.bid > 0).reduce((s, p) => s + p.bid, 0);
    const contract = contractOf(me, mate);
    const taken = me.tricks + mate.tricks;
    const oppA = view.players[opps[0]];
    const oppB = view.players[opps[1]];
    const oppContract = contractOf(oppA, oppB);
    const oppTaken = oppA.tricks + oppB.tricks;
    return {
        you, partner, opps,
        nilSelf: active(me),
        nilMate: active(mate),
        nilOpps: opps.filter(s => active(view.players[s])),
        need: contract > 0 ? contract - taken : 0,
        oppNeed: oppContract > 0 ? oppContract - oppTaken : 0,
        tricksLeft: HAND_SIZE - view.trickNo + 1
    };
}

// 個人戦の状況：味方はいない（partner は -1）。相手の残りは、まだ足りない人の合計
function soloSituation(view) {
    const you = view.you;
    const me = view.players[you];
    const opps = [1, 2, 3].map(i => (you + i) % PLAYERS);
    const active = (p) => p.bid === 0 && p.tricks === 0;
    return {
        you, partner: -1, opps, solo: true,
        nilSelf: active(me),
        nilMate: false,
        nilOpps: opps.filter(s => active(view.players[s])),
        need: me.bid > 0 ? me.bid - me.tricks : 0,
        oppNeed: opps.reduce((sum, s) => sum + Math.max(0, (view.players[s].bid ?? 0) - view.players[s].tricks), 0),
        tricksLeft: HAND_SIZE - view.trickNo + 1
    };
}

// 出た札の記憶（つよいだけが使う）：まだ出ていない札と、スートを切らした人
function memoryOf(view) {
    const seen = new Set([...view.hand, ...view.plays.map(p => p.card)]);
    const unseen = (suit) => RANKS.map(r => r + suit).filter(c => !seen.has(c));
    const voids = Array.from({ length: PLAYERS }, () => new Set());
    for (let i = 0; i < view.plays.length; i += PLAYERS) {
        const group = view.plays.slice(i, i + PLAYERS);
        const led = suitOf(group[0].card);
        group.slice(1).forEach(p => { if (suitOf(p.card) !== led) voids[p.seat].add(led); });
    }
    return { unseen, voids };
}

// 場の札のうち、今のところ勝っている札
const currentWinner = (trick) => trick.find(t => t.seat === trickWinner(trick));

// そのトリックでの強さ（低い順に並べて、一番安く勝つ札を選ぶのに使う）
const power = (card, led) => (suitOf(card) === TRUMP ? 100 : suitOf(card) === led ? 0 : -100) + rankOf(card);
const cheapest = (cards, led) => cards.reduce((a, b) => (power(b, led) < power(a, led) ? b : a));

// 捨てる札（取りにいくとき）：切り札と高い札は残し、短いスートの低い札から
function discardLow(cards, hand) {
    const side = nonTrump(cards);
    const pool = side.length > 0 ? side : cards;
    const count = (c) => ofSuit(hand, suitOf(c)).length;
    return pool.reduce((a, b) => (count(b) < count(a) || (count(b) === count(a) && rankOf(b) < rankOf(a)) ? b : a));
}

export function decidePlay(view, random, profile = PROFILES.normal) {
    const legal = view.legal;
    if (legal.length === 1) return legal[0];
    profile = resolve(profile, random);
    if (profile.random || random() < profile.blunder) return legal[Math.floor(random() * legal.length)];
    const s = situation(view);
    const memory = profile.memory ? memoryOf(view) : null;
    s.wantWin = wantsToWin(s, profile);
    return view.trick.length === 0 ? chooseLead(view, s, memory) : chooseFollow(view, s, memory);
}

// この手番で、トリックを取りたいか
function wantsToWin(s, profile) {
    if (s.nilSelf) return false;
    if (s.nilMate) return true;
    if (s.need > 0) return true;
    // 目標は足りている。つよいは、相手がまだ目標に届いていなければ取って外させ、そうでなければバッグを避ける
    // 個人戦は相手の合計が残りぎりぎりのときだけ外させにいく（早くから取るとバッグがたまる）
    return profile.memory && s.oppNeed > 0 && s.oppNeed <= s.tricksLeft && (!s.solo || s.oppNeed >= s.tricksLeft - 2);
}

// 取れる札（これより高い札が、まだ出ていないほかの人の手にない）
function isBoss(card, view, memory) {
    const suit = suitOf(card);
    if (!memory) return rankOf(card) === 14 && suit !== TRUMP;
    const higher = memory.unseen(suit).filter(c => rankOf(c) > rankOf(card));
    if (higher.length > 0) return false;
    if (suit === TRUMP) return true;
    // 切り札で切られないか：まだ出ていないスペードがあって、切らしていそうな人がいる
    if (memory.unseen(TRUMP).length === 0) return true;
    const opponents = (view.solo ? [1, 2, 3] : [1, 3]).map(i => (view.you + i) % PLAYERS);
    return !opponents.some(seat => memory.voids[seat].has(suit));
}

function chooseLead(view, s, memory) {
    const legal = view.legal;
    const hand = view.hand;
    const side = nonTrump(legal);
    const quiet = () => lowest(side.length > 0 ? side : legal);
    if (s.nilSelf) return lowest(side.length > 0 ? side : legal);
    if (!s.wantWin) {
        // 取りたくない：一番低い札（強いときは、短いスートの低い札から出して、切らす）
        if (memory && side.length > 0) {
            const count = (c) => ofSuit(hand, suitOf(c)).length;
            return side.reduce((a, b) => (rankOf(b) < rankOf(a) - 1 || (Math.abs(rankOf(b) - rankOf(a)) <= 1 && count(b) < count(a)) ? b : a));
        }
        return quiet();
    }
    const bosses = legal.filter(c => isBoss(c, view, memory));
    const sideBosses = nonTrump(bosses);
    if (sideBosses.length > 0) return highest(sideBosses);
    if (bosses.length > 0) return highest(bosses);
    if (s.nilMate) return highest(side.length > 0 ? side : legal);
    return quiet();
}

function chooseFollow(view, s, memory) {
    const legal = view.legal;
    const hand = view.hand;
    const trick = view.trick;
    const led = suitOf(trick[0].card);
    const winning = currentWinner(trick);
    const last = trick.length === PLAYERS - 1;
    const win = legal.filter(c => beats(c, winning.card, led));
    const lose = legal.filter(c => !beats(c, winning.card, led));
    const remaining = [0, 1, 2, 3].filter(seat => seat !== s.you && !trick.some(t => t.seat === seat));
    const partnerWinning = winning.seat === s.partner;

    // ニルの本人：取らない札を出す。出せるなら、取られない中で一番高い札（危ない札から手放す）
    if (s.nilSelf) {
        if (lose.length > 0) {
            const side = nonTrump(lose);
            return highest(side.length > 0 && suitOf(lose[0]) !== led ? side : lose);
        }
        return cheapest(win, led);
    }

    // 相方がニル：自分が取って、相方に取らせない
    if (s.nilMate) {
        if (win.length > 0) return cheapest(win, led);
        return lowest(lose);
    }

    // 相手のニル（つよい）：取らせにいく。ニルの人が取っているなら、重ねずに低い札を出す
    if (memory && s.nilOpps.length > 0) {
        const oppNilWinning = s.nilOpps.includes(winning.seat);
        const nilToPlay = remaining.filter(seat => s.nilOpps.includes(seat));
        if (oppNilWinning || nilToPlay.length > 0) return lose.length > 0 ? lowest(lose) : lowest(legal);
    }

    // 取れるかどうかを、あとの人が上回らないかで見る（味方の席はないので、個人戦は残り全員が相手）（つよいは記憶で、ふつうは札の高さで）
    const safeAgainstRest = (card) => {
        if (last) return true;
        if (!memory) return rankOf(card) >= 13 || (suitOf(card) === TRUMP && rankOf(card) >= 12);
        const later = remaining.filter(seat => seat !== s.partner);
        if (later.length === 0) return true;
        const suit = suitOf(card);
        const higher = memory.unseen(suit).filter(c => rankOf(c) > rankOf(card));
        if (higher.length > 0 && later.some(seat => !memory.voids[seat].has(suit) || suit === TRUMP)) return false;
        if (suit !== TRUMP && suit === led && memory.unseen(TRUMP).length > 0 && later.some(seat => memory.voids[seat].has(led))) return false;
        return true;
    };

    if (partnerWinning && s.wantWin) {
        // 相方が取れそうなら、重ねない
        if (safeAgainstRest(winning.card)) return discardLow(lose.length > 0 ? lose : legal, hand);
        const safe = win.filter(safeAgainstRest);
        if (safe.length > 0) return cheapest(safe, led);
        return discardLow(lose.length > 0 ? lose : legal, hand);
    }
    if (partnerWinning) {
        // 取りたくない：相方が取るのを止められない。高い札から手放す
        const pool = lose.length > 0 ? lose : legal;
        const side = nonTrump(pool);
        return highest(side.length > 0 ? side : pool);
    }
    if (s.wantWin) {
        if (win.length === 0) return discardLow(lose, hand);
        const safe = win.filter(safeAgainstRest);
        if (safe.length > 0) return cheapest(safe, led);
        // 取れても、あとで上回られそうなら、低い札は無駄にしない
        const cheap = cheapest(win, led);
        if (memory && rankOf(cheap) < 10 && suitOf(cheap) !== TRUMP && lose.length > 0) return discardLow(lose, hand);
        return cheap;
    }
    // 取りたくない：取られない中で一番高い札。取るしかなければ、一番安く取る
    if (lose.length > 0) {
        const side = nonTrump(lose);
        return highest(side.length > 0 && suitOf(lose[0]) !== led ? side : lose);
    }
    return cheapest(win, led);
}

// ヒント：人が操作する番（ビッド・出す札）に、CPU（揺れのない設定）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
