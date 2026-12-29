/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（相手の手札と山の中身はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - strong（つよい）：見えていない札を何度も配り直し、手ごとに回の終わりまで試し打ちして選ぶ（search.js）。下のヒントの見積もりも足して比べる
 * - hint（ヒント）：試し打ちをせず、相手2人の取った札から役を読んで選ぶ
 *   - 自分の役の見込み（できた役の点と、あと何枚かで重みを付けた点）から、相手の見込みを引いた差が、一番大きくなる手を選ぶ
 *     （一番危ない相手を重く数える。自分が取れば相手の役がつぶれる札も、これで高くなる）
 *   - 場に置く札は、相手のだれかに取られたときの損が小さいもの（同じ月の残りが見えている札は安全）
 *   - 続けるのは、7点未満で、手札が3枚以上あり、自分にあと1枚の役があり、だれも続けておらず、相手に見込みがないときだけ
 * - normal（ふつう）：札の種類の値打ち（光 > タネ・短冊 > カス）と、自分の役の候補で選び、ときどきでたらめに選ぶ。相手の札は見ない
 * - easy（やさしい）：ほとんどでたらめに選び、15% だけふつうの決め方で選ぶ。始めたばかりの人のように、役ができたら必ずこいこいする
 */

import { kindOf, monthOf, DECK } from './cards.js';
import { calcYaku, reachYaku, HIKARI, RAIN, INOSHIKACHO, AKATAN, AOTAN, HANAMI, TSUKIMI, COUNT_NEED, DOUBLE_FROM } from './yaku.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { choose } from './search.js';

export const PROFILES = {
    easy: { sensible: 0.15, alwaysKoi: true }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ。こいこいは必ず
    normal: { aware: false, blunder: 0.3 },
    // search：試し打ちの回数の合計・最初に全部の手に使う割合・残す手の数・読みの中の打ち方の揺れ・
    // ほかの人の上がりを引く重み・最後の回の勝ちの加点・手の見積もりを足す重み
    strong: { aware: true, blunder: 0, search: { rollouts: 4000, first: 0.4, keepers: 3, noise: 2, against: 0.6, win: 5, prior: 0.3 } },
    hint: { aware: true, blunder: 0 }, // ヒントの決め方（試し打ちをしない。選べる強さではない）
    random: { random: true } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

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
    return game.applyCommand(seat, game.legalFor(seat)[0]);
}

// ヒント：今のおすすめの操作（選んだ CPU の強さには左右されない）。操作する番でなければ null
export function suggest(game, seat) {
    if (!game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.hint);
}

// ---- 役の見込み ----

const DRY = HIKARI.filter(id => id !== RAIN);
const SET_WEIGHT = [1, 0.45, 0.16, 0.05]; // 足りない枚数ごとの重み
const weight = (missing) => SET_WEIGHT[missing] ?? 0;
const KIND_VALUE = { hikari: 4, tane: 2, tan: 2, kasu: 1 };

// mine の札を持つ人の、役の見込みの点（theirs はほかの人が取った札。取られた札を含む役はできない）
export function potential(mine, theirs) {
    const has = new Set(mine);
    const lost = new Set(theirs);
    let total = 0;
    for (const [points, cards] of [[5, INOSHIKACHO], [5, AKATAN], [5, AOTAN], [5, HANAMI], [5, TSUKIMI]]) {
        if (cards.some(card => lost.has(card))) continue;
        total += points * weight(cards.filter(card => !has.has(card)).length);
    }
    // 光：三光（5点）、四光でさらに +3、柳があれば +2
    const dry = DRY.filter(card => has.has(card)).length;
    const free = DRY.filter(card => !lost.has(card)).length;
    if (free >= 3) total += 5 * weight(Math.max(0, 3 - dry));
    if (free >= 4) total += 3 * weight(4 - dry);
    if (has.has(RAIN) && free >= 3) total += 2 * weight(Math.max(0, 3 - dry));
    // 数の役：できていれば点、まだなら足りない枚数で重みを付ける
    for (const [kind, need] of Object.entries(COUNT_NEED)) {
        const count = mine.filter(card => kindOf(card) === kind).length;
        total += count >= need ? count - need + 1 : 0.6 ** (need - count);
    }
    return total;
}

// 自分の見込みから、相手2人の見込みを引いた差
// 一番危ない相手を重く、もう1人は軽く数える。相手の見込みは、自分ともう1人の相手が取った札を除いて測る
function edge(mine, opps) {
    const mineScore = potential(mine, opps.flat());
    const threats = opps.map((own, i) => potential(own, [...mine, ...opps.filter((_, j) => j !== i).flat()])).sort((a, b) => b - a);
    return mineScore - threats[0] - 0.35 * (threats[1] ?? 0);
}

// ---- 手を選ぶ ----

export function decide(view, random, profile = PROFILES.normal) {
    const p = resolve(profile, random);
    const legal = view.legal;
    if (legal.length === 0) return null;
    if (profile.alwaysKoi && view.phase === 'koi') return { type: 'koi', call: true };
    if (p.random || (p.blunder && random() < p.blunder)) return legal[Math.floor(random() * legal.length)];
    if (p.search) {
        const priors = legal.map(move => p.search.prior * (move.type === 'koi' ? 0 : awareScore(view, move)));
        return legal[choose(view, priors, random, p.search)];
    }
    if (view.phase === 'koi') return { type: 'koi', call: p.aware ? wantsKoi(view) : view.hand.length >= 4 && baseOf(view.players[view.you].captured) < 5 };
    const scored = legal.map(move => ({ move, score: (p.aware ? awareScore : simpleScore)(view, move) + random() * 0.01 }));
    return scored.reduce((best, entry) => (entry.score > best.score ? entry : best)).move;
}

const baseOf = (captured) => calcYaku(captured).reduce((sum, yaku) => sum + yaku.points, 0);
const oppsOf = (view) => view.players.filter(p => p.id !== view.you).map(p => p.captured);

// この手で取る札（手札かめくった札と、場の札）。取れなければ空
function takenBy(view, move) {
    const card = move.type === 'pick' ? view.pending.card : move.card;
    const matches = view.field.filter(other => monthOf(other) === monthOf(card));
    if (matches.length === 0) return { card, taken: [] };
    return { card, taken: [card, ...(matches.length === 2 ? [move.target] : matches)] };
}

// ふつう：札の種類の値打ちと、自分の役の候補だけ（相手は見ない）。取れるなら高いものを取り、取れないなら安い札を置く
function simpleScore(view, move) {
    const me = view.players[view.you].captured;
    const { card, taken } = takenBy(view, move);
    if (taken.length) return 10 + taken.reduce((sum, id) => sum + KIND_VALUE[kindOf(id)], 0) + 0.3 * (potential([...me, ...taken], []) - potential(me, []));
    return -KIND_VALUE[kindOf(card)];
}

// つよい：見込みの差がどれだけ良くなるか。場に置く札は、相手に取られたときの損を見積もる
function awareScore(view, move) {
    const me = view.players[view.you].captured;
    const opps = oppsOf(view);
    const now = edge(me, opps);
    const { card, taken } = takenBy(view, move);
    if (taken.length) {
        const gain = edge([...me, ...taken], opps.map(own => own.filter(id => !taken.includes(id)))) - now;
        return 3 + gain + taken.reduce((sum, id) => sum + KIND_VALUE[kindOf(id)], 0) * 0.15;
    }
    // 見えていない同じ月の札（相手の手札か山にある）
    const seen = new Set([...view.hand, ...view.field, ...me, ...opps.flat()]);
    const unseen = DECK.filter(id => monthOf(id) === monthOf(card) && !seen.has(id)).length;
    const mates = view.hand.filter(id => id !== card && monthOf(id) === monthOf(card)).length;
    const risk = unseen === 0 ? 0 : Math.min(1, 0.3 + 0.12 * unseen);
    // どの相手に取られても、いちばん損になる場合を見積もる
    const loss = Math.max(...opps.map((_, i) => now - edge(me, opps.map((own, j) => (i === j ? [...own, card] : own)))));
    // 同じ月をもう1枚持っていれば、次に自分で取り返せる
    return -risk * (loss + KIND_VALUE[kindOf(card)] * 0.3) + mates * 0.25 * (1 - risk);
}

// つよいの続ける：だれも先に上がれそうになく、自分にまだ伸びがあるときだけ
function wantsKoi(view) {
    const me = view.players[view.you];
    const others = view.players.filter(p => p.id !== view.you);
    if (baseOf(me.captured) >= DOUBLE_FROM || others.some(p => p.koi > 0) || view.hand.length < 3) return false;
    const all = others.flatMap(p => p.captured);
    for (const opp of others) {
        const rest = [...me.captured, ...others.filter(p => p !== opp).flatMap(p => p.captured)];
        if (reachYaku(opp.captured, rest).length > 0 || potential(opp.captured, rest) > 1.6) return false;
    }
    return reachYaku(me.captured, all).length > 0;
}
