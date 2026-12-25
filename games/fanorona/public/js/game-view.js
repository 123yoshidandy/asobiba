/**
 * プレイヤーから見たビュー（JSON にできる形）
 * ファノロナに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { countPieces } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    const n = countPieces(game.board);
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board: [...game.board],
        current: game.current,
        whiteSeat: game.whiteSeat ?? 0,
        ...(game.options.vela && { vela: true, velaActive: game.velaNow() }),
        phase: game.phase,
        ply: game.ply,
        steps: game.commands.length,
        quiet: game.quiet,
        pieces: [n[1], n[2]],   // [白の数, 黒の数]
        // いま指せる動き（連続して取る途中なら、続けられる動きだけ）。2人で1台を使うときも、手番の人の分として入れる
        moves: over ? [] : game.moves().map(m => ({ from: m.from, to: m.to, d: m.d, kind: m.kind, capture: m.caps.length, caps: [...m.caps] })),
        chain: game.chain ? { sq: game.chain.sq, visited: [...game.chain.visited], lastDir: game.chain.lastDir } : null,
        canStop: game.canStop(),
        myTurn,
        lastMove: game.lastMove ? { ...game.lastMove, path: [...game.lastMove.path], captured: [...game.lastMove.captured] } : null,
        winner: game.winner,
        winReason: game.winReason,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
