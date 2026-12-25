/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札は本人だけ（ほかの人は枚数）。場の札・出た札・貢ぎ札と返した札は全員に見せる
 * - 回が終わったときの残り札は、roundEnd の出来事で全員に見せる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// 出来事は、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは多くて8件）
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る
export function createGameView(game, seat, { since = 0 } = {}) {
    const mine = seat !== null;
    return {
        you: seat,
        ...game.publicState(),
        played: [...game.played],
        hand: mine ? [...game.players[seat].hand] : [],
        // 貢ぎ札を返すとき、返せる札
        returnable: mine && game.phase === 'return' && game.turn === seat ? game.returnable(seat) : [],
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: game.logTotal,
        events: structuredClone(since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events)
    };
}
