/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札は本人だけ（ほかの人は枚数）。地主札は、地主が決まったあとは全員に見せる
 * - 場の札・表になった札・叫び・点は全員に見せる。局が終わったときは、残りの手札も全員に見せる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null;
    return {
        you: seat,
        ...game.publicState(),
        played: [...game.played],
        hand: mine ? [...game.players[seat].hand] : [],
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => hideEvent(event, seat)) : []
    };
}

// 配った手札は、本人の分だけを見せる（局の終わりの手札は、全員に見せてよい）
function hideEvent(event, seat) {
    if (event.type === 'deal' || event.type === 'landlord') {
        const { hands, ...rest } = event;
        return { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
    }
    return structuredClone(event);
}
