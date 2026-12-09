/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（相手が何を出そうとしているかはのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 *
 * 選ぶ意味があるのは戦略モードだけ（山の上から3枚のうち、どれを出すか）。基本モードは、いつも一番上を出す
 * - つよい：相手の持っている札（開いた札を追えば分かる）と、相手の出し方の傾向（強い札を出しがちか、弱い札を出しがちか）を覚えて、
 *   出す札ごとに「勝てる見込みと、取れる札」「負けたときに渡す札」「勝っても強い札を使ってしまうこと」を見積もる。
 *   勝てる札のうち一番弱い札を出し、勝てそうにないときは一番弱い札を捨てる
 * - ふつう：覚えない。強い札（J 以上）があれば、たいてい出して取り返し、なければ一番弱い札を出す
 * - やさしい：ほとんどでたらめ
 */

import { DECK, strengthOf, RANKS } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { rule: 'normal', bold: 0.75 },
    strong: { rule: 'strong', samples: 48 },
    random: { random: true } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export function normalizeLevel(id) {
    if (id === 'easy' || id === 'practice' || id === 'novice' || id === '見習い') return 'easy';
    if (id === 'strong' || id === 'hard' || id === 'expert' || id === 'master') return 'strong';
    return 'normal';
}

// やさしいは、1手ごとに「でたらめ」か「ふつう」かを引く
const resolve = (profile, random) => (profile.sensible === undefined ? profile : random() < profile.sensible ? PROFILES.normal : PROFILES.random);

// 今動かす CPU の席：まだ札を決めていない CPU
export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

function cpuRandom(game, seat, salt = 0) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ (game.commands.length + salt * 7919), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const viewOf = (game, seat) => createGameView(game, seat, { since: game.logs.length, events: false });
const pick = (list, random) => list[Math.floor(random() * list.length)];
const value = (card) => strengthOf(card) / (RANKS.length - 1);   // 0〜1

// 上の札のうち、一番弱い札と一番強い札の場所
function extremes(top) {
    let low = 0;
    let high = 0;
    top.forEach((card, i) => {
        if (strengthOf(card) < strengthOf(top[low])) low = i;
        if (strengthOf(card) > strengthOf(top[high])) high = i;
    });
    return { low, high };
}

// ---- 見積もり ----

// 相手が持っていそうな札（持っていると分かっている札と、場に出た表の札を除いた残り）
export function opponentCards(view) {
    const known = new Set([...view.owned, ...view.pot.up.flat(), ...view.myDown]);
    return DECK.filter(card => !known.has(card));
}

// 相手の出し方の傾向（0〜1）。手札全体の中で、出した札がどれくらい強かったかの平均（0.5 なら、でたらめと同じ）
export function tendencyOf(view) {
    const habit = view.players[1 - view.you].habit;
    return (habit.sum + 0.5 * 4) / (habit.count + 4);
}

// 相手が3枚から1枚を出すときの、出す札の分布から1枚を引く（傾向に応じて、強い札や弱い札に寄せる）
function sampleOpponent(cards, tendency, random) {
    const draw = [];
    const pool = [...cards];
    for (let i = 0; i < Math.min(3, pool.length); i++) draw.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
    draw.sort((a, b) => strengthOf(a) - strengthOf(b));
    // 3枚のうち最も強い札を選ぶ人は、出した札の平均が 0.75 に近づき、最も弱い札を選ぶ人は 0.25 に近づく
    const lean = Math.max(-1, Math.min(1, (tendency - 0.5) / 0.25));
    const roll = random();
    if (roll < Math.abs(lean)) return lean > 0 ? draw.at(-1) : draw[0];
    return pick(draw, random);
}

// 出す札ごとの値（大きいほど出したい）：勝てば相手の札を取り、負ければ自分の札を渡す。勝っても、強い札は山の下に回ってしまう
export function playValues(view, random, samples = PROFILES.strong.samples) {
    const opponent = opponentCards(view);
    const tendency = tendencyOf(view);
    const total = view.top.map(() => 0);
    if (opponent.length === 0) return total;
    for (let n = 0; n < samples; n++) {
        const other = sampleOpponent(opponent, tendency, random);
        view.top.forEach((card, i) => {
            const diff = strengthOf(card) - strengthOf(other);
            if (diff > 0) total[i] += 1 + 0.8 * value(other) - 0.6 * value(card);
            else if (diff < 0) total[i] -= 1 + 0.8 * value(card);
        });
    }
    return total.map(v => v / samples);
}

// ---- 選ぶ ----

export function decidePlay(view, random, profile = PROFILES.normal) {
    const top = view.top;
    profile = resolve(profile, random);
    if (top.length <= 1) return 0;
    if (profile.random) return Math.floor(random() * top.length);
    const { low, high } = extremes(top);
    if (profile.rule === 'normal') {
        // 強い札（J 以上）があれば、たいてい出す。なければ、一番弱い札を出す
        return strengthOf(top[high]) >= strengthOf('JS') && random() < profile.bold ? high : low;
    }
    const values = playValues(view, random, profile.samples);
    const best = Math.max(...values);
    return values.findIndex(v => v >= best - 1e-9);
}

// ---- 入口 ----

// seat の CPU が出す手
export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return { type: 'play', index: decidePlay(viewOf(game, seat), cpuRandom(game, seat), profile) };
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手（一番上）を試す（必ず前に進める）
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (game.isOver() || !game.players[seat] || game.chosen[seat] !== null) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    return Boolean((command && game.applyCommand(seat, command)) || game.applyCommand(seat, { type: 'play', index: 0 }));
}

// ヒント：戦略モードで、まだ出していない人に、CPU（つよいの決め方）が選ぶ札の場所を返す。その席から見て知りえたことだけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || game.mode !== 'strategy' || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
