/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手持ち・合法手。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 * 3つの並びができたあとの「取る駒の選択」も、1つの操作（remove）として、同じ判断で選ぶ
 *
 * 強さ（読みは engine.js。深さと局面の数で打ち切り、時間は使わない）
 * - やさしい：ほとんど合法手からの無作為（読まない）。取れる手も見落としやすい。ごくたまに、2手読みに大きな迷いを足して指す
 * - ふつう：3手読み（置く・動かす・取るを1手として数える）
 * - つよい：必ず4手、局面の上限まで深く（8手まで）
 * 旧い保存の強さ（expert・hard）は normalizeLevel で つよい に読み替える
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, decode, WIN } from './engine.js';
import { CELLS } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 2, noise: 90 },
    // slip：読みの良し悪しを使わず、負けが決まらない手から無作為に選ぶ割合
    normal: { depth: 3, noise: 6, slip: 0.65 },
    strong: { depth: 4, maxDepth: 8, nodeLimit: 40000, noise: 0.5 }
};
// やさしいが、無作為ではなく読んで指す割合
const EASY_SENSIBLE = 0.04;
// やさしいが、取れる手に気づく割合。必ず取ると、でたらめに指す相手に全勝してしまう
const EASY_NOTICE = 0.1;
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
        pending: view.step === 'remove'
    };
}

export function think(view, level = 'normal') {
    return analyze(positionOf(view), LEVELS[normalizeLevel(level)]);
}

// 読みの手の符号を、操作に直す
const commandOf = (code, pending) => {
    if (pending) return { type: 'remove', pt: code };
    const { from, to } = decode(code);
    return from === CELLS ? { type: 'place', pt: to } : { type: 'move', from, to };
};

// 合法手からの無作為（やさしい）。駒が取れる手に気づいたときだけ、その中から選ぶ
function randomCommand(view, random) {
    const pick = (list) => list[Math.floor(random() * list.length)];
    const { place, moves, remove } = view.legal;
    if (view.step === 'remove') return remove.length ? { type: 'remove', pt: pick(remove) } : null;
    if (view.step === 'place') {
        const m = pick(place);
        return m ? { type: 'place', pt: m.pt } : null;
    }
    const capturing = moves.filter(m => m.capture);
    const m = pick(capturing.length && random() < EASY_NOTICE ? capturing : moves);
    return m ? { type: 'move', from: m.from, to: m.to } : null;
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
    if (opt.slip && !view.legal.moves.some(m => m.capture) && !scored.some(s => s.score > WIN / 2) && random() < opt.slip) {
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
    if (view.step === 'place') return place.length ? { type: 'place', pt: place[0].pt } : null;
    return moves.length ? { type: 'move', from: moves[0].from, to: moves[0].to } : null;
}

// CPU の番なら1手（置く・動かす・取るの1操作）打つ。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = fallbackCommand(view);
    return fallback !== null && game.applyCommand(seat, fallback);
}
