/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・合法手。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。深さや局面の数で打ち切り、時間は使わない）
 * - やさしい：ほとんど合法手からの無作為（読まない）。ただし、相手を動けなくして勝てる手があるときは必ず指す。1割強だけ、1手読みに大きな迷いを足して指す
 * - ふつう：2手読み（自分の手と相手の返し）に、小さな迷い。動ける手の数の差だけを見る浅い読み
 * - つよい：盤の形をすべて数え上げて完全に読む。勝てる局面は最短で勝ち、負けない局面は負けない。引き分けの局面では、相手がまちがえやすい手を選ぶ
 * 旧い保存の強さ（expert・hard）は normalizeLevel で つよい に読み替える
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, applied, decode, WIN } from './engine.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 1, noise: 400 },
    normal: { depth: 2, noise: 40 },
    strong: { exact: true, noise: 0.5 }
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
    return { board: view.board, color: view.current === white ? 1 : 2 };
}

export function think(view, level = 'normal') {
    const opt = LEVELS[normalizeLevel(level)];
    const result = analyze(positionOf(view), opt);
    if (opt.exact) avoidRepeats(view, result);
    return result;
}

// つよい：引き分けの手の中では、すでに出た局面へ戻る手を後回しにする（3回目で引き分けが決まるので、勝ちを狙う手を増やす）
function avoidRepeats(view, result) {
    const { board, color } = positionOf(view);
    result.scored.forEach(item => {
        if (Math.abs(item.score) > WIN / 2) return;
        const next = applied(board, color, item.code);
        const seen = view.seen?.[`${next.join('')}|${1 - view.current}`] ?? 0;
        item.score -= seen * 600;
    });
}

// 読みの手の符号を、操作に直す
const commandOf = (c) => {
    const { from, to } = decode(c);
    return { type: 'move', from, to };
};

// 合法手からの無作為（相手を動けなくして勝てる手があれば、それを指す）
function randomCommand(view, random) {
    const winning = winningCommand(view);
    if (winning) return winning;
    const { moves } = view.legal;
    const m = moves[Math.floor(random() * moves.length)];
    return m ? { type: 'move', from: m.from, to: m.to } : null;
}

// 1手で勝てる手（読みの1手目で見つかる）
function winningCommand(view) {
    const { scored } = analyze(positionOf(view), { depth: 1 });
    const win = scored.find(x => x.score > WIN / 2);
    return win ? commandOf(win.code) : null;
}

export function decide(view, level = 'normal') {
    level = normalizeLevel(level);
    if (!view.step) return null;
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (level === 'easy' && random() >= EASY_SENSIBLE) return randomCommand(view, random);
    const { scored } = think(view, level);
    if (!scored.length) return null;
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
    return commandOf(best);
}

// 人の席のおすすめの手（ヒント）。CPU（つよい）と同じ読みを、その席のビューで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat) return null;
    return decide(createGameView(game, seat), 'strong');
}

// 読みが答えを返さなかったときの、合法手の先頭
function fallbackCommand(view) {
    const { moves } = view.legal;
    return moves.length ? { type: 'move', from: moves[0].from, to: moves[0].to } : null;
}

// CPU の番なら1手打つ。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = fallbackCommand(view);
    return fallback !== null && game.applyCommand(seat, fallback);
}
