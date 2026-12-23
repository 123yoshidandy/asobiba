/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 隠れた情報は、賞品の並びと、ほかの人が伏せて出した札。ビューには、めくった賞品・まだ出ていない賞品の値・出したかどうかだけを入れる
 * - 自分が伏せて出した札（yourBid）は、本人のビューにだけ入る。観戦者には入らない
 * - シードと操作の記録は入れない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る
export function createGameView(game, seat, { since = 0 } = {}) {
    const mine = seat !== null && seat !== undefined && game.players[seat];
    return {
        you: mine ? seat : null,
        yourBid: mine ? game.players[seat].bid : null,
        ...game.publicState(),
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length
    };
}
