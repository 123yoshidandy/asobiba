/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 札は、ラウンドが終わって開くまで、自分の札だけを入れない（ほかの人の札は見える）。観戦者には、開くまで、どの札も見せない
 * - 山札の並びとシードは入れない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは3件まで）
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && seat !== undefined;
    const viewer = mine ? seat : null;
    const state = game.publicState();
    return {
        you: viewer,
        ...state,
        cards: maskCards(game.cardsNow(), state.revealed, viewer),
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, viewer)) : []
    };
}

// 札が開く前は、自分の札を隠す（観戦者は全部隠す）。開いたあとは、全員に全部見せる
export function maskCards(cards, revealed, seat) {
    if (revealed) return [...cards];
    return cards.map((card, i) => (seat === null || i === seat ? null : card));
}

function hideEvent(event, seat) {
    const { cards, ...rest } = event;
    return { ...structuredClone(rest), cards: maskCards(cards, event.state.revealed, seat) };
}
