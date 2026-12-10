/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（相手の手札と山の中身はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - strong（つよい）：役の見込みで選ぶ
 *   - 自分の役の見込みから相手の見込みを引いた差が、一番大きくなる手を選ぶ。場に置く札は、相手に取られたときの損が小さいもの
 *   - ゴーかストップかは、相手の取り札を数えて決める：相手がゴーをしていれば必ずストップ（相手がゴーバクで2倍になる）。
 *     相手があと1枚で上がり点に届く・相手の見込みが大きい・手札が少ない・すでに2ゴーなら、ストップ。
 *     そうでなく、自分にあと1枚の伸びがあれば、ゴー
 * - normal（ふつう）：札の種類の値打ち（光 > タネ・短冊 > カス）だけで選び、ときどきでたらめに選ぶ。ゴーは、手札が6枚以上で、まだゴーしていないときだけ
 * - easy（やさしい）：ほとんどでたらめに選び、15% だけふつうの決め方で選ぶ
 */

import { monthOf, DECK, CARDS } from './cards.js';
import { analyze, reachYaku, HIKARI, RAIN, GODO, HONGDAN, CHEONGDAN, CHODAN, COUNT_NEED } from './yaku.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { aware: false, blunder: 0.22 },
    strong: { aware: true, blunder: 0 },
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
    const view = createGameView(game, seat, { since: game.logs.length, events: false });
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
    return chooseCpuCommand(game, seat, PROFILES.strong);
}

// ---- 役の見込み ----

const DRY = HIKARI.filter(id => id !== RAIN);
const SET_WEIGHT = [1, 0.45, 0.16, 0.05]; // 足りない枚数ごとの重み
const weight = (missing) => SET_WEIGHT[missing] ?? 0;
const KIND_VALUE = { hikari: 4, tane: 2, tan: 2, kasu: 1 };
const valueOf = (id) => KIND_VALUE[CARDS[id].kind] + (CARDS[id].pi === 2 ? 1 : 0);

// mine の札を持つ人の、役の見込みの点（theirs は相手が取った札。相手に取られた札を含む役はできない）
export function potential(mine, theirs) {
    const has = new Set(mine);
    const lost = new Set(theirs);
    let total = 0;
    for (const [points, cards] of [[5, GODO], [3, HONGDAN], [3, CHEONGDAN], [3, CHODAN]]) {
        if (cards.some(card => lost.has(card))) continue;
        total += points * weight(cards.filter(card => !has.has(card)).length);
    }
    // 光：三光（3点）、四光でさらに +1、五光で +11
    const lights = HIKARI.filter(card => has.has(card)).length;
    const free = HIKARI.filter(card => !lost.has(card)).length;
    if (free >= 3) total += 3 * weight(Math.max(0, 3 - lights));
    if (free >= 4) total += 1 * weight(Math.max(0, 4 - lights));
    if (free >= 5) total += 11 * weight(Math.max(0, 5 - lights));
    // 数の役：できていれば点、まだなら足りない枚数で重みを付ける
    const count = { tane: 0, tan: 0, kasu: 0 };
    for (const card of mine) {
        const kind = CARDS[card].kind;
        if (kind === 'kasu') count.kasu += CARDS[card].pi;
        else if (kind in count) count[kind]++;
    }
    for (const [kind, need] of Object.entries(COUNT_NEED)) {
        total += count[kind] >= need ? count[kind] - need + 1 : (kind === 'kasu' ? 0.8 : 0.6) ** (need - count[kind]);
    }
    return total;
}

// 自分の見込みから相手の見込みを引いた差
const edge = (mine, theirs) => potential(mine, theirs) - potential(theirs, mine);

// ---- 手を選ぶ ----

export function decide(view, random, profile = PROFILES.normal) {
    const p = resolve(profile, random);
    const legal = view.legal;
    if (legal.length === 0) return null;
    if (p.random || (p.blunder && random() < p.blunder)) return legal[Math.floor(random() * legal.length)];
    if (view.phase === 'go') return { type: 'go', call: p.aware ? wantsGo(view) : simpleGo(view) };
    const scored = legal.map(move => ({ move, score: (p.aware ? awareScore : simpleScore)(view, move) + random() * 0.01 }));
    return scored.reduce((best, entry) => (entry.score > best.score ? entry : best)).move;
}

// この手で取る札（手札かめくった札と、場の札）。取れなければ空
function takenBy(view, move) {
    const card = move.type === 'pick' ? view.pending.card : move.card;
    const matches = view.field.filter(other => monthOf(other) === monthOf(card));
    if (matches.length === 0) return { card, taken: [] };
    return { card, taken: [card, ...(matches.length === 2 ? [move.target] : matches)] };
}

// ふつう：札の種類の値打ちだけ。取れるなら高いものを取り、取れないなら安い札を置く
function simpleScore(view, move) {
    const { card, taken } = takenBy(view, move);
    if (taken.length) return 10 + taken.reduce((sum, id) => sum + valueOf(id), 0);
    return -valueOf(card);
}

// つよい：見込みの差がどれだけ良くなるか。場に置く札は、相手に取られたときの損を見積もる
function awareScore(view, move) {
    const me = view.players[view.you].captured;
    const opp = view.players[1 - view.you].captured;
    const now = edge(me, opp);
    const { card, taken } = takenBy(view, move);
    if (taken.length) {
        const gain = edge([...me, ...taken], opp) - now;
        // 同じ月の4枚を取れるなら、相手のカスももらえる
        const stack = taken.length === 4 ? 1.2 : 0;
        return 3 + gain + stack + taken.reduce((sum, id) => sum + valueOf(id), 0) * 0.15;
    }
    // 見えていない同じ月の札（相手の手札か山にある）
    const seen = new Set([...view.hand, ...view.field, ...me, ...opp]);
    const unseen = DECK.filter(id => monthOf(id) === monthOf(card) && !seen.has(id)).length;
    const mates = view.hand.filter(id => id !== card && monthOf(id) === monthOf(card)).length;
    const risk = unseen === 0 ? 0 : 0.3 + 0.15 * unseen;
    const loss = now - edge(me, [...opp, card]);
    // 同じ月をもう1枚持っていれば、次に自分で取り返せる
    return -risk * (loss + valueOf(card) * 0.3) + mates * 0.25 * (1 - risk);
}

// ふつうのゴー：手札が多く、まだゴーしていないときだけ
function simpleGo(view) {
    const me = view.players[view.you];
    return me.go === 0 && view.hand.length >= 6;
}

// まだだれも取っていない札を1枚足したとき、取り札の点が最大でいくつになるか
function bestNext(mine, theirs) {
    const taken = new Set([...mine, ...theirs]);
    let best = analyze(mine).base;
    for (const card of DECK) if (!taken.has(card)) best = Math.max(best, analyze([...mine, card]).base);
    return best;
}

// つよいのゴー：相手がゴーをしていればストップ。相手が先に上がり点に届きそうならストップ。自分に伸びがあり、手札に余裕があるときだけゴー
function wantsGo(view) {
    const me = view.players[view.you];
    const opp = view.players[1 - view.you];
    if (opp.go > 0 || me.go >= 2) return false;
    if (view.hand.length < 3) return false;
    const base = analyze(me.captured).base;
    if (base >= 9) return false;
    // 相手があと1枚で上がり点に届く（今も届いているなら、ゴーしていないだけ）
    if (bestNext(opp.captured, me.captured) >= view.threshold) return false;
    if (analyze(opp.captured).base >= view.threshold - 1) return false;
    if (potential(opp.captured, me.captured) > 1.6 + view.hand.length * 0.05) return false;
    return reachYaku(me.captured, opp.captured).length > 0;
}
