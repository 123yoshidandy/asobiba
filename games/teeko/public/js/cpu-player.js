/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手持ち・合法手。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。深さと局面の数で打ち切り、時間は使わない）
 * - やさしい：ほとんど合法手からの無作為（読まない）。自分が勝てる手には4割だけ気づく。ごく一部（4%）は、2手読みに大きな迷いを足して指す
 * - ふつう：2手読み（自分の手と相手の返し）に、小さな迷い
 * - つよい：必ず5手、局面の上限まで深く（8手まで）
 * 旧い保存の強さ（expert・hard）は normalizeLevel で つよい に読み替える
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, decode, WIN, PLACE } from './engine.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    // sensible：無作為ではなく読んで指す割合。win：無作為のときに、1手の勝ちに気づく割合
    easy: { depth: 2, noise: 90, sensible: 0.04, win: 0.4 },
    // slip：読みの点を使わず、相手にすぐ勝たれない手から無作為に指す割合
    normal: { depth: 2, noise: 12, slip: 0.62 },
    strong: { depth: 5, maxDepth: 8, nodeLimit: 100000, noise: 0.5 }
};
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
        color: view.current === white ? 1 : 2
    };
}

export function think(view, level = 'normal') {
    return analyze(positionOf(view), LEVELS[normalizeLevel(level)]);
}

// 読みの手の符号を、操作に直す
const commandOf = (code) => {
    const { from, to } = decode(code);
    return from === PLACE ? { type: 'place', pt: to } : { type: 'move', from, to };
};

// 合法手からの無作為（自分が勝てる手があれば、ときどき気づいて指す）
function randomCommand(view, random) {
    const pick = (list) => list[Math.floor(random() * list.length)];
    const { place, moves } = view.legal;
    const winning = winningCommand(view);
    if (winning && random() < LEVELS.easy.win) return winning;
    if (view.step === 'place') {
        const m = pick(place);
        return m ? { type: 'place', pt: m.pt } : null;
    }
    const m = pick(moves);
    return m ? { type: 'move', from: m.from, to: m.to } : null;
}

// 1手で勝てる手（読みの1手目で見つかる）
function winningCommand(view) {
    const { scored } = analyze(positionOf(view), { depth: 1 });
    const win = scored.find(x => x.score > WIN / 2);
    return win ? commandOf(win.code) : null;
}

// 見落とし：すぐ勝てる手がなければ、ときどき読みの点を使わず、すぐには負けない手から無作為に選ぶ（外れなら null）
function slipMove(scored, opt, random) {
    if (!opt.slip || scored.some(s => s.score > WIN / 2) || random() >= opt.slip) return null;
    const safe = scored.filter(s => s.score > -WIN / 2);
    return safe.length ? safe[Math.floor(random() * safe.length)] : null;
}

export function decide(view, level = 'normal') {
    level = normalizeLevel(level);
    if (!view.step) return null;
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (level === 'easy' && random() >= opt.sensible) return randomCommand(view, random);
    const { scored } = think(view, level);
    if (!scored.length) return null;
    const slipped = slipMove(scored, opt, random);
    if (slipped) return commandOf(slipped.code);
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
    const { place, moves } = view.legal;
    if (view.step === 'place') return place.length ? { type: 'place', pt: place[0].pt } : null;
    return moves.length ? { type: 'move', from: moves[0].from, to: moves[0].to } : null;
}

// CPU の番なら1手（置く・動かすの1操作）打つ。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = fallbackCommand(view);
    return fallback !== null && game.applyCommand(seat, fallback);
}
