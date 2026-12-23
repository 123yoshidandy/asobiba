/**
 * プレイヤーから見るビュー（JSON にできる形）
 * ヘビとはしごには伏せる情報がないので、だれから見ても同じ中身になる（you だけが違う）
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 * 盤のマスの中身は boards.js にあるので、ビューには盤の名前（board）だけを入れる
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const over = game.isOver();
    return {
        you: seat,
        board: game.options.board,
        goalRule: game.options.goalRule,
        ticketRule: game.options.tickets,   // はじめに持つ券の数（0 なら券のルールなし）
        goal: game.goal,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, pos: p.pos, tickets: p.tickets, turns: p.turns })),
        turn: over ? null : game.turn,
        round: game.round,
        phase: game.phase,                 // roll・end
        rolled: game.rolled,               // 今の手番で出た目
        winners: [...game.winners],
        results: over ? game.results() : null,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => structuredClone(event)) : []
    };
}
