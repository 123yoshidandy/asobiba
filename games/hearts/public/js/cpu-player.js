/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札や、ほかの人が選んだ渡す札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 渡す：守りの薄いスペードのクイーンと A・K、高いハート、短いスートの高い札（早く切らすため）を選ぶ
 * - 出す：
 *   - 始める：クイーンを持っていなければ、低いスペードでクイーンをあぶり出す。それ以外は一番低い札
 *   - ついていけるとき：今の勝ち札より下の一番高い札で逃げる。逃げられないときは、最後なら一番高い札、途中なら一番低い札
 *   - ついていけないとき：クイーン → スペードの A・K → 高いハート → 高い札、の順に捨てる
 * - チーム戦では、味方が取っているトリックに失点の札を入れない
 * - ダイヤのJが−10点の決まりでは、Jを手放さず、取れるときに出し、場に出たら取りにいく
 * - easy（やさしい）は、ほとんどでたらめに選び、15% だけふつうの決め方で選ぶ（渡す札も出す札も）
 * - normal（ふつう）は、上の決め方に、ときどきの誤りを混ぜる（強すぎないように）
 * - strong（つよい）は、誤りがない（ヒントにも使う）
 */

import { QUEEN, JACK, JACK_BONUS, suitOf, rankOf, isPoint, pointsOf, partnerOf, trickWinner } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { passNoise: 5, careful: false, blunder: 0.1 }, // careful：クイーンの守りと行方に気を配るか
    strong: { passNoise: 0, careful: true, blunder: 0 },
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
    if (view.phase === 'pass') return { type: 'pass', cards: decidePass(view.hand, random, profile, view.passCount ?? 3, view.jack) };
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
    if (game.phase === 'pass') return game.applyCommand(seat, { type: 'pass', cards: game.players[seat].hand.slice(-game.passCount) });
    return game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[0] });
}

// ---- 渡す ----

// 渡したい度合い（大きいほど渡したい）
export function passDanger(hand, card, careful = true, jack = false) {
    const suit = suitOf(card);
    const rank = rankOf(card);
    // ダイヤのJが−10点なら、Jと、Jを取れる高いダイヤは手元に残す
    if (jack && suit === 'D' && rank >= 11) return rank === 11 ? -10 : -3;
    const lowSpades = hand.filter(c => suitOf(c) === 'S' && rankOf(c) < 12).length;
    if (card === QUEEN) return careful && lowSpades >= 3 ? 1 : 30;
    if (suit === 'S' && rank > 12) return careful && lowSpades >= 3 ? 2 : 20;
    if (suit === 'H') return rank >= 10 ? rank - 3 : rank * 0.2;
    if (card === '2C') return -5;
    const length = hand.filter(c => suitOf(c) === suit).length;
    return Math.max(0, rank - 7) + (careful && length <= 3 && rank >= 8 ? 3 : 0);
}

export function decidePass(hand, random, profile = PROFILES.normal, count = 3, jack = false) {
    profile = resolve(profile, random);
    if (profile.random) return [...hand].sort(() => random() - 0.5).slice(0, count);
    return hand.map(card => ({ card, value: passDanger(hand, card, profile.careful, jack) + (random() * 2 - 1) * profile.passNoise }))
        .sort((a, b) => b.value - a.value).slice(0, count).map(x => x.card);
}

// ---- 出す ----

const lowest = (cards) => cards.reduce((a, b) => (rankOf(b) < rankOf(a) ? b : a));
const highest = (cards) => cards.reduce((a, b) => (rankOf(b) > rankOf(a) ? b : a));

// ダイヤのJを取る・味方に渡すための札（なければ null）
function jackPlay(view, legal) {
    const { trick } = view;
    if (trick.length === 0) return null;
    const suit = suitOf(trick[0].card);
    const winner = trickWinner(trick);
    const top = rankOf(trick.find(t => t.seat === winner).card);
    const mateWins = view.team && winner === partnerOf(view.you);
    const last = trick.length === 3;
    if (legal.includes(JACK)) {
        const higherLeft = ['QD', 'KD', 'AD'].some(c => !view.played.includes(c) && !view.hand.includes(c));
        if (suit === 'D' && top < rankOf(JACK) && (last || !higherLeft)) return JACK;
        if (mateWins && last) return JACK;
    }
    if (mateWins || !trick.some(t => t.card === JACK)) return null;
    const points = trick.reduce((s, t) => s + pointsOf(t.card), 0);
    const over = legal.filter(c => suitOf(c) === suit && rankOf(c) > top && points + pointsOf(c) < JACK_BONUS);
    if (over.length === 0) return null;
    return last ? lowest(over) : highest(over);
}

export function decidePlay(view, random, profile = PROFILES.normal) {
    let legal = view.legal;
    if (legal.length === 1) return legal[0];
    profile = resolve(profile, random);
    if (profile.random || random() < profile.blunder) return legal[Math.floor(random() * legal.length)];
    if (view.jack) {
        const card = jackPlay(view, legal);
        if (card) return card;
        // それ以外では、Jは手放さない
        if (legal.includes(JACK)) legal = legal.filter(c => c !== JACK);
        if (legal.length === 1) return legal[0];
    }
    const queenOut = !view.played.includes(QUEEN) && !view.hand.includes(QUEEN);
    const trick = view.trick;

    // 始める
    if (trick.length === 0) {
        const safe = legal.filter(c => !isPoint(c) && !(queenOut && suitOf(c) === 'S' && rankOf(c) > 12));
        const lowSpades = safe.filter(c => suitOf(c) === 'S' && rankOf(c) < 12);
        if (profile.careful && queenOut && lowSpades.length > 0) return lowest(lowSpades);
        return lowest(safe.length > 0 ? safe : legal);
    }

    const suit = suitOf(trick[0].card);
    // チーム戦で、味方が取っているときは、失点の札を渡さない（ほかの札がなければ、小さい札）
    if (view.team && trickWinner(trick) === partnerOf(view.you)) {
        const clean = legal.filter(c => !isPoint(c));
        if (clean.length === 0) return lowest(legal);
        if (suitOf(legal[0]) !== suit) {
            const bigSpades = clean.filter(c => suitOf(c) === 'S' && rankOf(c) > 12);
            return highest(queenOut && bigSpades.length > 0 ? bigSpades : clean);
        }
        // ついていくときは、味方の札より下を出す。なければ一番高い札で引き取る
        const top = Math.max(...trick.filter(t => suitOf(t.card) === suit).map(t => rankOf(t.card)));
        const below = clean.filter(c => rankOf(c) < top);
        return highest(below.length > 0 ? below : clean);
    }
    // ついていけるとき
    if (suitOf(legal[0]) === suit) {
        const top = Math.max(...trick.filter(t => suitOf(t.card) === suit).map(t => rankOf(t.card)));
        const under = legal.filter(c => rankOf(c) < top);
        if (under.length > 0) return under.includes(QUEEN) ? QUEEN : highest(under);
        const last = trick.length === 3;
        const noQueen = legal.filter(c => c !== QUEEN);
        const pool = noQueen.length > 0 ? noQueen : legal;
        // 最後で失点がないなら、高い札を安全に処分する。途中なら一番低い札
        const points = trick.some(t => isPoint(t.card));
        return last && !points ? highest(pool) : lowest(pool);
    }

    // ついていけないとき：危ない札から捨てる
    if (legal.includes(QUEEN)) return QUEEN;
    const bigSpades = legal.filter(c => suitOf(c) === 'S' && rankOf(c) > 12);
    if (profile.careful && queenOut && bigSpades.length > 0) return highest(bigSpades);
    const hearts = legal.filter(c => suitOf(c) === 'H');
    if (hearts.length > 0) return highest(hearts);
    return highest(legal);
}

// ヒント：人が操作する番（渡す札・出す札）に、CPU（揺れのない設定）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
