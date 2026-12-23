/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番・手元のヤギ・動かせる手。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。取った数・トラの動ける先・取れる手で評価し、深さと節の数で打ち切る。時間は使わない）
 * - やさしい：ほとんど動かせる手からの無作為（読まない）。15% だけ1手読みで指す
 * - ふつう：2手読み。評価に迷いを足す
 * - つよい：深さ7まで深めながら読む（節の数に上限）。迷いなし
 * 繰り返し（同じ局面が3回で引き分け）：読んだ点のうえで、3回目になる手は 0 点（引き分け）として扱い、2回目になる手は少し減点する
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, WIN } from './engine.js';
import { sideOfSeat, otherSide, applyMove, positionKey, hashKey, tigerMoves, REPEAT_LIMIT, GOAT_SIDE, TIGER_SIDE } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 1, noise: 80, sensible: 0.15 },
    // slip：読みの点を使わず、負けが決まらない手から無作為に指す割合（陣営ごと。1 ヤギ・2 トラ）
    normal: { depth: 2, noise: 45, slip: { 1: 0.4, 2: 0.5 } },
    strong: { depth: 7, noise: 0, exact: false, nodeLimit: 60000 }
};
// 旧い強さの id を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

const sideOf = (view) => sideOfSeat(view.current, view.goatSeat ?? 0);

// 手を打ったあとの局面が、これまでに何回出たか
function repeatsAfter(view, side, move) {
    const board = [...view.board];
    applyMove(board, move, side);
    const inHand = view.inHand - (move.kind === 'place' ? 1 : 0);
    return view.repeats?.[hashKey(positionKey(board, otherSide(side), inHand))] ?? 0;
}

// 読んだ手の点を、繰り返しで直す
function adjust(view, side, scored) {
    return scored.map(item => {
        const times = repeatsAfter(view, side, item.move);
        if (!times) return item;
        if (times + 1 >= REPEAT_LIMIT) return { ...item, score: 0 };
        return { ...item, score: item.score - 25 * times };
    });
}

export function think(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const side = sideOf(view);
    const result = analyze({ board: view.board, inHand: view.inHand, captured: view.captured }, side, { depth: opt.depth, exact: opt.exact ?? true, nodeLimit: opt.nodeLimit ?? Infinity });
    result.scored = adjust(view, side, result.scored);
    return result;
}

const toCommand = (m) => (m.kind === 'place' ? { type: 'place', to: m.to } : { type: 'move', from: m.from, to: m.to });

// その手のあと、トラがヤギを取れるか
function givesCapture(view, move) {
    const board = [...view.board];
    applyMove(board, move, GOAT_SIDE);
    return tigerMoves(board).some(m => m.over >= 0);
}

// 見落とし：すぐ勝てる手がなければ、ときどき読みの点を使わず、負けが決まらない手から無作為に選ぶ（外れなら null）
// 取れるトラは取り、ヤギはすぐ取られる所を避ける（避けられないときは、どれでも）
function slipMove(view, side, scored, rate, random) {
    if (!rate || scored.some(s => s.score > WIN / 2)) return null;
    if (side === TIGER_SIDE && scored.some(s => s.move.over >= 0)) return null;
    if (random() >= rate) return null;
    let safe = scored.filter(s => s.score > -WIN / 2);
    if (side === GOAT_SIDE) {
        const kept = safe.filter(s => !givesCapture(view, s.move));
        if (kept.length) safe = kept;
    }
    return safe.length ? safe[Math.floor(random() * safe.length)] : null;
}

// 動かす手（なければ null）
export function chooseMove(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (!view.moves?.length) return null;
    if (level === 'easy' && random() >= opt.sensible) {
        // 読まずに、動かせる手から無作為に選ぶ
        const m = view.moves[Math.floor(random() * view.moves.length)];
        return toCommand(m);
    }
    const { scored } = think(view, level);
    if (!scored.length) return toCommand(view.moves[0]);
    const slipped = slipMove(view, sideOf(view), scored, opt.slip?.[sideOf(view)], random);
    if (slipped) return toCommand(slipped.move);
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ move, score }) => {
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * (opt.noise ?? 0));
        if (value > bestScore) {
            bestScore = value;
            best = toCommand(move);
        }
    });
    return best;
}

export const decide = (view, level = 'normal') => chooseMove(view, level);

// 人の席のおすすめの手（ヒント）。CPU（つよい）と同じ読みを、その席のビューで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat) return null;
    return decide(createGameView(game, seat), 'strong');
}

// CPU の番なら1手打つ。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = view.moves[0];
    return fallback !== undefined && game.applyCommand(seat, toCommand(fallback));
}
