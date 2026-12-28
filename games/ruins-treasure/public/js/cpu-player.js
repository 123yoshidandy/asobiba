/**
 * CPU の「進む／戻る」を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（山札の並びや、ほかの人が先に決めた中身はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う
 * - 山札に残る札は、めくった札と抜いた札から分かる（全員が知っている情報）
 * - strong（つよい）：次の札の期待値で決める。戻る人が何人になりそうかで、道の余りの分け前と宝の分け前を見積もる。
 *   最後の探検では、順位を見て、戻って勝てるなら戻り、戻っても届かないなら進む
 * - normal（ふつう）：手元の宝と危険な札の割合から決め、揺れを混ぜる（人数や道の余り、順位は見ない）
 * - easy（やさしい）：ほとんどは、でたらめに決める
 * - random（強さを測る比較用。画面では選べない）：でたらめ
 */

import { fullDeck, ROUNDS } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { kind: 'normal', sensible: 0.25 },
    normal: { kind: 'normal' },
    strong: { kind: 'strong' },
    random: { kind: 'random' }
};

export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const normalizeLevel = createNormalizeLevel();

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// 山札に残っている札（見えている情報から数える）
export function unseen(view) {
    const rest = fullDeck();
    const take = (match) => { const i = rest.findIndex(match); if (i >= 0) rest.splice(i, 1); };
    view.removed.forEach(kind => take(c => c.kind === kind));
    view.path.forEach(card => take(c => (card.type === 'hazard' ? c.kind === card.kind : c.value === card.value)));
    return rest;
}

// 次の札で、探検が終わる割合
export function bustRisk(view) {
    const rest = unseen(view);
    const seen = new Set(view.path.filter(c => c.type === 'hazard').map(c => c.kind));
    return rest.length === 0 ? 0 : rest.filter(c => seen.has(c.kind)).length / rest.length;
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    const random = cpuRandom(game, seat);
    if (profile.kind === 'random' || (profile.sensible !== undefined && random() >= profile.sensible)) {
        return { type: 'choose', go: random() < 0.65 };
    }
    return { type: 'choose', go: profile.kind === 'strong' ? decideStrong(view, random) : decideNormal(view, random) };
}

export function decideNormal(view, random) {
    const me = view.players[view.you];
    // 手元の宝が多いほど、少しの危険でも戻る
    const risk = bustRisk(view);
    const limit = 3.2 + random() * 3;
    return risk * (me.held + 6) < limit * 0.5 && risk < 0.3 + random() * 0.15;
}

export function decideStrong(view, random = () => 0.5) {
    const me = view.players[view.you];
    const rest = unseen(view);
    const inside = view.players.filter(p => p.inside);
    const others = inside.filter(p => p.id !== view.you);
    const risk = bustRisk(view);
    // 戻りそうな人の数の見込み（手元が多く、危ないほど戻る）
    const leaveChance = (p) => Math.min(0.9, Math.max(0.03, risk * 1.6 + p.held * risk * 0.12));
    const leavers = others.reduce((s, p) => s + leaveChance(p), 0);
    const back = me.held + Math.floor(view.pool / (1 + leavers));
    const stayers = 1 + Math.max(0, others.length - leavers);
    const gain = rest.reduce((s, c) => s + (c.type === 'treasure' ? c.value / stayers : 0), 0) / Math.max(1, rest.length);

    if (view.round === ROUNDS) {
        const rivals = view.players.filter(p => p.id !== view.you);
        // 相手がこの探検で持ち帰れる見込み（中にいる人は手元の分まで）
        const rivalBest = Math.max(...rivals.map(p => p.saved + (p.inside ? p.held : 0)));
        const banked = me.saved + back;
        if (banked > rivalBest + (others.length > 0 ? 3 : 0)) return false;
        // 中にほかの人がいなければ、同点でも勝ち（同点の1位は、どちらも勝ち）なので、欲張らずに戻る
        if (others.length === 0 && banked >= rivalBest) return false;
        if (banked <= Math.max(...rivals.map(p => p.saved))) return true; // 戻っても勝てないので、進む
    }
    // 残った人が減るほど、この先の分け前と道の余りが増えるぶんを上乗せする
    const future = 0.9 * gain * (1 - risk);
    // つよい CPU どうしがそろって同じ所で戻らないように、少しだけ揺らす
    return (1 - risk) * (me.held + gain + future) * (0.8 + random() * 0.4) > back;
}

// seat の CPU に1手打たせる
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    return game.applyCommand(seat, { type: 'choose', go: false });
}

// ヒント：つよいと同じ判断を返す（その席から見える情報だけで決める。状態は変えない）
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
