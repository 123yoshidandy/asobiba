/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札は本人だけ（ほかの人は枚数）。場のふせ札と捨てた札は、ナポレオン本人だけ
 * - 副官は、指名の札が出る（か、先取り副官が決まる）まで、持っている本人だけが知っている
 * - 出されたトリック・取った絵札の数・点は全員に見せる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは5件まで）
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null;
    const isNapoleon = mine && seat === game.napoleon;
    return {
        you: seat,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        legal: mine ? game.legalFor(seat) : [],
        played: [...game.played],
        history: game.history.map(h => ({ ...h, plays: h.plays.map(p => ({ ...p })) })),
        // ナポレオンだけが知っているもの：もらった場の札と、捨てた札
        kitty: isNapoleon && game.contract ? [...game.kitty] : [],
        discards: isNapoleon ? [...game.discards] : [],
        // 副官の本人（指名の札を持つ人）は、自分が副官だと知っている。ナポレオンは、自分ひとりだと知っている
        youAdjutant: mine && game.adjutantMode === 'card' && seat === game.adjutant,
        youAlone: isNapoleon && game.adjutantMode === 'card' && game.adjutant === null,
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, seat)) : []
    };
}

// 配った手札と、場の札・捨てた札は、見てよい人の分だけを見せる
function hideEvent(event, seat) {
    if (event.type === 'deal') {
        const { hands, ...rest } = event;
        return { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
    }
    if (event.type === 'napoleon') {
        const { kitty, ...rest } = event;
        return { ...structuredClone(rest), kitty: seat !== null && seat === event.seat ? [...kitty] : [] };
    }
    if (event.type === 'discard') {
        const { cards, ...rest } = event;
        return { ...structuredClone(rest), cards: seat !== null && seat === event.seat ? [...cards] : [] };
    }
    return structuredClone(event);
}
