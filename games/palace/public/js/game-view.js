/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札の中身は本人だけ（ほかの人は、枚数だけ）。上の札は全員が見える
 * - 下の札は、だれも見えない（枚数だけ。めくったときに、全員に見える）
 * - 山札の中身と順番は入れない（枚数だけ）。場に出た札（pile）と、焼却した札（gone）は全員が見えている
 * - 山札から補った札は、補った人だけ
 * - シードや乱数の状態は入れない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { DECK } from './game.js';

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは3件まで）
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && seat !== undefined;
    const acting = mine && game.phase === 'play' && game.turn === seat;
    return {
        you: mine ? seat : null,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        stage: mine ? game.stage(seat) : null,
        playable: acting ? game.playable(seat) : [],
        pile: [...game.pile],
        gone: [...game.gone],
        winners: [...game.winners],
        stalled: game.stalled,
        moves: game.commands.length,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, mine ? seat : null)) : []
    };
}

// 手札は本人の分だけを見せる。補った札は、補った本人にだけ
function hideEvent(event, seat) {
    const { hands, ...rest } = event;
    const shown = { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
    if (event.type === 'refill' && seat !== event.seat) shown.cards = null;
    return shown;
}

// 見えていない札（自分の手札・上の札・場・焼却した札のほか、持ち主が分かっている札以外）。山札・ほかの人の手札・下の札のどこかにある
export function unseenCards(view) {
    const seen = new Set([...view.hand, ...view.pile, ...view.gone]);
    view.players.forEach(p => p.up.forEach(card => seen.add(card)));
    view.known.forEach((list, seat) => { if (seat !== view.you) list.forEach(card => seen.add(card)); });
    return DECK.filter(card => !seen.has(card));
}
