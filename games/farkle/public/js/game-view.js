/**
 * プレイヤーから見るビュー（JSON にできる形）
 * ファークルには伏せる情報がないので、だれから見ても同じ中身になる（you だけが違う）
 * 手番の人が振ったあとは、得点になる目の位置（scorable）を入れる。画面は、得点にならない目を薄く出す
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { scorableIndices } from './game.js';

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const over = game.isOver();
    return {
        you: seat,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, score: p.score })),
        turn: over ? null : game.turn,
        round: game.round,
        target: game.options.target,
        finalSeat: game.finalSeat,
        dice: [...game.dice],
        scorable: game.phase === 'choose' ? scorableIndices(game.dice) : game.dice.map(() => false),
        held: [...game.held],        // このターンに取ったサイコロの目
        turnPoints: game.turnPoints, // このターンの、まだ得点に入れていない点
        phase: game.phase,           // roll・choose・farkle・end
        winners: [...game.winners],
        results: over ? game.results() : null,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => structuredClone(event)) : []
    };
}
