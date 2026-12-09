/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札の中身はのぞかない。追えていた札だけを使う）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 *
 * 引く場所の選び方
 * - つよい：場所を追えている札を使う（自分の札とそろう札を引き、ババは引かない）。
 *   相手がババを持っていると知っていて場所が分からないときは、そろわないと分かっている札に逃げる
 * - ふつう：追えているババは、たいてい避け、そろうと分かっている札を引く。場所の分からない札のことは考えない。
 *   あとは、席ごとに決まった癖（よく引く区分と、飛び出した札への反応）で選ぶ
 * - やさしい：ほとんどでたらめ
 *
 * 並べ方の選び方（引いたあとに並べ直す）
 * - つよい：毎回まぜて、場所を追わせない。ババは、次に引く人がよく引く区分に置く。
 *   飛び出した札をよく引く相手にはババを飛び出させ、避ける相手には別の札を飛び出させる
 * - ふつう：半分くらいの確率でまぜるだけ。ときどき1枚を飛び出させる（ババのことが多い）
 * - やさしい：並べ替えない（引いた札は右端に置いたまま）
 *
 * ジジ抜きでは、ババの代わりに「あやしい札」（同じ数字の組がもう1組捨てられた札）を同じように扱う
 */

import { rankOf, isJoker, bucketOf } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { track: 'known', avoid: 0.75, habit: true, shuffle: 0.5, raise: 0.3, tell: 0.65 },
    strong: { track: 'all', avoid: 1, habit: false, shuffle: 1, read: true },
    random: { random: true } // でたらめに引き、並べ替えない（強さを測る比較用。選べる強さではない）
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

// 今動かす CPU の席：並べ方をまだ決めていない CPU（始まりと、人から引き継いだとき）が先、次に手番の CPU
export function cpuActors(game) {
    if (game.isOver()) return [];
    const pending = game.players.filter(p => p.isCPU && p.hand.length > 0 && game.dirty[p.id] && p.id !== game.turn).map(p => p.id);
    return game.players[game.turn]?.isCPU ? [...pending, game.turn] : pending;
}

function cpuRandom(game, seat, salt = 0) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ (game.commands.length + salt * 7919), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const viewOf = (game, seat) => createGameView(game, seat, { since: game.logs.length, events: false });
const pick = (list, random) => list[Math.floor(random() * list.length)];

// 席ごとの癖（ふつうの CPU）：よく引く区分と、飛び出した札を引きたがるか避けるか。シードと席で決まり、ゲームの間は変わらない
export function habitOf(seed, seat) {
    const random = createRandom(Math.imul((seed ^ 0x5bd1e995) >>> 0, seat * 2 + 3) >>> 0);
    return { bucket: Math.floor(random() * 3), raised: random() < 0.5 ? 2.6 : 0.3 };
}

// ---- あやしい札 ----

// 持っていると負けに近づく札か。ババ抜きはジョーカー。ジジ抜きは、同じ数字の組がちょうど1組捨てられている札（相手がいないかもしれない）
export function isHot(card, view) {
    if (view.mode === 'baba') return isJoker(card);
    return view.discards.filter(pair => rankOf(pair[0]) === rankOf(card)).length === 1;
}

// ---- 引く ----

// 引く場所ごとの値（大きいほど引きたい）
export function drawValues(view, profile) {
    const target = view.target;
    const count = view.players[target].count;
    const known = view.known[target] ?? [];
    const loose = view.loose[target] ?? [];
    const mine = new Set(view.hand.filter(c => !isJoker(c)).map(rankOf));
    const unknown = Array.from({ length: count }, (_, i) => i).filter(i => !known[i]).length;
    // 場所の分からないあやしい札が、分からない場所のどれかにある
    const looseHot = loose.filter(c => isHot(c, view) && !mine.has(rankOf(c))).length;
    const hidden = unknown > 0 ? 0.3 * 3 - Math.min(1, looseHot / unknown) * 10 : 0;
    return Array.from({ length: count }, (_, i) => {
        const card = known[i];
        if (!card) return profile.track === 'all' ? hidden : 0;
        if (isJoker(card)) return -10;
        if (mine.has(rankOf(card))) return 3;
        if (isHot(card, view)) return -2;
        // そろわないと分かっている札より、分からない札を引く（つよいだけ）
        return profile.track === 'all' ? -0.5 : 0;
    });
}

export function decideDraw(view, random, profile = PROFILES.normal, seed = 0) {
    const count = view.players[view.target].count;
    const all = Array.from({ length: count }, (_, i) => i);
    profile = resolve(profile, random);
    if (profile.random || count === 1) return pick(all, random);
    const values = drawValues(view, profile);
    let pool = all;
    if (random() < profile.avoid) {
        const best = Math.max(...values);
        pool = all.filter(i => values[i] >= best - 1e-9);
    }
    if (!profile.habit) return pick(pool, random);
    // 癖：よく引く区分と、飛び出した札への反応で重みを付ける
    const habit = habitOf(seed, view.you);
    const raised = view.players[view.target].raised;
    const weights = pool.map(i => (bucketOf(i, count) === habit.bucket ? 2.4 : 1) * (i === raised ? habit.raised : 1));
    let roll = random() * weights.reduce((s, w) => s + w, 0);
    for (let k = 0; k < pool.length; k++) {
        roll -= weights[k];
        if (roll < 0) return pool[k];
    }
    return pool.at(-1);
}

// ---- 並べる ----

function shuffled(count, random) {
    const order = Array.from({ length: count }, (_, i) => i);
    for (let i = count - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
}

// 次に自分から引く人（次の、まだ札を持っている席）
function nextDrawer(view) {
    const count = view.players.length;
    for (let step = 1; step < count; step++) {
        const seat = (view.you + step) % count;
        if (view.players[seat].count > 0) return seat;
    }
    return null;
}

// 並べ方 { order, raised } を決める。order[新しい場所] = 今の場所
export function decideArrange(view, random, profile = PROFILES.normal) {
    const hand = view.hand;
    const count = hand.length;
    const keep = { order: hand.map((_, i) => i), raised: view.players[view.you].raised };
    profile = resolve(profile, random);
    if (profile.random || count < 2) return keep;
    const hotAt = hand.findIndex(c => isHot(c, view));

    if (!profile.read) {
        // ふつう：ときどきまぜる。ときどき1枚を飛び出させる（ババを持っていれば、ババのことが多い）
        const order = random() < profile.shuffle ? shuffled(count, random) : keep.order;
        let raised = null;
        if (random() < profile.raise) {
            const hotNow = order.indexOf(hotAt);
            raised = hotAt >= 0 && random() < profile.tell ? hotNow : Math.floor(random() * count);
        }
        return { order, raised };
    }

    // つよい：毎回まぜる。あやしい札は、次に引く人がよく引く区分へ
    const order = shuffled(count, random);
    if (hotAt < 0) return { order, raised: null };
    const drawer = nextDrawer(view);
    const habit = drawer === null ? { buckets: [0, 0, 0], offered: 0, taken: 0 } : view.players[drawer].habit;
    const total = habit.buckets.reduce((s, n) => s + n, 0);
    const slots = order.map((_, i) => i);
    let spot = pick(slots, random);
    if (total >= 3) {
        // その区分に場所があるものの中で、一番よく引かれる区分
        const used = [0, 1, 2].filter(b => slots.some(i => bucketOf(i, count) === b));
        const top = Math.max(...used.map(b => habit.buckets[b]));
        const lead = top / total;
        // かたよりがはっきりしているときだけ寄せる（毎回同じ場所に置くと、相手に読まれる）
        if (lead > 0.45) {
            const bucket = pick(used.filter(b => habit.buckets[b] === top), random);
            spot = pick(slots.filter(i => bucketOf(i, count) === bucket), random);
        }
    }
    const at = order.indexOf(hotAt);
    [order[at], order[spot]] = [order[spot], order[at]];

    // 飛び出した札への反応を見て、ババを飛び出させるか、別の札でおとりにする
    let raised = null;
    const others = slots.filter(i => i !== spot);
    if (habit.offered >= 2) {
        const rate = habit.taken / habit.offered;
        if (rate >= 0.5) raised = spot;
        else if (rate <= 0.2) raised = pick(others, random);
    } else {
        const roll = random();
        if (roll < 0.25) raised = spot;
        else if (roll < 0.4) raised = pick(others, random);
    }
    return { order, raised };
}

// ---- 入口 ----

// seat の CPU の引く手
export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return { type: 'draw', index: decideDraw(viewOf(game, seat), cpuRandom(game, seat), profile, game.options.seed) };
}

function arrangeFor(game, seat, profile) {
    const command = decideArrange(viewOf(game, seat), cpuRandom(game, seat, 1), profile);
    return game.applyCommand(seat, { type: 'arrange', ...command })
        || game.applyCommand(seat, { type: 'arrange', order: game.players[seat].hand.map((_, i) => i), raised: null });
}

// seat の CPU に1手打たせる。手番なら引いて、そのあと手札を並べ直す。手番でなければ、並べ方だけを決める
// 決めた手が断られたら、いちばん単純な手を試す（必ず前に進める）
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (game.isOver() || !game.players[seat] || game.players[seat].hand.length === 0) return false;
    if (seat !== game.turn) return game.dirty[seat] ? arrangeFor(game, seat, profile) : false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (!(command && game.applyCommand(seat, command)) && !game.applyCommand(seat, { type: 'draw', index: 0 })) return false;
    if (!game.isOver() && game.players[seat].hand.length > 0) {
        try {
            arrangeFor(game, seat, profile);
        } catch (error) {
            console.error(error);
        }
    }
    return true;
}

// ヒント：自分が引く番に、CPU（つよいの決め方）が選ぶ場所を返す。その席から見て知りえたことだけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}

