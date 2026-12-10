/**
 * CPU の手を決める（DOM に依存しない）
 * CPU が決めることは3つ：子の「賭け点」、親の役を見たあとの「倍賭けするか」、出目が出たときの「そのままにするか、振り直すか」
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - つよい：
 *   - 振り直し：「あと k 回振れるとき、最善に振ったら、1賭け点あたり平均いくら得か（または損か）」を、
 *     3個の出目216通りと、お椀から出る確率から、後ろから順に計算する。いまの出目をそのままにした値と比べて、大きいほうを選ぶ。
 *     子は、親の役が分かったうえで計算する。親は、子がそれぞれ最善に振るものとして、子から取れる平均を計算する
 *   - 倍賭け：上の「子の平均の儲け」が正のときだけ倍賭けする（親の出目が4以下か目なしのとき）
 *   - 賭け点：親の役はまだ分からないので、3倍に負けても脱落しない額まで、大きく賭ける。最後の回で、2位以下に大きく差をつけているときは、守って最小に賭ける
 * - ふつう：賭け点は持ち点の1割〜2割。倍賭けは、親が目なしか1の目のときだけ。振り直しは、出目が3以下のときだけ
 * - やさしい：1手ごとに 85% は「でたらめ」（賭け点も、倍賭けも、振り直すかどうかも無作為）。残り 15% だけ、ふつうと同じ
 */

import { OUT_RATE, MAX_ROLLS, MIN_BET, judge, payoutFor, isInstant, betChoices, NONE_HAND } from './game.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { randomRate: 0.85 },
    normal: {},
    strong: { expected: true },
    random: { randomRate: 1 } // でたらめに選ぶ（強さを測る比較用）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 旧い強さの名前（hard など）を今の名前に読み替える（保存・画面で読むときに通す）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// ゲームから、その席の判断に要る情報だけを取り出す
export function stateOf(game, seat) {
    const me = game.players[seat];
    const others = game.players.filter(p => p.id !== seat && !p.out).map(p => p.points);
    return {
        phase: game.phase,
        parent: seat === game.parent,
        points: me.points,
        bestOther: others.length ? Math.max(...others) : 0,
        lastRound: game.round >= game.options.rounds,
        canDouble: game.canDouble(seat),
        current: game.current,                                    // choice のときの、いまの出目
        parentHand: seat === game.parent ? null : game.hands[game.parent] ?? null,
        left: MAX_ROLLS - game.rolls                              // あと何回振れるか（choice のとき、振り直しに使える回数）
    };
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decide(stateOf(game, seat), cpuRandom(game, seat), profile);
}

// ヒント：seat のおすすめの手（CPU の「つよい」が選ぶ手。CPU の強さの設定には関係しない）。seat の番でなければ null
export function suggest(game, seat) {
    if (game.phase === 'end' || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}

// seat の CPU に1手打たせる。決めた手が断られたら、必ず前に進む手を打つ
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    if (game.phase === 'bet') return game.applyCommand(seat, { type: 'bet', amount: MIN_BET });
    if (game.phase === 'double') return game.applyCommand(seat, { type: 'double', yes: false });
    if (game.phase === 'roll' || game.phase === 'choice') return game.applyCommand(seat, { type: 'roll' });
    return game.applyCommand(seat, { type: 'next' });
}

// ---- 期待値の表 ----

// 3個の出目の216通りを、役ごとにまとめた確率（お椀から出る分は、あとで掛ける）
const OUTCOMES = (() => {
    const groups = new Map();
    for (let a = 1; a <= 6; a++) {
        for (let b = 1; b <= 6; b++) {
            for (let c = 1; c <= 6; c++) {
                const hand = judge([a, b, c]);
                const key = `${hand.kind}${hand.eye}`;
                const group = groups.get(key) ?? { hand, prob: 0 };
                group.prob += 1 / 216;
                groups.set(key, group);
            }
        }
    }
    return [...groups.values()];
})();

const handKey = (hand) => `${hand.kind}${hand.eye}`;
const childMemo = new Map();
const parentMemo = new Map();

// 子が、親の役 parentHand（振り直せない役は来ない）に対して、あと k 回振れるとき、最善に振った平均の儲け（1賭け点あたり）
export function childValue(parentHand, k) {
    const key = `${handKey(parentHand)}/${k}`;
    const hit = childMemo.get(key);
    if (hit !== undefined) return hit;
    const last = k <= 1;
    const again = () => childValue(parentHand, k - 1);
    let value = OUT_RATE * (last ? payoutFor(parentHand, NONE_HAND) : again());
    for (const { hand, prob } of OUTCOMES) {
        let x;
        if (hand.kind === 'none') x = last ? payoutFor(parentHand, NONE_HAND) : again();
        else if (hand.kind === 'me') x = last ? payoutFor(parentHand, hand) : Math.max(payoutFor(parentHand, hand), again());
        else x = payoutFor(parentHand, hand);
        value += prob * (1 - OUT_RATE) * x;
    }
    childMemo.set(key, value);
    return value;
}

// 子が、親の役 parentHand を見て、倍賭けするか選んだあとの、平均の儲け（賭け点を1としたとき）。儲けが正なら倍賭けする
export function childValueWithDouble(parentHand) {
    const value = childValue(parentHand, MAX_ROLLS);
    return value > 0 ? value * 2 : value;
}

// 親が、役 hand のままにしたときの、子1人あたりの平均の儲け（1賭け点あたり。子は最善に倍賭けし、最善に振る）
export function parentStay(hand) {
    return isInstant(hand) ? -payoutFor(hand, null) : -childValueWithDouble(hand);
}

// 親が、あと k 回振れるとき、最善に振った平均の儲け（子1人・1賭け点あたり）
export function parentValue(k) {
    const hit = parentMemo.get(k);
    if (hit !== undefined) return hit;
    const last = k <= 1;
    const again = () => parentValue(k - 1);
    let value = OUT_RATE * (last ? parentStay(NONE_HAND) : again());
    for (const { hand, prob } of OUTCOMES) {
        let x;
        if (hand.kind === 'none') x = last ? parentStay(NONE_HAND) : again();
        else if (hand.kind === 'me') x = last ? parentStay(hand) : Math.max(parentStay(hand), again());
        else x = parentStay(hand);
        value += prob * (1 - OUT_RATE) * x;
    }
    parentMemo.set(k, value);
    return value;
}

// ---- 判断 ----

// 賭け点。choices は、選べる額（小さい順）
function pickBet(state, random, profile) {
    const choices = betChoices(state.points);
    if (profile.randomRate && random() < profile.randomRate) return choices[Math.floor(random() * choices.length)];
    if (profile.expected) {
        // 3倍に負けても、持ち点が残る額まで。最後の回に大きくリードしているなら、最小に守る
        if (state.lastRound && state.points > state.bestOther + 1000) return choices[0];
        const safe = choices.filter(v => v * 3 < state.points);
        return (safe.length ? safe : [choices[0]]).at(-1);
    }
    // ふつう：持ち点の1割〜2割
    const want = state.points * (0.1 + 0.1 * random());
    return choices.reduce((best, v) => (Math.abs(v - want) < Math.abs(best - want) ? v : best), choices[0]);
}

// 親の役を見て、倍賭けするか（true）
function shouldDouble(state, random, profile) {
    if (!state.canDouble) return false;
    const hand = state.parentHand;
    if (profile.randomRate && random() < profile.randomRate) return random() < 0.5;
    if (profile.expected) return childValue(hand, MAX_ROLLS) > 0;
    return hand.kind === 'none' || (hand.kind === 'me' && hand.eye === 1);
}

// 出目が出たとき、振り直すか（true）。left は、振り直しに使える回数
function shouldReroll(state, random, profile) {
    const hand = state.current;
    if (profile.randomRate && random() < profile.randomRate) return random() < 0.5;
    if (profile.expected) {
        if (state.parent) return parentValue(state.left) > parentStay(hand);
        return childValue(state.parentHand, state.left) > payoutFor(state.parentHand, hand);
    }
    // ふつう：子は、自分の出目が親の出目より小さいときだけ。親は、出目が2以下のときだけ
    return hand.eye <= 3;
}

export function decide(state, random, profile = PROFILES.normal) {
    if (state.phase === 'bet') return { type: 'bet', amount: pickBet(state, random, profile) };
    if (state.phase === 'double') return { type: 'double', yes: shouldDouble(state, random, profile) };
    if (state.phase === 'roll') return { type: 'roll' };
    if (state.phase === 'choice') return shouldReroll(state, random, profile) ? { type: 'roll' } : { type: 'stay' };
    return { type: 'next' };
}
