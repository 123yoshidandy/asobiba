/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札は本人だけ（ほかの人は枚数と、役で見せた札）。めくった札・出された札・宣言した役・取った札の点は全員に見せる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null;
    return {
        you: seat,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        legal: mine ? game.legalFor(seat) : [],
        options: mine ? game.meldOptions(seat) : [],
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => hideEvent(event, seat)) : []
    };
}

// イベントに付いている全員の手札・引いた札は、本人の分だけにする
function hideEvent(event, seat) {
    const { hands, drawn, ...rest } = event;
    const out = { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
    if (drawn) out.drawn = drawn.map((card, i) => (i === seat ? card : null));
    return out;
}
