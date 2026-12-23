/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 列の一番上の札と枚数、山札の枚数、場の山の一番上は、全員が見える（列の下の札と山札の中身は入れない）
 * - シードや乱数の状態は入れない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        you: mine ? seat : null,
        ...game.publicState(),
        playable: mine && game.turn === seat ? game.playable(seat) : [],
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? structuredClone(game.events) : []
    };
}
