/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札は本人だけ（ほかの人は枚数）
 * - 交換の札は、渡す人ともらう人だけ（ほかの人には枚数）
 * - 場の札・表になった札・順位・点は全員に見せる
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
        played: [...game.played],
        hand: mine ? [...game.players[seat].hand] : [],
        give: mine ? giveOf(game, seat) : null,
        winners: [...game.winners],
        history: structuredClone(game.history ?? []),
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, seat)) : []
    };
}

// 自分が関わる交換。role：rich（もらって、選んで渡す）・poor（強い札を渡して、もらう）
// received・sent は、まだなら null（富む側の選んだ札は、交換が済むまで相手に見せない）
function giveOf(game, seat) {
    const t = game.tribute.find(x => x.rich === seat || x.poor === seat);
    if (!t) return null;
    const done = game.phase !== 'exchange';
    if (t.rich === seat) return { role: 'rich', other: t.poor, count: t.count, received: [...t.fromPoor], sent: t.fromRich ? [...t.fromRich] : null };
    return { role: 'poor', other: t.rich, count: t.count, received: done && t.fromRich ? [...t.fromRich] : null, sent: [...t.fromPoor] };
}

// 配った手札と交換の札は、本人の分だけを見せる
function hideEvent(event, seat) {
    if (event.type === 'deal') {
        const { hands, ...rest } = event;
        return { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
    }
    if (event.type === 'tribute' || event.type === 'exchange' || event.type === 'hand7') {
        const { hands, moves, ...rest } = event;
        return {
            ...structuredClone(rest),
            hand: seat === null ? [] : [...hands[seat]],
            moves: moves.map(m => (m.from === seat || m.to === seat
                ? { from: m.from, to: m.to, count: m.cards.length, cards: [...m.cards] }
                : { from: m.from, to: m.to, count: m.cards.length, cards: null }))
        };
    }
    return structuredClone(event);
}
