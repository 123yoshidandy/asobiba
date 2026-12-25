/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番・指せる手。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。駒の数の差で評価し、深さと節の数で打ち切る。時間は使わない）
 * - やさしい：ほとんど、指せる手からの無作為（読まない）。2割だけ、1手読みで指す。1手で勝てるなら勝つ
 * - ふつう：1手読み（取りの続きは読む）。評価に迷いを足す
 * - つよい：深さ14まで深めながら読む（節は 6万まで）。迷いなし
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, WIN } from './engine.js';
import { sideOfSeat, otherSide, boardAfter, positionKey, REPEAT_LIMIT } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 1, noise: 40, sensible: 0.2 },
    // slip：読みの良し悪しを使わず、負けが決まらない手から無作為に選ぶ割合
    normal: { depth: 1, noise: 60, slip: 0.25 },
    strong: { depth: 14, noise: 0, exact: false, nodeLimit: 60000 }
};
// 旧い強さの id を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

// 引き分けの提案の間は、答える側の番
export const isCpuTurn = (game) => !game.isOver() && game.players[game.actors()[0]]?.isCPU;

// 引き分けの提案を受けるか。view は、提案した側の番の局面。序盤は受けない。
// 提案した側の形勢が、互角（DRAW_MARGIN 以内の不利まで。駒1つが100）か良いとき＝CPU が互角か不利なときに受ける
export const DRAW_MIN_PLY = 30;
export const DRAW_MARGIN = 50;
export function wantsDraw(view) {
    if (view.ply < DRAW_MIN_PLY) return false;
    const { scored } = analyze(view.board, sideOf(view), { depth: 2 });
    return scored.length > 0 && Math.max(...scored.map(s => s.score)) >= -DRAW_MARGIN;
}

const sideOf = (view) => sideOfSeat(view.current, view.firstSeat ?? 0);
const sameOver = (a, b) => a.length === b.length && [...a].sort((x, y) => x - y).every((v, i) => v === [...b].sort((x, y) => x - y)[i]);

export function think(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    return analyze(view.board, sideOf(view), { depth: opt.depth, exact: opt.exact ?? true, nodeLimit: opt.nodeLimit ?? Infinity });
}

// 読みの結果（from・to・取った点）に当たる、ビューの手（経路つき）
const viewMoveOf = (view, scored) => view.moves.find(m => m.from === scored.from && m.to === scored.to && sameOver(m.over, scored.over));

// 指す手（ビューの手。なければ null）
export function chooseMove(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (!view.moves?.length) return null;
    const pickRandom = () => view.moves[Math.floor(random() * view.moves.length)];
    if (level === 'easy' && random() >= opt.sensible) {
        // 読まずに、指せる手から無作為に選ぶ。ただし1手で勝てる手があれば指す
        const { scored } = analyze(view.board, sideOf(view), { depth: 1 });
        const win = scored.find(s => s.score >= WIN / 2);
        return (win && viewMoveOf(view, win)) || pickRandom();
    }
    const { scored } = think(view, level);
    if (!scored.length) return pickRandom();
    // 見落とし。勝ちが読めたときは、読みに任せる
    if (opt.slip && !scored.some(s => s.score > WIN / 2) && random() < opt.slip) {
        const safe = scored.filter(s => s.score > -WIN / 2);
        if (safe.length) return viewMoveOf(view, safe[Math.floor(random() * safe.length)]) ?? pickRandom();
    }
    let best = null;
    let bestScore = -Infinity;
    scored.forEach((s) => {
        const decided = Math.abs(s.score) > WIN / 2;
        let value = s.score + (decided ? 0 : random() * (opt.noise ?? 0));
        // 同じ局面の繰り返し：3回目になる手は引き分け（0 点）。有利なら避け、不利なら選ぶ。1度現れた局面に戻る手も、少し避ける
        const seen = viewMoveOf(view, s) && view.seen?.[positionKey(boardAfter(view.board, viewMoveOf(view, s)).board, otherSide(sideOf(view)))];
        if (seen && !(decided && s.score > 0)) value = seen + 1 >= REPEAT_LIMIT ? 0 : value - 8;
        if (value > bestScore) {
            bestScore = value;
            best = s;
        }
    });
    return viewMoveOf(view, best) ?? pickRandom();
}

export function decide(view, level = 'normal') {
    const move = chooseMove(view, level);
    return move ? { type: 'move', path: [...move.path] } : null;
}

// 人の席のおすすめの手（ヒント）。CPU（つよい）と同じ読みを、その席のビューで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat) return null;
    return decide(createGameView(game, seat), 'strong');
}

// CPU の番なら1手指す。指せたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    // 引き分けの提案には、形勢を見て答える
    if (game.drawOffer !== null) {
        const seat = game.actors()[0];
        return game.applyCommand(seat, { type: wantsDraw(createGameView(game, seat)) ? 'acceptDraw' : 'declineDraw' });
    }
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = view.moves[0];
    return Boolean(fallback) && game.applyCommand(seat, { type: 'move', path: [...fallback.path] });
}
