/**
 * プレイヤーから見たビュー（JSON にできる形）
 * オンライン対戦では、このビューをそのまま各端末に送る。隠す情報は伏せ駒の中身だけで、ビューには入れない（seed も入れない）
 */

import { drawView } from './draw-offer.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const waiting = !over && game.drawOffer !== null;   // 引き分けの提案への答え待ち（指せない）
    const myTurn = !over && !waiting && seat !== null && seat !== undefined && game.current === seat;
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board: [...game.board],
        // 伏せ駒の遊び方：裏の駒のマスと、表の状態で取られた駒（どちらも公開の情報）
        ...(game.hidden ? { hidden: game.hidden.flatMap((h, sq) => (h ? [sq] : [])), captured: [...game.captured] } : {}),
        current: game.current,
        redSeat: game.redSeat,
        phase: game.phase,
        ply: game.ply,
        sinceCapture: game.sinceCapture,
        // 指せる手。2人で1台を使うときも、手番の人の分として入れる
        moves: over || waiting ? [] : game.moves().map(m => ({ ...m })),
        // 手番の将が王手をかけられているときの、その将のマス（なければ -1）
        checkSq: game.checkSquare(),
        myTurn,
        warning: game.warning(),
        lastMove: game.lastMove ? { ...game.lastMove } : null,
        winner: game.winner,
        endReason: game.endReason,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e)),
        // 棋譜用の手の一覧は、終局してから渡す
        ...(over ? { record: structuredClone(game.history) } : {}),
        ...drawView(game, seat)
    };
}
