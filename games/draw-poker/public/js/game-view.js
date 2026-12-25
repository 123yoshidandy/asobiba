/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札は本人だけ（ほかの人は枚数）。山札・捨てた札・シードは入れない
 * - ショーダウンで開いた札（showdown イベントの shown・lastHand）だけは、全員に見える。降りた人と、みんなが降りて勝った人の札は、開かない
 * - 何枚替えたかは全員に見える。替えた札そのもの（drawn）は、本人だけ
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// 出来事は1件ごとに盤面の写しを持ち、全部だと100KBを超える。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは4件まで）
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        you: mine ? seat : null,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        legal: mine ? game.legalFor(seat) : { fold: false, check: false, call: null, bet: null, raise: null, draw: null },
        ranking: game.ranking(),
        winners: [...game.winners],
        moves: game.commands.length,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, mine ? seat : null)) : []
    };
}

// その時点の手札は、本人の分だけを見せる。引いた札も本人だけ
function hideEvent(event, seat) {
    const { hands, ...rest } = event;
    const copy = structuredClone(rest);
    if (copy.type === 'draw' && copy.seat !== seat) delete copy.drawn;
    return { ...copy, hand: seat === null ? [] : [...hands[seat]] };
}
