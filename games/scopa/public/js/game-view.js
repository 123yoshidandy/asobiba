/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札と取った札は本人だけ（ほかの人は枚数）。山札は枚数だけ
 * - 場の札・取られて消えた札・取った枚数・コインの数・スコパ・点は全員に見せる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// 出来事は1件ごとに盤面の写しを持ち、全部だと100KBを超える。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは4件まで）
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null;
    return {
        you: seat,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        captured: mine ? [...game.players[seat].captured] : [], // 自分が取った札（自分の山は見てよい）
        legal: mine ? game.legalFor(seat) : [],
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, seat)) : []
    };
}

// 配った手札は、本人の分だけを見せる
function hideEvent(event, seat) {
    if (event.type === 'deal') {
        const { hands, ...rest } = event;
        return { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
    }
    return structuredClone(event);
}
