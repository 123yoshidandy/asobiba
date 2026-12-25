/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番・指せる手。伏せ駒の中身は入っていない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。駒の価値と位置で評価し、深さか局面の数で打ち切る。時間は使わない）
 * - やさしい：ほとんど指せる手からの無作為（読まない）。1割弱（8%）だけ、1手読みで指す
 * - ふつう：2手読み（自分・相手）。評価に小さな迷いを足す。ただし見落としがある（ときどき点を使わず、詰まされない手から
 *   無作為に指す。勝ちが読めたときは読みに任せる）
 * - つよい：探索する局面の数を決めて、深さを増やしながら読む（通常 4〜5 手）。迷いなし
 * 同じ局面が3回目になる手（千日手）は、点を 0（引き分け）に置き換える。同じ局面の2回目は、少し避ける
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, WIN } from './engine.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';
import { CELLS } from './rules.js';

export { CPU_LEVELS };
export const LEVELS = {
    // slip：読みの良し悪しを使わず、詰まされない手から無作為に選ぶ割合
    easy: { depth: 1, noise: 40, sensible: 0.08 },
    normal: { depth: 2, noise: 10, slip: 0.33 },
    strong: { nodes: 400000, maxDepth: 8, noise: 0 }
};
const HIDDEN_NODES = 200000;   // 伏せ駒の読みの上限（1局面が少し重いので、ふつうより少なく）
// 旧い強さの id を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel();

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((p, i) => { if (p) seed = Math.imul(seed ^ (p * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

// 伏せ駒：残っている中身の数（全部の駒 − 表で盤にある駒 − 表で取られた駒）から、裏の駒1枚の期待値を出す
const FULL = [0, 0, 2, 2, 2, 2, 2, 5];                 // 種類ごとの枚数（将は伏せない）
const HIDDEN_VALUE = [0, 0, 26, 26, 40, 90, 45, 14];   // 表になったときの価値の目安
export function expectedValues(view) {
    const down = new Set(view.hidden);
    const rest = [[...FULL], [...FULL]];
    for (let sq = 0; sq < CELLS; sq++) {
        const p = view.board[sq];
        if (p && !down.has(sq)) rest[p >> 3][p & 7]--;
    }
    for (const p of view.captured ?? []) rest[p >> 3][p & 7]--;
    return rest.map(counts => {
        let sum = 0;
        let n = 0;
        for (let type = 2; type < 8; type++) {
            const left = Math.max(0, counts[type]);
            sum += left * HIDDEN_VALUE[type];
            n += left;
        }
        return n ? Math.round(sum / n) : 0;
    });
}

// 引き分けの提案の間は、答える側の番
export const isCpuTurn = (game) => !game.isOver() && game.players[game.actors()[0]]?.isCPU;

// 引き分けの提案を受けるか。view は、提案した側の番の局面。序盤は受けない。
// 提案した側の形勢が、互角（DRAW_MARGIN 以内の不利まで。兵が10）か良いとき＝CPU が互角か不利なときに受ける
export const DRAW_MIN_PLY = 40;
export const DRAW_MARGIN = 15;
export function wantsDraw(view) {
    if (view.ply < DRAW_MIN_PLY) return false;
    const jieqi = view.hidden ? { hidden: view.hidden, expected: expectedValues(view) } : {};
    const { scored } = analyze(view.board, view.current === view.redSeat ? 0 : 1, { ...jieqi, depth: 2 });
    return scored.length > 0 && Math.max(...scored.map(s => s.score)) >= -DRAW_MARGIN;
}

// 局面を読む（手番の側から見た点つきの手の一覧）
export function think(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const side = view.current === view.redSeat ? 0 : 1;
    const jieqi = view.hidden ? { hidden: view.hidden, expected: expectedValues(view) } : {};
    const nodes = view.hidden ? Math.min(opt.nodes ?? 0, HIDDEN_NODES) : opt.nodes;
    return analyze(view.board, side, { ...jieqi, ...(nodes ? { nodes, maxDepth: opt.maxDepth } : { depth: opt.depth }) });
}

// 指す手 { from, to }（なければ null）。seen(board, side)：その局面が、ここまでに何回出たか（千日手を避けるため。なくてもよい）
// slip: false で見落としをしない（読みを確かめるテスト用）
export function chooseMove(view, level = 'normal', seen = null, { slip = true } = {}) {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (!view.moves?.length) return null;
    if (level === 'easy' && random() >= opt.sensible) {
        // 読まずに、指せる手から無作為に選ぶ
        const m = view.moves[Math.floor(random() * view.moves.length)];
        return { from: m.from, to: m.to };
    }
    const { scored } = think(view, level);
    if (!scored.length) return { from: view.moves[0].from, to: view.moves[0].to };
    const side = view.current === view.redSeat ? 0 : 1;
    // 見落とし。勝ちが読めたときは、読みに任せる
    if (slip && opt.slip && !scored.some(s => s.score > WIN / 2) && random() < opt.slip) {
        const safe = scored.filter(s => s.score > -WIN / 2);
        if (safe.length) {
            const m = safe[Math.floor(random() * safe.length)];
            return { from: m.from, to: m.to };
        }
    }
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ from, to, score }) => {
        const decided = Math.abs(score) > WIN / 2;
        let value = score + (decided ? 0 : random() * (opt.noise ?? 0));
        if (seen && !decided) {
            const after = [...view.board];
            after[to] = after[from];
            after[from] = 0;
            const count = seen(after, 1 - side);
            if (count >= 2) value = 0;          // 3回目になる：引き分け
            else if (count === 1) value -= 8;   // 2回目：少し避ける
        }
        if (value > bestScore) {
            bestScore = value;
            best = { from, to };
        }
    });
    return best;
}

export function decide(view, level = 'normal', seen = null) {
    const move = chooseMove(view, level, seen);
    return move ? { type: 'move', from: move.from, to: move.to } : null;
}

// 人の席のおすすめの手（ヒント）。CPU（つよい）と同じ読みを、その席のビューで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat) return null;
    return decide(createGameView(game, seat), 'strong', (board, side) => game.countOf(board, side));
}

// CPU の番なら1手打つ。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    // 引き分けの提案には、形勢を見て答える
    if (game.drawOffer !== null) {
        const seat = game.actors()[0];
        return game.applyCommand(seat, { type: wantsDraw(createGameView(game, seat)) ? 'acceptDraw' : 'declineDraw' });
    }
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal', (board, side) => game.countOf(board, side));
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = view.moves[0];
    return fallback !== undefined && game.applyCommand(seat, { type: 'move', from: fallback.from, to: fallback.to });
}
