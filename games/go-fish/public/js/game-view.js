/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札の中身は本人だけ（ほかの人は、枚数と、出したブックだけ）
 * - 山札の中身は入れない（枚数だけ）。山札から引いた札は、引いた本人と、引き当てのときだけ見せる
 * - たずねた記録（asks）と、渡した札（given）は全員が見ている
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        you: mine ? seat : null,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        asks: game.asks.map(a => ({ ...a })),
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => hideEvent(event, mine ? seat : null)) : []
    };
}

// 手札は本人の分だけを見せる。山札から引いた札は、引いた本人と、引き当てのときだけ
function hideEvent(event, seat) {
    const { hands, ...rest } = event;
    const shown = { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
    if (event.type === 'ask' && event.drawn !== null && !event.lucky && seat !== event.seat) shown.drawn = null;
    if ((event.type === 'refill' || event.type === 'auto') && seat !== event.seat) shown.card = null;
    return shown;
}
