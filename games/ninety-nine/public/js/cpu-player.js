/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札や山札の中身はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 *
 * 出す札の選び方（K・9・4 は、合計がいくつでも出せる「切り札」。10は合計が10以上なら -10 でも出せる）
 * - つよい：見えていない札を配り直し、出し方ごとに最後の1人になるまで試し打ちして選ぶ（search.js）。下の見積もりの点も少し足して比べる
 * - ヒント：試し打ちをせず、点の見積もりで選ぶ。出したあとの合計で、次の人が出せる札を持っていない確率（見えていない札から見積もる）を高く、
 *   自分が次の番に出せなくなる確率を低くする。切り札は温存し、次の人を脱落させられるときに使う。
 *   残りが2人で、相手を脱落させる手があれば、必ず選ぶ
 * - ふつう：切り札（K・9・4）と10は、ほかに出せる札があれば温存する。半分は、合計がいちばん低くなる出し方を選ぶ
 * - やさしい：始めたばかりの人のような打ち方。切り札（4・9、次に K）を先に使ってしまい、残りは足す数の小さい札から出す
 *   （大きい札が手に残り、合計が上がると出せなくなる）。1割は、ふつうと同じ
 *   （ヒントは、選んだ強さに左右されない）
 */

import { DECK, LIMIT, isPlayable, isReverse, deltasOf, rankOf } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { choose } from './search.js';

export const PROFILES = {
    easy: { poor: 0.9 }, // 9割はへたな手（poor）、1割はふつう（normal）で選ぶ
    normal: { kind: 'normal' },
    // search：試し打ちの回数の合計・最初に全部の候補に使う割合・残す候補の数・打ち方の揺れ・打ち切る手数・長く残ることの加点・手の点を足す重み
    strong: { kind: 'strong', search: { rollouts: 8000, first: 0.4, keepers: 3, noise: 0.1, steps: 400, place: 0.2, prior: 0.0003 } },
    hint: { kind: 'strong' }, // ヒントの決め方（試し打ちをしない。選べる強さではない）
    random: { kind: 'random' } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// やさしいは、1手ごとに「へたな手」か「ふつう」かを引く
const resolve = (profile, random) => (profile.poor === undefined ? profile : random() < profile.poor ? { kind: 'poor' } : PROFILES.normal);

// 今動かす CPU の席
export function cpuActors(game) {
    if (game.isOver() || game.turn === null) return [];
    return game.players[game.turn]?.isCPU ? [game.turn] : [];
}

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ (game.commands.length + 1) * 7919, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const viewOf = (game, seat) => createGameView(game, seat, { since: game.logTotal, events: false });
const pick = (list, random) => list[Math.floor(random() * list.length)];

// 切り札：合計がいくつでも出せる（K は合計を99にする）
export const isTrump = (card) => 'K94'.includes(rankOf(card));

// 出し方の候補：[{ card, delta }]（出せる札ごとに、足す数の選び方を並べる）
export function optionsOf(hand, total) {
    return hand.flatMap(card => deltasOf(card, total).map(delta => ({ card, delta })));
}

// ---- 点の見積もり（つよいの試し打ちに足す値と、ヒント） ----

// 見えていない札（自分の手札と、捨て札（場に出た札・脱落した人の手札）以外）
export function unseenCards(view) {
    const known = new Set([...view.hand, ...view.discards]);
    return DECK.filter(card => !known.has(card));
}

// 見えていない札 pool から count 枚を持つ人が、合計 total のとき1枚も出せない確率（超幾何分布）
export function chanceStuck(pool, count, total) {
    if (count <= 0) return 1;
    const bad = pool.filter(card => !isPlayable(card, total)).length;
    let p = 1;
    for (let i = 0; i < count; i++) p *= Math.max(0, bad - i) / Math.max(1, pool.length - i);
    return p;
}

// view の席 seat の次に番が来る席（向き dir、脱落していない人）
function nextAliveIn(view, seat, dir) {
    const count = view.players.length;
    for (let i = 1; i <= count; i++) {
        const next = (seat + dir * i + count * i) % count;
        if (view.players[next].alive) return next;
    }
    return seat;
}

// つよいの点数の重み
export const WEIGHTS = { kill: 90, stuck: 140, keep: 30, low: -0.3 };

// ふつうが、切り札を温存する割合（残りは、出せる札からそのまま選ぶ）
export const TUNING = { careful: 0.6 };
// 次の番までに、ほかの人が合計を上げる見込み（1人あたり）
const RISE_PER_TURN = 5;

// card を delta で出す手の点数（高いほどよい）
function scoreOption(view, { card, delta }, pool) {
    const after = view.total + delta;
    const rest = view.hand.filter((_, i) => i !== view.hand.indexOf(card));
    const alive = view.players.filter(p => p.alive).length;
    const dir = isReverse(card) ? -view.dir : view.dir;
    const next = nextAliveIn(view, view.you, dir);
    const kill = chanceStuck(pool, view.players[next].count, after);
    if (alive === 2 && kill > 0.999) return 1e6;
    // 自分の次の番：合計がいくつか上がっているはず。出せる札が残るか、引く1枚が出せるか
    const later = Math.min(LIMIT, after + RISE_PER_TURN * (alive - 1));
    const playableRest = rest.filter(c => isPlayable(c, later)).length;
    const drawStuck = pool.length ? pool.filter(c => !isPlayable(c, later)).length / pool.length : 1;
    const stuck = playableRest > 0 ? 0 : drawStuck;
    const trumps = rest.filter(isTrump).length;
    return WEIGHTS.kill * kill - WEIGHTS.stuck * stuck + WEIGHTS.keep * trumps + WEIGHTS.keep * 0.3 * playableRest - WEIGHTS.low * after;
}

function decideStrong(view, options, random, search) {
    const pool = unseenCards(view);
    // 同じ数字で同じ足し方の出し方は、1つにまとめて試し打ちする
    if (search) {
        const distinct = options.filter((o, i) => options.findIndex(p => rankOf(p.card) === rankOf(o.card) && p.delta === o.delta) === i);
        if (distinct.length === 1) return distinct[0];
        const priors = distinct.map(option => search.prior * scoreOption(view, option, pool));
        return distinct[choose(view, distinct, priors, random, search)];
    }
    let best = null;
    options.forEach(option => {
        const score = scoreOption(view, option, pool) + random() * 0.01;
        if (!best || score > best.score) best = { ...option, score };
    });
    return best;
}

function decideNormal(view, options, random) {
    if (random() >= TUNING.careful) return pick(options, random);
    // 切り札と10は、ほかに出せる札があれば温存する
    const plain = options.filter(o => !isTrump(o.card) && rankOf(o.card) !== 'T');
    const noTrump = options.filter(o => !isTrump(o.card));
    const pool = plain.length > 0 ? plain : noTrump.length > 0 ? noTrump : options;
    if (random() < 0.5) {
        const lowest = Math.min(...pool.map(o => o.delta));
        return pick(pool.filter(o => o.delta === lowest), random);
    }
    return pick(pool, random);
}

function decideRandom(view, options, random) {
    return pick(options, random);
}

// へたな手：切り札があれば先に使う（4・9、次に K）。なければ、足す数の小さい出し方
function decidePoor(view, options) {
    const trump = options.find(o => isTrump(o.card) && rankOf(o.card) !== 'K') ?? options.find(o => isTrump(o.card));
    return trump ?? options.reduce((low, o) => (o.delta < low.delta ? o : low));
}

// ビューだけから、手番の席の次の1手を決める。出せる札がなければ null（脱落している）
export function decide(view, random, profile = PROFILES.normal) {
    const options = optionsOf(view.hand, view.total);
    if (options.length === 0) return null;
    const chosen = resolve(profile, random);
    const choice = chosen.kind === 'strong' ? decideStrong(view, options, random, chosen.search)
        : chosen.kind === 'normal' ? decideNormal(view, options, random)
            : chosen.kind === 'poor' ? decidePoor(view, options)
            : decideRandom(view, options, random);
    // 足す数は、選ぶ余地があるときだけ付ける
    const multi = deltasOf(choice.card, view.total).length > 1;
    return { type: 'play', card: choice.card, delta: multi ? choice.delta : null };
}

// ---- 入口 ----

// seat の CPU の手
export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decide(viewOf(game, seat), cpuRandom(game, seat), profile);
}

// seat の CPU に1手打たせる。手番でなければ何もしない
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (game.isOver() || seat !== game.turn) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    // 決められなかったときは、必ず通る手を打つ
    const [first] = optionsOf(game.playable(seat), game.total);
    return first ? game.applyCommand(seat, { type: 'play', card: first.card, delta: first.delta }) : false;
}

// ヒント：自分の番に、点の見積もりで選ぶ手を返す。その席から見えることだけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.hint);
}
