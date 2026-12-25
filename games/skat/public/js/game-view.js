/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札は本人だけ（ほかの人は枚数）。スカートは、拾った宣言者だけが見える（ハンドでは、宣言者も見ない。ゲームが終わるまでだれにも見せない）
 * - 取ったトリックの点・数・ビッドの様子・出した札は全員に見せる。ゲームが終わったときのスカートは全員に見せる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは4件まで）
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null;
    const knowsSkat = mine && seat === game.declarer && !game.isHand && game.phase !== 'skat' && game.phase !== 'bid';
    return {
        you: seat,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        legal: mine ? game.legalFor(seat) : [],
        // 拾ったスカートと捨てた2枚は、宣言者だけが知っている
        skat: knowsSkat && game.phase === 'discard' ? [...game.skat] : [],
        discarded: knowsSkat && game.phase === 'play' ? [...game.discarded] : [],
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, seat)) : []
    };
}

// 配った手札と、拾ったスカートは、本人の分だけを見せる
function hideEvent(event, seat) {
    if (event.type === 'deal') {
        const { hands, ...rest } = event;
        return { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
    }
    if (event.type === 'take') {
        const { hand, skat, ...rest } = event;
        const mine = seat !== null && seat === event.seat;
        return { ...structuredClone(rest), hand: mine ? [...hand] : [], skat: mine ? [...skat] : [] };
    }
    if (event.type === 'declare') {
        const { hands, ...rest } = event;
        return { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
    }
    return structuredClone(event);
}
