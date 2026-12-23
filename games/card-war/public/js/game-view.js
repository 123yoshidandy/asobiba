/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札の中身は本人だけ。戦略モードでは、山の上から見られる札（top）と、持っている札の一覧（owned）
 *   （owned は、開いた札を追えば、だれでも知りえること。順番は含まない）
 * - 相手には、出したことだけが見える（ready）。何を出したかは、2人がそろって開くまで入れない
 * - 戦争で伏せた札は、自分の分だけ中身を入れる（myDown）。相手の分は枚数だけ
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { DECK } from './game.js';

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && seat !== undefined;
    const hand = mine ? game.players[seat].hand : [];
    const strategy = game.mode === 'strategy';
    return {
        you: mine ? seat : null,
        ...game.publicState(),
        top: mine && strategy ? hand.slice(0, game.choices(seat)) : [],
        owned: mine && strategy ? DECK.filter(card => hand.includes(card)) : [],
        chosen: mine ? game.chosen[seat] : null,
        myDown: mine ? [...game.pot.down[seat]] : [],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? structuredClone(game.events) : []
    };
}
