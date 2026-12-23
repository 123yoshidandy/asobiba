/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札の中身は本人だけ（ほかの人は、枚数だけ）
 * - 引く山札の中身と順番は入れない（枚数だけ）。個人の山札は、一番上の札と枚数だけ
 * - 捨て札の山・組み上げの山は、全員に見える。引いた札は、引いた人だけ
 * - シードや乱数の状態は入れない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        you: mine ? seat : null,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        plays: mine && game.turn === seat ? game.legalPlays(seat) : [],
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => hideEvent(event, mine ? seat : null)) : []
    };
}

// 手札は本人の分だけを見せる。引いた札は、引いた本人にだけ
function hideEvent(event, seat) {
    const { hands, ...rest } = event;
    const shown = { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
    if (event.type === 'draw') {
        shown.count = event.cards.length;
        if (seat !== event.seat) shown.cards = [];
    }
    return shown;
}
