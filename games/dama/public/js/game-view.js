/**
 * プレイヤーから見たビュー（JSON にできる形）
 * ダーマに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { QUIET_LIMIT, positionKey, sideOfSeat } from './rules.js';
import { drawView } from './draw-offer.js';

const DRAW_WARN_LEFT = 10; // 手数の上限まで残りこれだけになったら知らせる
export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const waiting = !over && game.drawOffer !== null;   // 引き分けの提案への答え待ち（指せない）
    const myTurn = !over && !waiting && seat !== null && seat !== undefined && game.current === seat;
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board: [...game.board],
        current: game.current,
        firstSeat: game.firstSeat ?? 0,
        ply: game.ply,
        quiet: game.quiet,
        // 最後に取りがあってからの局面（駒の並びと手番）と、現れた回数。CPU が、同じ局面の繰り返し（引き分け）を避けるのに使う
        seen: Object.fromEntries(game.seen),
        // 今の局面が出た回数（引き分けの予告に使う）
        repeat: game.seen.get(positionKey(game.board, sideOfSeat(game.current, game.firstSeat))) ?? 0,
        drawLeft: QUIET_LIMIT - game.quiet,
        captured: [...game.captured],
        pieces: game.pieces(),
        // 指せる手（取れるなら取りだけ）。2人で1台を使うときも、手番の人の分として入れる
        moves: over || waiting ? [] : game.moves().map(m => ({ ...m, path: [...m.path], over: [...m.over] })),
        myTurn,
        lastMove: game.lastMove ? structuredClone(game.lastMove) : null,
        winner: game.winner,
        winReason: game.winReason,
        draw: game.isDraw(),
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e)),
        // 棋譜用の手の一覧は、終局してから渡す
        ...(over ? { record: structuredClone(game.history) } : {}),
        ...drawView(game, seat)
    };
}

// 引き分けが近いことの知らせ（行の配列をつないだもの。なければ空。repeat などのないビューでは出さない）
export function drawNotice(view) {
    if (view.over) return '';
    const lines = [];
    if (view.repeat >= 2) lines.push('同じ局面が2回目（もう1回で引き分け）');
    if (view.drawLeft <= DRAW_WARN_LEFT) lines.push(`取りも前進もなければ、あと${view.drawLeft}手で引き分け`);
    return lines.join('\n');
}
