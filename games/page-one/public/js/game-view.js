/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札は本人だけ（ほかの人は枚数）
 * - 山札から引いた札は、引いた本人だけに見せる（ほかの人には枚数だけ。出した札は場に出るので全員に見える）
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは6件まで）
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null;
    return {
        you: seat,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        legal: mine ? game.legalFor(seat) : [],
        mustDraw: mine ? game.mustDraw(seat) : false,
        winners: [...game.winners],
        // 途中のラウンドの残り札は配り直しで混ざるので、終わってから渡す
        history: game.phase === 'end' ? structuredClone(game.history) : [],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, seat)) : []
    };
}

// 全員の手札のスナップショットは本人の分だけにし、引いた札は本人にだけ見せる
function hideEvent(event, seat) {
    const { hands, ...rest } = event;
    const out = { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
    if ((event.type === 'draw' || event.type === 'penalty') && event.seat !== seat) {
        out.cards = [];
        if (event.type === 'draw') out.found = null;
    }
    return out;
}
