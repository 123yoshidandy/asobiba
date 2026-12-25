/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札は本人だけ（ほかの人は枚数）。山札の中身と並びは、だれにも見せない（枚数だけ）
 * - ハンド&フットのフット（伏せた11枚）は、取るまで本人にも見せない（枚数だけ）。取った札は、本人だけが知る
 * - 山札から引いた札は、引いた本人だけが知る（赤の3は、出るので全員が知る。捨て札の山から取った札は、みんなが知っている）
 * - 捨て札の山・出した組・赤の3・点は全員に見せる。ラウンドが終わったときの手札も全員に見せる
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
        discard: [...game.pile],
        hand: mine ? [...game.players[seat].hand] : [],
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, seat)) : []
    };
}

// 配った手札と、山札から引いた札は、本人の分だけを見せる
function hideEvent(event, seat) {
    if (event.type === 'deal') {
        const { hands, ...rest } = event;
        return { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
    }
    if (event.type === 'draw' && event.seat !== seat) {
        return { ...structuredClone(event), card: null, ...(event.cards && { cards: event.cards.map(() => null) }) };
    }
    if (event.type === 'foot' && event.seat !== seat) {
        return { ...structuredClone(event), cards: event.cards.map(() => null) };
    }
    return structuredClone(event);
}
