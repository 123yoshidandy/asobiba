/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 伏せ札は本人だけ（ほかの人は枚数）。表の札は全員に見える。山札・シードは入れない
 * - ショーダウンで開いた札（showdown イベントの shown）だけは、全員に見える。降りた人と、みんなが降りて勝った人の伏せ札は、開かない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは8件まで）
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        you: mine ? seat : null,
        ...game.publicState(),
        down: mine ? [...game.players[seat].down] : [],
        legal: mine ? game.legalFor(seat) : { fold: false, check: false, call: null, bet: null, raise: null },
        ranking: game.ranking(),
        winners: [...game.winners],
        moves: game.commands.length,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, mine ? seat : null)) : []
    };
}

// その時点の伏せ札は、本人の分だけを見せる
function hideEvent(event, seat) {
    const { downs, ...rest } = event;
    return { ...structuredClone(rest), down: seat === null ? [] : [...downs[seat]] };
}
