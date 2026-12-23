/**
 * プレイヤーから見たビュー（JSON にできる形）
 * バグ・チャルに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { GOATS_TOTAL, CAPTURE_WIN } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board: [...game.board],
        current: game.current,
        goatSeat: game.goatSeat ?? 0,
        phase: game.phase,
        ply: game.ply,
        inHand: game.inHand,
        onBoard: game.goatsOnBoard(),
        captured: game.captured,
        goatsTotal: GOATS_TOTAL,
        captureWin: CAPTURE_WIN,
        // 動かせる手（置く手・歩き・飛び越え）。2人で1台を使うときも、手番の人の分として入れる
        moves: over ? [] : game.moves().map(m => ({ kind: m.kind, from: m.from, to: m.to, capture: m.over >= 0 ? 1 : 0, over: m.over })),
        // これまでに出た局面の回数（CPU が、繰り返しの引き分けを避ける・選ぶために使う）
        repeats: game.repeatCounts(),
        myTurn,
        lastMove: game.lastMove ? { ...game.lastMove, captured: [...game.lastMove.captured] } : null,
        winner: game.winner,
        winReason: game.winReason,
        winSq: game.winSq,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
