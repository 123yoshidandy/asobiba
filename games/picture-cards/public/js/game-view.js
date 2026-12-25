/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札は本人だけ（ほかの人は枚数）。山札は枚数だけ
 * - 山札から引いた札は、引いた本人だけに見せる（出した札は場に出るので全員に見える）
 * - 場・取り札・点は全員に見せる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは3件まで）
// 結果の窓が読む sweep は終局の直前の出来事なので、この範囲に必ず入る
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null;
    return {
        you: seat,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        legal: mine ? game.legalFor(seat) : [],
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, seat)) : []
    };
}

// 全員の手札のスナップショットは本人の分だけにし、引いた札は本人にだけ見せる
function hideEvent(event, seat) {
    const { hands, ...rest } = event;
    const out = { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
    if (event.type === 'draw' && event.seat !== seat) out.card = null;
    return out;
}
