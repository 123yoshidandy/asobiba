/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札や山札の中身はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 選べるのは「どの札を出すか」だけ（出せる札がなければ山札から引く。引くかどうかの選択はない）
 *
 * - normal（ふつう）：ひと目でわかる決め方
 *   - 始める：一番長いスートの、一番高い札（取りやすく、手札を減らしやすい）
 *   - 続ける：出せる札のうち、点数が一番高い札（残って失点になる札から先に捨てる）
 *   - 1割は、でたらめに選ぶ
 * - strong（つよい）：見えていない札を配り直し、出せる札ごとにラウンドの終わりまで試し打ちして選ぶ（search.js）。下の点数も足して比べる（誤りはない）
 * - ヒント：試し打ちをせず、見えていない札を数えて、出す札の良さを点数にする。点数の中身：
 *   - 取る見込み：自分より強い札を、あとの人がどれだけ持っていそうか
 *   - 引かせる見込み：始めるとき、あとの人が出せない確率（引いた人は、同じスートと数字を持っていないとわかる）
 *   - 出したあとの手札が、これから出される札にどれだけ合わせられるか（引かないですむか）
 *   - 残る札の点数（相手が上がりそうなときは、重く見る）
 * - easy（やさしい）：始めたばかりの人のように、出せる札のうち、いちばん弱い札を出す（強い札が手に残る）。4割は、出せる札から無作為
 */

import { DECK, suitOf, rankOf, pointsOf, matches } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { choose } from './search.js';

export const PROFILES = {
    easy: { low: true, randomRate: 0.4 }, // いちばん弱い札を出す。randomRate の割合は、出せる札から無作為
    normal: { model: false, blunder: 0.1 },
    // search：試し打ちの回数の合計・最初に全部の候補に使う割合・残す候補の数・打ち方の揺れ・打ち切る手数・上がりと勝ち負けの加点・手の点を足す重み
    strong: { model: true, blunder: 0, search: { rollouts: 4000, first: 0.4, keepers: 3, noise: 0, steps: 300, out: 10, win: 50, prior: 1 } },
    hint: { model: true, blunder: 0 }, // ヒントの決め方（試し打ちをしない。選べる強さではない）
    random: { random: true } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();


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
    if (view.legal.length === 0) return view.canDraw ? { type: 'draw' } : null;
    return { type: 'play', card: decidePlay(view, cpuRandom(game, seat), profile) };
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
    if (game.canDraw(seat)) return game.applyCommand(seat, { type: 'draw' });
    return game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[0] });
}

// ---- 出す札を決める ----

const pointsOfAll = (cards) => cards.reduce((s, c) => s + pointsOf(c), 0);

export function decidePlay(view, random, profile = PROFILES.normal) {
    const legal = view.legal;
    if (legal.length === 1) return legal[0];
    // やさしい：始めたばかりの人のように、弱い札から出す（強い札が手に残る）
    if (profile.low) return random() < profile.randomRate ? legal[Math.floor(random() * legal.length)] : best(legal, c => -rankOf(c));
    if (profile.random || random() < profile.blunder) return legal[Math.floor(random() * legal.length)];
    return profile.model ? decideWithModel(view, random, profile.search) : decideSimple(view);
}

// ふつう：始めるときは一番長いスートの一番高い札、続けるときは点数の高い札
function decideSimple(view) {
    const legal = view.legal;
    if (view.trick.length > 0) return best(legal, c => pointsOf(c) * 100 + rankOf(c));
    const length = (suit) => view.hand.filter(c => suitOf(c) === suit).length;
    return best(legal, c => length(suitOf(c)) * 1000 + rankOf(c) * 10 + pointsOf(c) * 0.01);
}

// 点数が一番大きい札（同点なら先に出てきた札）
function best(cards, score) {
    let top = cards[0];
    let topScore = score(top);
    for (const card of cards.slice(1)) {
        const s = score(card);
        if (s > topScore) {
            top = card;
            topScore = s;
        }
    }
    return top;
}

// ---- 見えていない札を数える点数（つよいの試し打ちに足す値と、ヒント） ----

const WEIGHTS = { win: 2.2, force: 1.6, flex: 3.0, points: 0.35, urgentPoints: 0.6 };

// 見えていない札（山札と、ほかの人の手札）を、持っていない札（lacks）を除いて、人ごとに数える
function buildModel(view) {
    const seen = new Set([...view.hand, ...view.played]);
    const unseen = DECK.filter(c => !seen.has(c));
    const opponents = view.players.filter(p => p.id !== view.you).map(p => {
        const pool = unseen.filter(c => !p.lacks.suits.includes(suitOf(c)) && !p.lacks.ranks.includes(c[0]));
        return { id: p.id, count: p.count, pool };
    });
    return { unseen, opponents };
}

// その人が、cards のどれかを持っている確率（その人の手札が、持てる札の中から一様に選ばれたとみなす）
function probHas(opponent, cards) {
    const size = opponent.pool.length;
    if (size === 0 || opponent.count === 0) return 0;
    const n = cards.filter(c => opponent.pool.includes(c)).length;
    if (n === 0) return 0;
    return 1 - (1 - Math.min(1, n / size)) ** opponent.count;
}

// これから札を出す人（自分のあと、トリックを始めた人の前まで）
function laterOpponents(view, model) {
    if (view.trick.length === 0) return model.opponents;
    const later = new Set();
    for (let seat = (view.you + 1) % view.players.length; seat !== view.leader; seat = (seat + 1) % view.players.length) later.add(seat);
    return model.opponents.filter(o => later.has(o.id));
}

// 手札が、これから出される札（見えていない札）のどれだけに合わせられるか（0〜1）
function coverage(hand, unseen) {
    if (hand.length === 0 || unseen.length === 0) return 0;
    const suits = new Set(hand.map(suitOf));
    const ranks = new Set(hand.map(c => c[0]));
    return unseen.filter(c => suits.has(suitOf(c)) || ranks.has(c[0])).length / unseen.length;
}

function decideWithModel(view, random, search) {
    const model = buildModel(view);
    const later = laterOpponents(view, model);
    const leading = view.trick.length === 0;
    const lead = leading ? null : view.trick[0].card;
    const topInTrick = leading ? 0 : Math.max(...view.trick.filter(t => suitOf(t.card) === suitOf(lead)).map(t => rankOf(t.card)));
    const urgent = model.opponents.some(o => o.count <= 3);
    const pointsWeight = WEIGHTS.points + (urgent ? WEIGHTS.urgentPoints : 0);
    const stockFactor = view.drawCount > 0 ? 1 : 0.2;

    const score = (card) => {
        const rest = view.hand.filter(c => c !== card);
        if (rest.length === 0) return 1000;
        // 取る見込み：同じスートで、自分より強い札を、あとの人が持っていなければ取れる
        let win = 0;
        if (leading || (suitOf(card) === suitOf(lead) && rankOf(card) > topInTrick)) {
            const beaters = model.unseen.filter(c => suitOf(c) === suitOf(card) && rankOf(c) > rankOf(card));
            win = later.reduce((p, o) => p * (1 - probHas(o, beaters)), 1);
        }
        // 引かせる見込み：始めるとき、あとの人が出せない確率の合計
        let force = 0;
        if (leading) {
            const matching = model.unseen.filter(c => matches(c, card));
            force = later.reduce((s, o) => s + 1 - probHas(o, matching), 0) * stockFactor;
        }
        return WEIGHTS.win * win + WEIGHTS.force * force + WEIGHTS.flex * coverage(rest, model.unseen)
            - pointsWeight * pointsOfAll(rest) / 10 + random() * 0.01;
    };
    if (!search) return best(view.legal, score);
    // 出したら上がれる札は、そのまま出す
    if (view.hand.length === 1) return view.legal[0];
    return choose(view, view.legal, view.legal.map(card => search.prior * score(card)), random, search);
}

// ヒント：人が操作する番に、点数の決め方（試し打ちなし）で選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.hint);
}
