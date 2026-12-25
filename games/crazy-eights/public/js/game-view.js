/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札の中身は本人だけ（ほかの人は、枚数だけ）
 * - 山札の中身と順番は入れない（枚数だけ）。場に出た札（discards）は全員が見えている
 * - 山札から引いた札は、引いた人だけ。出したときは全員
 * - シードや乱数の状態は入れない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { rankOf, isWild, isPlayable, SUIT_NAMES } from './game.js';

// 出せない札を押したときに出す、今なら出せる札（場のスートか場の数字。8はいつでも）
export function playableHint(top, suit) {
    const rank = rankOf(top) === 'T' ? '10' : rankOf(top);
    return isWild(top) ? `出せるのは、${SUIT_NAMES[suit]}か8です` : `出せるのは、${SUIT_NAMES[suit]}か${rank}か8です`;
}

// 山札から引いた出来事で、出せる札が1枚もなく、番が移るか
export const drawnPasses = (event) => event.type === 'draw' && !event.hand.some(card => isPlayable(card, event.state.top, event.state.suit));

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは3件まで）
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        you: mine ? seat : null,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        playable: mine && game.turn === seat ? game.playable(seat) : [],
        discards: [...game.discardPile],
        lacks: game.lacks.map(list => [...list]),
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, mine ? seat : null)) : []
    };
}

// 手札は本人の分だけを見せる。引いた札は、引いた本人にだけ
function hideEvent(event, seat) {
    const { hands, ...rest } = event;
    const shown = { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
    if (event.type === 'draw' && seat !== event.seat) shown.card = null;
    return shown;
}
