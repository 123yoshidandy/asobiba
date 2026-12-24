/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札は本人だけ（相手は枚数）。山札の中身は見せない。捨てた札は本人だけ
 * - 出された札・宣言の結果と見せた札・点・取ったトリックの数は全員に見せる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null;
    return {
        you: seat,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        discards: mine ? [...game.players[seat].discards] : [],
        legal: mine ? game.legalFor(seat) : [],
        exchange: mine ? game.exchangeRange(seat) : null,
        winners: [...game.winners],
        lastDeal: game.lastDeal ? structuredClone(game.lastDeal) : null,
        dealResults: structuredClone(game.dealResults),
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => hideEvent(event, seat)) : []
    };
}

// イベントに付いている全員の手札は、本人の分だけにする
function hideEvent(event, seat) {
    const { hands, ...rest } = event;
    return { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
}

// CPU の読み用の軽いビュー（ログ・イベントなし）
export function cpuView(game, seat) {
    return {
        you: seat,
        ...game.publicState(),
        hand: [...game.players[seat].hand],
        discards: [...game.players[seat].discards],
        legal: game.legalFor(seat),
        exchange: game.exchangeRange(seat)
    };
}
