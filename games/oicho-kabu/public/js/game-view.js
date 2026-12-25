/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 自分の札は見える。ほかの席の札は、勝負で開くまで入れない（null。枚数だけ分かる）
 * - 山札（残りの札の並び）・シード・CPU の強さは入れない。勝負で開いた札（seen）は全員に見える
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

const NO_LEGAL = { hit: false, stand: false, next: false };

// 状態（全部の札入り）から、seat から見える札だけに絞る。勝負で開いたあとは、全員の札が見える
export function maskState(state, seat) {
    return {
        ...state,
        players: state.players.map(p => ({
            ...p,
            cards: state.revealed || p.id === seat ? [...p.cards] : p.cards.map(() => null)
        }))
    };
}

// イベントも同じに絞る（配った札・引いた札は、本人にだけ）
export function maskEvent(event, seat) {
    const masked = { ...event, state: maskState(event.state, seat) };
    if (event.type === 'deal') masked.order = event.order.map(o => ({ to: o.to, card: o.to === seat ? o.card : null }));
    if (event.type === 'hit' && event.seat !== seat) masked.card = null;
    return masked;
}

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは5件まで）
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && seat !== undefined;
    const viewer = mine ? seat : null;
    return {
        you: viewer,
        ...maskState(game.fullState(), viewer),
        seen: [...game.seen],
        legal: mine ? game.legalFor(seat) : { ...NO_LEGAL },
        ranking: game.isOver() ? game.ranking() : [],
        winners: [...game.winners],
        moves: game.commands.length,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => maskEvent(event, viewer)) : []
    };
}
