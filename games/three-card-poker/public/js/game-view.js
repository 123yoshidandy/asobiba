/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 席の札は、勝負（showdown）まで、その席の人にしか見えない。ディーラーの札は、勝負まで誰にも見えない（null）
 * - 山札（残りの札の並び）・シード・CPU の強さは入れない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

const NO_LEGAL = { bet: null, play: false, fold: false, next: false };

// 札を隠す（枚数は残して null にする）
const hide = (cards) => cards.map(() => null);

// 状態（Game.fullState の形）から、seat の人に見せてはいけない札を隠す。元は変えない
export function maskState(state, seat) {
    if (state.showdown) return state;
    return {
        ...state,
        dealer: { ...state.dealer, cards: hide(state.dealer.cards) },
        players: state.players.map(p => (p.id === seat || !p.hand ? p : { ...p, hand: { ...p.hand, cards: hide(p.hand.cards) } }))
    };
}

// 出来事を、seat の人に見せてよい形にする。配る札は、自分のものだけ見せる
function maskEvent(event, seat) {
    const masked = { ...event, state: maskState(event.state, seat) };
    if (event.type === 'deal') {
        masked.order = event.order.map(o => (o.to === seat ? o : { ...o, card: null }));
    }
    return masked;
}

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは4件まで）
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && seat !== undefined;
    const viewer = mine ? seat : null;
    return {
        you: mine ? seat : null,
        ...maskState(game.fullState(), viewer),
        legal: mine ? game.legalFor(seat) : { ...NO_LEGAL },
        ranking: game.isOver() ? game.ranking() : [],
        winners: [...game.winners],
        moves: game.commands.length,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? structuredClone((since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => maskEvent(event, viewer))) : []
    };
}
