/**
 * プレイヤーから見たビュー（JSON にできる形）
 * チェッカーに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { legalMoves, colorOf, countPieces } from './rules.js';
import { QUIET_LIMIT } from './game.js';
import { drawView } from './draw-offer.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const waiting = !over && game.drawOffer !== null;   // 引き分けの提案への答え待ち（指せない）
    const myTurn = !over && !waiting && seat !== null && seat !== undefined && game.current === seat;
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board: [...game.board],
        current: game.current,
        redSeat: game.redSeat ?? 0,
        size: game.size ?? 8,
        opening: Boolean(game.opening),
        misere: Boolean(game.misere),
        flying: Boolean(game.flying),
        phase: game.phase,
        ply: game.ply,
        counts: countPieces(game.board),
        // 手番の人の指せる手（画面で動かせる駒と行き先を光らせる）。2人で1台を使うときは、どちらの席のビューでも手番の人の分を入れる
        moves: over || waiting ? [] : legalMoves(game.board, colorOf(game.current, game.redSeat ?? 0), Boolean(game.flying)).map(m => ({ path: [...m.path], caps: [...m.caps], promote: m.promote })),
        myTurn,
        lastMove: game.lastMove ? { ...game.lastMove, path: [...game.lastMove.path], caps: [...game.lastMove.caps] } : null,
        // 引き分けの予告に使う：取る手もふつうの駒の手もないまま、あと何手（両者の合計）で引き分けか。今の局面が出た回数
        quietLeft: QUIET_LIMIT - game.quiet,
        repeats: game.repeats(),
        winner: game.winner,
        endReason: game.endReason ?? null,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e)),
        // 棋譜用の手の一覧は、終局してから渡す
        ...(over ? { record: structuredClone(game.history), ...(game.opening ? { start: [...game.startBoard] } : {}) } : {}),
        ...drawView(game, seat)
    };
}
