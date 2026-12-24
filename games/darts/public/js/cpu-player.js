/**
 * CPU の手を決める（DOM に依存しない）
 * CPU の手は「どこを狙うか」と「ばらつきの半径」。実際に刺さる位置は、ゲームが狙い・ばらつき・シードから決める（人と同じ入口）
 * - ゲームの乱数は使わない。シードには、ゲームのシードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - やさしい：ばらつきが大きい。01 は、残りが 40 以下になるまで、トリプル20 を狙い続ける
 * - ふつう：ばらつきが中くらい。狙いはトリプル20。01 は、残りが 60 以下になったら上がりを狙う
 * - つよい：ばらつきが小さい。01 の終盤は、チェックアウトの表（checkout.js）から、上がれるダブルを狙う
 *   クリケットは、点を取れる数字があれば取り、なければ開ける
 * - ヒントは強さによらず、つよいと同じ狙い方（ばらつきも同じ）で選ぶ
 */

import { aimPoint } from './board.js';
import { nextAim } from './checkout.js';
import { CRICKET_TARGETS, SHANGHAI_RINGS, ownerOf } from './game.js';
import { createRandom } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { spread: 64, finishAt: 40 },
    normal: { spread: 32, finishAt: 60 },
    strong: { spread: 20, finishAt: Infinity, smart: true },
    random: { spread: 70, finishAt: 0, wild: true } // 狙いもでたらめ（強さを測る比較用）
};

// 画面で選ぶ強さ
export { CPU_LEVELS };

// 旧い強さの id を今の id に読み替える（保存した設定や部屋の設定を読むときに通す）
export const normalizeLevel = createNormalizeLevel();

// 今、操作できる CPU の席（なければ null）
export function cpuSeat(game) {
    if (game.isOver()) return null;
    return game.actors().find(seat => game.players[seat].isCPU) ?? null;
}

export const isCpuTurn = (game) => cpuSeat(game) !== null;

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const named = (kind, number) => {
    const aim = aimPoint(kind, number);
    const label = kind === 'BULL' ? 'BULL' : kind === 'OB' ? '25' : `${kind}${number}`;
    return { kind, number, ...aim, label };
};

// 狙うところ：{ kind, number, x, y, label }
export function chooseAim(game, seat, profile, random) {
    if (profile.wild) return named('S', 1 + Math.floor(random() * 20));
    const { mode, doubleOut } = game.options;
    const s = game.state;
    if (mode === '01') {
        const rem = s.scores[seat];
        if (rem > profile.finishAt) return named('T', 20);
        const a = nextAim(rem, game.dartsLeft, doubleOut);
        return { kind: a.kind, number: a.number, x: a.aim.x, y: a.aim.y, label: a.label };
    }
    if (mode === 'countup') return named('T', 20);
    if (mode === 'shanghai') return chooseShanghaiAim(game, profile);
    if (mode === 'territory') return chooseTerritoryAim(game, seat, profile);
    return chooseCricketAim(game, seat, profile);
}

// シャンハイ：今の数字のトリプルを狙う。つよいは、1回の番で2種類そろったら、残りの1種類を狙う
function chooseShanghaiAim(game, profile) {
    const target = game.round;
    if (profile.smart) {
        const rings = new Set(game.state.turn.throws.filter(t => t.number === target).map(t => t.ring));
        const missing = SHANGHAI_RINGS.filter(ring => !rings.has(ring));
        if (missing.length === 1) return named({ single: 'S', double: 'D', triple: 'T' }[missing[0]], target);
    }
    return named('T', target);
}

// 陣取り：まだだれも取っていない数字を狙う。つよいは相手が取りかけの数字も邪魔し、ふつうは自分の取りかけを続け、やさしいは順番どおり
function chooseTerritoryAim(game, seat, profile) {
    const { marks } = game.state;
    const free = CRICKET_TARGETS.filter(t => ownerOf(marks, t) === null);
    const other = (t) => Math.max(0, ...game.players.map((_, i) => (i === seat ? 0 : marks[i][t])));
    let value = () => 0;
    // 取りかけを優先し、相手の取りかけも邪魔する。ブルは小さいので後回し
    if (profile.smart) value = (t) => marks[seat][t] * 3 + other(t) * 2 - (t === 25 ? 4 : 0);
    else if (profile.finishAt > 40) value = (t) => marks[seat][t] * 3 - (t === 25 ? 4 : 0);
    const target = free.slice().sort((a, b) => value(b) - value(a))[0] ?? 20;
    return named(target === 25 ? 'BULL' : 'T', target);
}

function chooseCricketAim(game, seat, profile) {
    const s = game.state;
    const marks = s.marks[seat];
    const open = (t) => game.players.some((_, other) => other !== seat && s.marks[other][t] < 3);
    const closing = CRICKET_TARGETS.filter(t => marks[t] < 3);
    const scoring = CRICKET_TARGETS.filter(t => marks[t] >= 3 && open(t));
    const maxOther = Math.max(-1, ...game.players.map((_, i) => (i === seat ? -1 : s.scores[i])));
    let target;
    if (profile.smart) {
        // 同点以下なら、点を取る。先にいるなら、閉じることを優先する
        if (scoring.length && (s.scores[seat] <= maxOther || !closing.length)) target = scoring[0];
        else target = closing[0] ?? scoring[0];
    } else {
        target = closing[0] ?? scoring[0];
    }
    if (target === undefined) target = 20;
    return named(target === 25 ? 'BULL' : 'T', target);
}

// 手（操作）を決める。席の番でなくても、その席の狙いを返す（選ぶだけで、状態は変えない）
export function chooseCpuCommand(game, seat, profile) {
    const random = cpuRandom(game, seat);
    const aim = chooseAim(game, seat, profile, random);
    const seed = Math.floor(random() * 2 ** 32);
    return { type: 'throw', x: aim.x, y: aim.y, spread: profile.spread, seed, label: aim.label };
}

// CPU に 1 投させる。進んだら true
export function runCpuStep(game, profile = PROFILES.normal, seat = cpuSeat(game)) {
    if (seat === null || game.isOver()) return false;
    return game.applyCommand(seat, chooseCpuCommand(game, seat, profile));
}

// ヒント：自分の番なら、次に狙う場所（強さによらない）。状態は変えない
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
