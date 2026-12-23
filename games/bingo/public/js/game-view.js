/**
 * プレイヤーから見るビュー（JSON にできる形）
 * 自分のカードの中身は自分だけに見せる（終わったら全員のカードを見せる）。ほかの人のカードは、「あと何マスでそろうか」だけ
 * これから出る玉の並びとシードは入れない（入れると、先の数字が分かってしまう）
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { completePatterns, reachCells } from './card.js';

const cardView = (game, card) => ({
    cells: [...card.cells],
    marks: [...card.marks],
    lines: completePatterns(card.marks, game.options.mode),    // そろった形（patternsOf の何番目か）
    reach: reachCells(card.marks, game.options.mode)           // あと1マスでそろうマスの番号
});

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。nextAt：次に何かが起きる時刻（呼ぶ側が計算して渡す）
export function createGameView(game, seat, { since = 0, events = true, nextAt = null } = {}) {
    const over = game.isOver();
    const drawDue = game.drawDue();
    return {
        you: seat,
        mode: game.options.mode,
        cards: game.options.cards,
        auto: game.options.auto,
        phase: game.phase,                  // play・end
        called: [...game.called],           // 出た玉（順）
        remaining: game.deck.length - game.called.length,
        interval: game.interval,            // 玉が出る間隔
        lastDrawAt: game.called.length > 0 ? game.lastDrawT : null,
        nextDrawAt: Number.isFinite(drawDue) ? drawDue : null,
        closeAt: game.closeAt,              // 宣言の受け付けが終わる時刻（宣言がなければ null）
        nextAt: Number.isFinite(nextAt) ? nextAt : null,
        lastT: game.lastT,
        endT: game.endT,
        startedAt: game.startedAt ?? null,  // オンラインだけ：サーバーの時刻での始まり
        players: game.players.map(p => ({
            id: p.id, name: p.name, isCPU: p.isCPU, fouled: p.fouled,
            claimed: game.claims.some(c => c.seat === p.id),
            need: game.needOfSeat(p.id),
            cards: over ? p.cards.map(card => cardView(game, card)) : null
        })),
        mine: seat !== null && game.players[seat] ? game.players[seat].cards.map(card => cardView(game, card)) : null,
        winners: [...game.winners],
        endReason: game.endReason,
        results: over ? game.results() : null,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => structuredClone(event)) : []
    };
}
