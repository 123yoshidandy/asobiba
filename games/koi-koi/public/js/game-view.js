/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札は本人だけ（相手は枚数）。山は枚数だけ
 * - 場・取った札・点は全員に見せる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは5件まで）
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

// イベントに付けた手札は、本人の分だけを見せる
function hideEvent(event, seat) {
    const { hands, ...rest } = event;
    return { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
}

// 新しく始めた対局で、人が操作する前に終わった回（手四など）があるときの、見せるできごと（seenSeq：見終わった回の番号）
export function openingEvents(events, seenSeq = 0) {
    if (events.some(e => e.type === 'play') || !events.some(e => e.type === 'roundEnd' && e.seq > seenSeq)) return [];
    return events.filter(e => e.seq > seenSeq);
}
