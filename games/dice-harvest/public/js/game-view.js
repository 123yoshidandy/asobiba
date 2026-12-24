/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * サイコロとタイルは全員に見える。シードと乱数の状態は入れない（先の目が分かってしまうため）
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { pointsOf } from './game.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        turns: game.turns,
        kept: [...game.kept],
        rolled: [...game.rolled],
        total: game.total(),
        hasStar: game.hasStar(),
        diceLeft: game.diceLeft(),
        pickable: game.pickable(),
        takable: game.takable(),
        stealable: game.stealable(),
        center: [...game.center],
        removed: [...game.removed],
        last: game.last ? structuredClone(game.last) : null,
        winners: [...game.winners],
        turnMs: game.options.turnMs,
        deadline: game.deadline,
        players: game.players.map(p => ({
            id: p.id, name: p.name, isCPU: p.isCPU, top: p.stack.at(-1) ?? null, count: p.stack.length,
            points: pointsOf(p.stack), best: Math.max(0, ...p.stack)
        })),
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
