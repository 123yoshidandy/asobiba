/**
 * プレイヤーから見たビュー（JSON にできる形）
 * 超三目並べに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { countMarks, countBoards } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        cells: [...game.cells],
        owners: [...game.owners],
        current: game.current,
        xSeat: game.xSeat ?? 0,
        // 次に打つ小盤（-1：決まった小盤に送られたので、決まっていない小盤のどこでもよい）
        forced: game.forced,
        phase: game.phase,
        ply: game.ply,
        // ふつうでない決まりのときだけ
        ...(game.rule !== 'normal' ? { rule: game.rule } : {}),
        counts: { ...countMarks(game.cells), boards: countBoards(game.owners) },
        // 打てるマス。2人で1台を使うときも、手番の人の分として入れる
        moves: game.moves(),
        myTurn,
        lastMove: game.lastMove ? { ...game.lastMove } : null,
        winner: game.winner,
        draw: !!game.draw,
        winLine: game.winLine ? [...game.winLine] : null,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
