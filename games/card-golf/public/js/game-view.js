/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 伏せた札の中身は入れない（自分の札も、めくるまでは分からない。null になる）
 * - 山札の中身と順番は入れない（枚数だけ）。捨て札（discards）は全員が見えている
 * - 山札から引いた札は、引いた本人だけ（ほかの人には、引いたことだけ）。捨て札から取った札は全員
 * - シードや乱数の状態は入れない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        you: mine ? seat : null,
        ...game.publicState(),
        held: mine && game.turn === seat && game.held !== null ? game.held : null,
        discards: [...game.discardPile],
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => hideEvent(event, mine ? seat : null)) : []
    };
}

// 山札から引いた札は、引いた本人にだけ見せる
function hideEvent(event, seat) {
    const shown = structuredClone(event);
    if (event.type === 'draw' && seat !== event.seat) shown.card = null;
    return shown;
}
