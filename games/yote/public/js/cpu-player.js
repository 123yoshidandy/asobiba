/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手持ち・合法手。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 * 跳んだあとの「ボーナスで取る駒の選択」も、1つの操作（remove）として、同じ判断で選ぶ
 *
 * 強さ（読みは engine.js。深さと局面の数で打ち切り、時間は使わない）
 * - やさしい：ほとんど合法手からの無作為（読まない）。ただし跳べる手があるときは必ず跳ぶ。1割強だけ、2手読みに大きな迷いを足して指す
 * - ふつう：2手読み（置く・歩く・跳ぶ（とボーナスで取る）を1手として数える）。点は、駒の数と跳べる手だけ見る
 * - つよい：必ず4手、局面の上限まで深く（14手まで）。動ける手の数・封じ込め・弱い駒も見て、同じ局面に戻って引き分けになる手を避ける
 * 旧い保存の強さ（expert・hard）は normalizeLevel で つよい に読み替える
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, decode, WIN } from './engine.js';
import { CELLS } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 2, noise: 90, rich: false },
    // slip：読みの良し悪しを使わず、負けが決まらない手から無作為に選ぶ割合
    normal: { depth: 2, noise: 8, rich: false, slip: 0.35 },
    strong: { depth: 4, maxDepth: 14, nodeLimit: 200000, noise: 0.5, avoidRepeat: true }
};
// やさしいが、無作為ではなく読んで指す割合
const EASY_SENSIBLE = 0.12;
// 旧い強さの id（保存した設定・遊びかけの対局・部屋の保存）を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

// ビューから、読みの部品に渡す局面を作る（白は先手の席、黒は後手の席）
export function positionOf(view) {
    const white = view.firstSeat ?? 0;
    return {
        board: view.board,
        hand: [view.hands[white], view.hands[1 - white]],
        color: view.current === white ? 1 : 2,
        pending: view.step === 'remove',
        seen: new Map(view.seen ?? [])
    };
}

export function think(view, level = 'normal') {
    return analyze(positionOf(view), LEVELS[normalizeLevel(level)]);
}

// 読みの手の符号を、操作に直す
// 跳ぶ手は、先に跳び（move）、ボーナスで取る駒は、次の操作（remove）で選ぶ。ここでは、跳ぶところまでを返す
const commandOf = (code, pending) => {
    if (pending) return { type: 'remove', pt: code };
    const { from, to } = decode(code);
    return from === CELLS ? { type: 'place', pt: to } : { type: 'move', from, to };
};

// 合法手からの無作為。跳べる手があれば、その中から選ぶ
function randomCommand(view, random) {
    const pick = (list) => list[Math.floor(random() * list.length)];
    const { place, moves, remove } = view.legal;
    if (view.step === 'remove') return remove.length ? { type: 'remove', pt: pick(remove) } : null;
    const jumps = moves.filter(m => m.over !== null);
    if (jumps.length) {
        const m = pick(jumps);
        return { type: 'move', from: m.from, to: m.to };
    }
    // 置く手と歩く手を、同じ重みで選ぶ
    const all = [...place.map(pt => ({ type: 'place', pt })), ...moves.map(m => ({ type: 'move', from: m.from, to: m.to }))];
    return all.length ? pick(all) : null;
}

export function decide(view, level = 'normal') {
    level = normalizeLevel(level);
    if (!view.step) return null;
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (level === 'easy' && random() >= EASY_SENSIBLE) return randomCommand(view, random);
    const { scored } = think(view, level);
    if (!scored.length) return null;
    // 見落とし。駒が取れる手があるときと、勝ちが読めたときは、読みに任せる
    if (opt.slip && !view.legal.moves.some(m => m.over !== null) && !scored.some(s => s.score > WIN / 2) && random() < opt.slip) {
        const safe = scored.filter(s => s.score > -WIN / 2);
        if (safe.length) return commandOf(safe[Math.floor(random() * safe.length)].code, view.step === 'remove');
    }
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ code, score }) => {
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * opt.noise);
        if (value > bestScore) {
            bestScore = value;
            best = code;
        }
    });
    return commandOf(best, view.step === 'remove');
}

// 人の席のおすすめの手（ヒント）。CPU（つよい）と同じ読みを、その席のビューで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat) return null;
    return decide(createGameView(game, seat), 'strong');
}

// 読みが答えを返さなかったときの、合法手の先頭
function fallbackCommand(view) {
    const { place, moves, remove } = view.legal;
    if (view.step === 'remove') return remove.length ? { type: 'remove', pt: remove[0] } : null;
    if (place.length) return { type: 'place', pt: place[0] };
    return moves.length ? { type: 'move', from: moves[0].from, to: moves[0].to } : null;
}

// CPU の番なら1手（置く・歩く・跳ぶ・ボーナスで取るの1操作）打つ。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = fallbackCommand(view);
    return fallback !== null && game.applyCommand(seat, fallback);
}
