/**
 * プレイヤーから見たビュー（JSON にできる形）
 * オンライン対戦では、このビューをそのまま各端末に送る
 * 目隠し（game.blind）の間は、相手の石（ぶつかって分かったものを除く）と、相手が置いたマスを入れない。観戦者には石を見せない
 * reveal：終局のあとの見返しで、途中の局面も全部見せる
 */

import { legalMoves, countStones } from './rules.js';

export function createGameView(game, seat, { since = 0, reveal = false } = {}) {
    const over = game.isOver();
    const hasSeat = seat !== null && seat !== undefined;
    const myTurn = !over && hasSeat && game.current === seat;
    const hidden = game.blind && !over && !reveal;
    const visible = (color, sq) => hasSeat && (color === game.seatColor(seat) || game.known[seat].includes(sq));
    const board = game.board.map((color, sq) => (hidden && color && !visible(color, sq) ? 0 : color));
    const secret = (e) => hidden && e.seat !== seat && (e.type === 'place' || e.type === 'bump');
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board,
        blind: !!game.blind,
        rex: !!game.rex,
        current: game.current,
        redSeat: game.redSeat ?? 0,
        swapEnabled: !!game.options.swap,
        swapped: !!game.swapped,
        // 今、手番の人がスワップできるか（2人で1台を使うときも、手番の人の分として入れる）
        canSwap: game.canSwap(game.current),
        phase: game.phase,
        ply: game.ply,
        counts: countStones(board),
        // 置けるマス。2人で1台を使うときも、手番の人の分として入れる
        moves: over ? [] : legalMoves(board),
        myTurn,
        lastMove: game.lastMove && !(hidden && game.lastMove.seat !== seat) ? { ...game.lastMove } : null,
        winner: game.winner,
        winLine: game.winLine ? [...game.winLine] : null,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => (secret(e) ? { type: e.type, seat: e.seat, seq: e.seq } : structuredClone(e)))
    };
}
