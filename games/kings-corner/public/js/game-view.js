/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札は本人だけ（ほかの人は枚数）。場の列・山札の枚数・得点は全員に見せる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null;
    return {
        you: seat,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        moves: mine ? game.movesFor(seat) : [],
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => hideEvent(event, seat)) : []
    };
}

// イベントに付いている全員の手札は、本人の分だけにする。引いた札も、引いた本人にしか見せない
// 回の終わり（roundEnd）の hands は、点数を数えるために全員に見せてよい
function hideEvent(event, seat) {
    const { hands, ...rest } = event;
    const copy = structuredClone(rest);
    if (copy.type === 'draw' && copy.seat !== seat) delete copy.card;
    if (copy.type === 'roundEnd') copy.hands = hands.map(hand => [...hand]);
    return { ...copy, hand: seat === null ? [] : [...hands[seat]] };
}
