/**
 * プレイヤーから見たビュー（JSON にできる形）
 * ダイヤモンドゲームに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 * orient：盤をどの席の陣を下にして描くか（既定は seat。席がなければ 0）
 */

import { CORNERS } from './rules.js';

export function createGameView(game, seat, { since = 0, orient } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    return {
        you: seat ?? null,
        orient: orient ?? seat ?? 0,
        count: game.count,
        players: game.players.map(p => ({
            id: p.id,
            name: p.name,
            isCPU: p.isCPU,
            home: game.homeCorner(p.id),
            goal: game.goalCorner(p.id),
            inGoal: game.inGoal(p.id)
        })),
        board: [...game.board],
        current: game.current,
        phase: game.phase,
        ply: game.ply,
        myTurn,
        lastMove: game.lastMove ? { seat: game.lastMove.seat, path: [...game.lastMove.path] } : null,
        // 最近の手（CPU が同じ動きの繰り返しを避けるために使う）
        trail: game.trail.map(t => ({ ...t })),
        winner: game.winner,
        winCells: over && game.winner !== null ? [...CORNERS[game.goalCorner(game.winner)]] : null,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
