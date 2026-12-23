/**
 * 見る人ごとの見え方（相手の駒の種類を隠したもの）
 * - 自分の駒は、種類まで見える。相手の駒は、終局まで種類（type）が null。取り除かれた相手の駒も同じ
 * - 駒の ID は配置したマスの番号なので、種類は漏れない。動いたか（moved）と、1回で動いた最長の距離（reach）は、相手の目にも見える
 * - 審判の結果（clashes）は、攻め手から見た勝ち・負け・相打ちだけ。種類は入れない
 * - 配置は、自分の出した並びだけ（layout）。シードと、相手の配置は入れない
 * seat が null なら観戦者（終局まで、どちらの種類も見えない）
 */

import { legalMoves } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const me = seat ?? null;
    const myTurn = game.phase === 'play' && me !== null && game.current === me;
    const visible = (p) => over || p.seat === me;
    return {
        you: me,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        phase: game.phase,
        first: game.first,
        current: game.phase === 'play' ? game.current : null,
        ply: game.ply,
        // 配置：出したか、と自分が出した並び
        ready: game.layouts.map(Boolean),
        layout: me !== null && game.layouts[me] ? [...game.layouts[me]] : null,
        pieces: game.pieces.map(p => ({
            id: p.id, seat: p.seat, type: visible(p) ? p.type : null, sq: p.alive ? p.sq : -1, alive: p.alive, moved: p.moved, reach: p.reach
        })),
        board: [...game.board],
        lastMove: game.lastMove ? { ...game.lastMove } : null,
        recent: game.recent.map(m => ({ ...m })),
        clashes: game.clashes.map(c => ({ ...c })),
        moves: myTurn ? legalMoves(game.cells(), me).map(({ from, to }) => ({ from, to })) : [],
        winner: game.winner,
        result: game.result,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}

// 元のマスから滑らせる手か。ぶつかって攻め手が残らなかったときは、行き先にいるのは守り手なので滑らせない
export const slidesIn = (move) => move.type !== 'clash' || move.outcome === 'win';
