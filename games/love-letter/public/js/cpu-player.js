/**
 * CPU：自分のビュー（自分に見える情報）だけで判断する。ほかの人の手札や山札の並びはのぞかない
 *
 * 推理：見えていないカード（使う札の全部 − 自分の手札 − 全員の捨て札 − 表の除外 − 知っている相手の手札）から、
 * 知らない相手の手札を確率で推定する。大臣を出した直後の人は、将軍か魔術師を持っている見込みを上げる
 * 手の評価：脱落させる見込み・自分が脱落する見込み・残す手札の強さ（山札が減るほど重い）を足し合わせる
 *
 * 強すぎないように、人間らしい見落としを入れる（LEVELS）
 *   noise   評価に足すゆらぎ
 *   forget  相手の手札を知っていても、忘れて推理する割合
 *   randomRate  この割合で、でたらめに打つ（やさしいは 85%、ふつうは 25% のうっかり。残りは見落としのある判断）
 */

import { createRandom } from './random.js';
import {
    CARDS, ALL_CARDS, deckCards, numberOf, guessNumbers, GUARD, PRIEST, BARON, HANDMAID, PRINCE, CHANCELLOR, KING, COUNTESS, PRINCESS, SPY,
    BISHOP, DOWAGER, CONSTABLE, COUNT, SYCOPHANT, BARONESS, CARDINAL, JESTER, ASSASSIN
} from './cards.js';
import { createGameView } from './game-view.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export const LEVELS = {
    easy: { noise: 0.18, forget: 0.15, randomRate: 0.85 },
    normal: { noise: 0.18, forget: 0.15, randomRate: 0.25 },
    // つよい：見落としのない CPU
    strong: { noise: 0, forget: 0 },
    // 比べるための、でたらめに打つ CPU（画面では使わない）
    random: { noise: 100, forget: 1 }
};

// 画面で選ぶ強さ
export { CPU_LEVELS };

// 旧い強さの id（hard・expert・practice など）を今の id に読み替える（保存した設定や部屋の設定を読むときに通す）
export const normalizeLevel = createNormalizeLevel();

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// CPU の判断に使う乱数（ゲームの乱数とは別。同じ見え方なら同じ手になる）
const viewSeed = (view) => (Math.imul(view.eventSeq + 1, 2654435761) ^ Math.imul(view.seat + 1, 40503) ^ Math.imul(view.round, 97)) >>> 0;
function viewRandom(view) {
    return createRandom(viewSeed(view));
}

// 見えていないカードの枚数（札の id ごと）
export function unseenCounts(view) {
    const counts = (view.premium ? ALL_CARDS : CARDS).map(() => 0);
    deckCards(view.premium).forEach(c => { counts[c.value] = c.count; });
    const take = v => { counts[v] = Math.max(0, counts[v] - 1); };
    view.hand.forEach(take);
    view.faceUp.forEach(take);
    view.players.forEach(p => {
        p.discards.forEach(take);
        if (p.known !== null && !p.out) take(p.known);
    });
    return counts;
}

// 相手 p の手札の確率（札の id ごと）
export function handDistribution(view, p, counts = unseenCounts(view), forgetKnown = false) {
    if (p.known !== null && !forgetKnown) return counts.map((_, v) => (v === p.known ? 1 : 0));
    const weights = [...counts];
    if (forgetKnown && p.known !== null) weights[p.known]++;
    // 大臣を出した直後なら、将軍か魔術師を持っていそう（大臣は出さなければならないことがある）
    if (p.discards.at(-1) === COUNTESS) {
        weights[KING] *= 3;
        weights[PRINCE] *= 3;
    }
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    return weights.map(w => w / total);
}

// 残す手札の強さ（ラウンドの終わりに大きいほど勝つ。山札が減るほど重い）
function keepValue(number, view, exposed) {
    const endWeight = clamp(1 - view.deckCount / 12, 0, 1);
    let value = (number / 9) * (0.35 + endWeight);
    // 自分の手札を知られていると、兵士で当てられやすい
    if (exposed) value -= 0.45;
    return value;
}

/**
 * 出し方の候補と評価を全部返す（テストと強さの測定に使う）
 * 戻り値：[{ command, value }]
 */
export function scoreCandidates(view, cfg = LEVELS.normal, random = viewRandom(view)) {
    const me = view.seat;
    const counts = unseenCounts(view);
    const alive = view.players.filter(p => !p.out);
    const eliminateValue = alive.length === 2 ? 1.6 : 1.0; // 2 人なら脱落させればラウンドの勝ち
    const num = card => numberOf(card, view.premium);
    // 分布から、数が条件に合う確率を足す
    const chance = (d, test) => d.reduce((s, p, v) => s + (p > 0 && test(num(v), v) ? p : 0), 0);
    const expectedNumber = d => d.reduce((s, p, v) => s + (p > 0 ? p * num(v) : 0), 0);
    const bestNumber = (card, d) => {
        let best = null;
        guessNumbers(card, view.premium).forEach(n => {
            const p = chance(d, (x, v) => x === n && !(card === GUARD && v === ASSASSIN));
            if (!best || p > best.p) best = { n, p };
        });
        return best;
    };
    const dists = Object.fromEntries(view.players.map(p => [p.id, handDistribution(view, p, counts, random() < cfg.forget)]));
    // 道化などで見られたのは、前から持っている方（手札の先頭）
    const exposedOld = view.exposedTo.length > 0;
    const candidates = [];
    const push = (command, value) => candidates.push({ command, value: value + (random() * 2 - 1) * cfg.noise });

    view.legal.forEach(({ card, targets, pick }) => {
        const rest = [...view.hand];
        rest.splice(rest.indexOf(card), 1);
        const remaining = rest[0];
        const keepsOld = view.hand.indexOf(remaining) === 0;
        const keep = keepValue(num(remaining), view, exposedOld && keepsOld);
        const base = { type: 'play', card, target: null, guess: null };
        if (targets.length === 0) {
            const bonus = {
                [PRINCESS]: -10, [HANDMAID]: 0.25 + (exposedOld ? 0.3 : 0), [CHANCELLOR]: 0.2, [SPY]: spyValue(view),
                [CONSTABLE]: 0.25, [COUNT]: 0.25, [ASSASSIN]: -0.2
            }[card] ?? 0;
            push(base, keep + bonus);
            return;
        }
        if (pick) {
            // 2人まで選ぶカード：組を全部試す
            const forced = view.forced;
            const pairs = [];
            targets.forEach((a, i) => {
                if (pick[0] === 1) pairs.push([a]);
                targets.slice(i + 1).forEach(b => pairs.push([a, b]));
            });
            pairs.filter(pair => forced === null || pair.includes(forced)).forEach(pair => {
                const command = { ...base, target: pair[0], ...(pair.length > 1 ? { target2: pair[1] } : {}) };
                const unknown = pair.filter(s => s !== me && view.players[s].known === null).length;
                let value = keep + 0.15 * unknown;
                if (card === CARDINAL && pair.includes(me)) {
                    const other = pair.find(s => s !== me);
                    value = keepValue(expectedNumber(dists[other]), view, true) - 0.05;
                }
                push(command, value);
            });
            return;
        }
        targets.forEach(target => {
            const d = dists[target];
            if (card === GUARD) {
                // 兵士以外で、一番ありそうな数を言う
                const guess = bestNumber(card, d);
                push({ ...base, target, guess: guess.n }, keep + guess.p * eliminateValue - (view.premium ? d[ASSASSIN] * 1.5 : 0));
            } else if (card === BISHOP) {
                const guess = bestNumber(card, d);
                push({ ...base, target, guess: guess.n }, keep + guess.p * 1.5);
            } else if (card === PRIEST) {
                push({ ...base, target }, keep + (view.players[target].known === null ? 0.22 : 0));
            } else if (card === BARON || card === DOWAGER) {
                const mine = num(remaining);
                const lower = chance(d, x => x < mine);
                const higher = chance(d, x => x > mine);
                const [win, lose] = card === BARON ? [lower, higher] : [higher, lower];
                push({ ...base, target }, keep + win * eliminateValue - lose * 1.3);
            } else if (card === PRINCE) {
                if (target === me) {
                    // 自分を選ぶと、残した手札を捨てて引き直す
                    if (remaining === PRINCESS) push({ ...base, target }, -10);
                    else push({ ...base, target }, expectedDrawValue(counts, view) - 0.05);
                } else {
                    push({ ...base, target }, keep + d[PRINCESS] * eliminateValue + 0.05);
                }
            } else if (card === KING) {
                push({ ...base, target }, keepValue(expectedNumber(d), view, true) - 0.1);
            } else if (card === JESTER) {
                // 印の多い人・守られていない人ほど、勝ちそう
                push({ ...base, target }, keep + 0.2 + view.players[target].tokens * 0.03);
            } else if (card === SYCOPHANT) {
                push({ ...base, target }, keep + (target === me ? 0.05 : 0.15));
            }
        });
    });
    // 宰相・大臣・僧侶・スパイは、上の「選べる人がいない」形で入る
    return candidates;
}

function spyValue(view) {
    const others = view.players.filter(p => !p.out && p.id !== view.seat && p.discards.includes(SPY));
    const mine = view.players[view.seat].discards.includes(SPY);
    return others.length === 0 && !mine ? 0.35 : 0.05;
}

function expectedDrawValue(counts, view) {
    const total = counts.reduce((a, b) => a + b, 0) || 1;
    return counts.reduce((s, n, v) => s + (n > 0 ? (n / total) * (v === PRINCESS ? -1 : keepValue(numberOf(v, view.premium), view, false)) : 0), 0);
}

// 宰相で残すカード（一番強いもの）と、戻す順（ゆらぎで決める）
export function chooseKeep(view, cfg = LEVELS.normal, random = viewRandom(view)) {
    let best = null;
    view.hand.forEach(card => {
        const value = keepValue(numberOf(card, view.premium), view, false) + (random() * 2 - 1) * cfg.noise;
        if (!best || value > best.value) best = { card, value };
    });
    const bottom = [...view.hand];
    bottom.splice(bottom.indexOf(best.card), 1);
    if (random() < 0.5) bottom.reverse();
    return { type: 'keep', card: best.card, bottom };
}

// 大司教に当てられた：知られた札が小さければ引き直す（姫は捨てると脱落するので残す）
export function chooseRedraw(view, cfg = LEVELS.normal, random = viewRandom(view)) {
    const [card] = view.hand;
    const redraw = card !== PRINCESS && (cfg.noise > 1 ? random() < 0.5 : numberOf(card, view.premium) <= 4 || view.deckCount > 6);
    return { type: 'redraw', redraw };
}

// 断られたときに順に試す、いちばん単純な手
export function simpleCommands(view) {
    if (view.phase === 'redraw') return [{ type: 'redraw', redraw: false }];
    if (view.phase === 'chancellor') {
        const [card, ...bottom] = view.hand;
        return [{ type: 'keep', card, bottom }];
    }
    return (view.legal ?? []).map(l => {
        const forced = view.forced !== null && l.targets.includes(view.forced) ? view.forced : null;
        const target = forced ?? l.targets[0] ?? null;
        const target2 = l.pick?.[0] === 2 ? l.targets.find(s => s !== target) : undefined;
        return { type: 'play', card: l.card, target, guess: l.needsGuess ? guessNumbers(l.card, view.premium)[1] : null, ...(target2 === undefined ? {} : { target2 }) };
    });
}

export function chooseCommand(view, cfg = LEVELS.normal) {
    // やさしい：ほとんどはでたらめに打つ（判断用の乱数とは別の流れで決める）
    if (cfg.randomRate && createRandom(viewSeed(view) ^ 0x5bd1e995)() < cfg.randomRate) cfg = LEVELS.random;
    if (view.phase === 'chancellor') return chooseKeep(view, cfg);
    if (view.phase === 'redraw') return chooseRedraw(view, cfg);
    let best = null;
    scoreCandidates(view, cfg).forEach(c => { if (!best || c.value > best.value) best = c; });
    return best?.command ?? null;
}

// CPU の番なら 1 手打つ。打てたら true（CPU には自分のビューだけを渡す）
export function runCpuStep(game, levelOf = () => 'normal') {
    if (game.isOver()) return false;
    const seat = game.actor();
    if (!game.players[seat].isCPU) return false;
    const view = createGameView(game, seat);
    const level = levelOf(seat);
    const command = chooseCommand(view, LEVELS[Object.hasOwn(LEVELS, level) ? level : normalizeLevel(level)]);
    if (command && game.applyCommand(seat, command)) return true;
    // 想定外の断りでも止めない：一番単純な手を順に試す
    return simpleCommands(view).some(c => game.applyCommand(seat, c));
}

export const isCpuTurn = game => !game.isOver() && game.players[game.actor()].isCPU;

// ヒント：人の番に、CPU（いちばん強い設定）が選ぶ手を返す。CPU と同じく、その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (!(!game.isOver() && game.actor() === seat)) return null;
    return chooseCommand(createGameView(game, seat), LEVELS.strong);
}
