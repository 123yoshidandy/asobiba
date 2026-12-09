/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（輪の札の中身はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 *
 * 手の種類は2つ：輪の札を1枚めくる（中身は分からない）／手元の札を1枚出す（何が出るか分かっている）
 * 輪の札の中身は分からないが、場と全員の手元の札は見えているので、輪に残っている札は数えれば分かる
 *
 * - つよい：輪に残っている札を数えて、めくったときにそろう確率を知る。手元の札のうち、そろわない札を出して手元を減らす
 *   （出す札は、次の人がめくったときに、そろう確率がいちばん高くなる札。次の人の手元にそろわない札があれば、逃げられるので重くは見ない）。
 *   手元の札が最少で、めくってもそろう心配が小さいときは、輪をめくって終わりを早める。場が大きいほど、そろうのを避ける
 * - ふつう：場の一番上とそろわない手元の札があれば、たいていそれを出す（どれかは選ばない）。なければ、輪をめくる
 * - やさしい：ほとんどでたらめ（そろう札も出す）
 */

import { DECK, matches } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';

export const PROFILES = {
    easy: { sensible: 0.15 },   // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { safeRate: 0.8 },
    strong: { counting: true },
    random: { random: true }    // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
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

// 今動かす CPU の席（手番の席が CPU のとき）
export function cpuActors(game) {
    if (game.isOver()) return [];
    return game.players[game.turn]?.isCPU ? [game.turn] : [];
}

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const viewOf = (game, seat) => createGameView(game, seat, { since: game.logs.length, events: false });
const pick = (list, random) => list[Math.floor(random() * list.length)];

// ---- 数える ----

// 輪に残っている札（場と全員の手元に出ていない札）
export function unseenCards(view) {
    const seen = new Set([...view.table, ...view.players.flatMap(p => p.hand)]);
    return DECK.filter(card => !seen.has(card));
}

// 輪の札を1枚めくったとき、card の上にそろう札の数（unseen のうち、同じマークか同じ数字）
const mass = (card, unseen) => unseen.filter(u => matches(u, card)).length;

// ---- 選ぶ ----

export function decideCommand(view, random, profile = PROFILES.normal) {
    const me = view.players[view.you];
    const hand = me.hand;
    const top = view.table.at(-1) ?? null;
    const slots = view.ring.flatMap((on, i) => (on ? [i] : []));
    const flip = () => ({ type: 'flip', slot: pick(slots, random) });
    profile = resolve(profile, random);
    if (hand.length === 0) return flip();

    if (profile.random) {
        const i = Math.floor(random() * (hand.length + 1));
        return i === hand.length ? flip() : { type: 'play', card: hand[i] };
    }

    const safe = hand.filter(card => !matches(card, top));
    if (!profile.counting) {
        return safe.length > 0 && random() < profile.safeRate ? { type: 'play', card: pick(safe, random) } : flip();
    }

    // つよい：数えて、いちばん得な手を選ぶ（同点はでたらめに）
    const unseen = unseenCards(view);
    const n = Math.max(1, unseen.length);
    const size = view.table.length;
    const next = view.players[(view.you + 1) % view.players.length];
    const options = safe.map(card => {
        // 手元が1枚減る（+1）。次の人がめくってそろう確率（そろえば、場に出した札も含めて引き取る）を、重みを付けて足す
        const escapes = next.hand.some(h => !matches(h, card));
        const damage = (escapes ? 0.15 : 1) * (mass(card, unseen) / n) * (size + 2);
        return { command: { type: 'play', card }, value: 1 + damage };
    });
    // 輪をめくる：そろう確率 × 引き取る枚数が損。手元が最少なら、終わりに近づく分だけ少し得
    const risk = top ? (mass(top, unseen) / n) * (size + 1) : 0;
    const leading = view.players.every(p => p.id === view.you || p.count > me.count);
    options.push({ command: flip(), value: -risk + (leading ? 1.5 : 0) });
    const best = Math.max(...options.map(o => o.value));
    return pick(options.filter(o => o.value >= best - 1e-9), random).command;
}

// ---- 入口 ----

// seat の CPU の手
export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decideCommand(viewOf(game, seat), cpuRandom(game, seat), profile);
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手（輪の最初の札をめくる）を試す（必ず前に進める）
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (game.isOver() || !game.players[seat] || seat !== game.turn) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    return Boolean((command && game.applyCommand(seat, command)) || game.applyCommand(seat, { type: 'flip', slot: game.slots()[0] }));
}

// ヒント：自分の番に、CPU（つよいの決め方）が選ぶ手を返す。その席から見て知りえたことだけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
