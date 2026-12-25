/**
 * プレイヤーから見たビュー（JSON にできる形）
 * オンライン対戦では、このビューをそのまま各端末に送る。隠す情報はない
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
        current: game.current,
        choSeat: game.choSeat,
        formations: [...game.formations],
        phase: game.phase,
        ply: game.ply,
        sinceCapture: game.sinceCapture,
        // 指せる手。2人で1台を使うときも、手番の人の分として入れる
        moves: over || waiting ? [] : game.moves().map(m => ({ ...m })),
        canPass: !waiting && game.canPass(),
        bikjang: game.isBikjang(),
        points: game.points(),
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
        ...drawView(game, seat)
    };
}
