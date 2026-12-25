/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札の中身は本人だけ（ほかの人は、枚数と、飛び出した札の場所だけ）
 * - 引いた札は、引いた人と引かれた人だけ。そろって捨てた2枚は全員
 * - known・loose は、その席が見て知りえた札だけ（game.js の説明）
 * - ジジ抜きで伏せた札は、終わるまで入れない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは2件まで）
// 結果の窓が読む end は終局の直前の出来事なので、この範囲に必ず入る
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && seat !== undefined;
    const others = (table) => table[seat].map((list, owner) => (owner === seat ? [] : [...list]));
    return {
        you: mine ? seat : null,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        known: mine ? others(game.known) : [],
        loose: mine ? others(game.loose) : [],
        discards: game.discards.map(pair => [...pair]),
        winners: [...game.winners],
        hidden: game.isOver() ? game.hidden : null,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, mine ? seat : null)) : []
    };
}

// 手札は本人の分だけを見せる。引いた札は、関わった2人と、そろって捨てたときだけ
function hideEvent(event, seat) {
    const { hands, ...rest } = event;
    const shown = { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
    if (event.type === 'draw' && !event.pair && seat !== event.seat && seat !== event.from) shown.card = null;
    return shown;
}
