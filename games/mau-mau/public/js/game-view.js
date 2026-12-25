/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札の中身は本人だけ（ほかの人は、枚数だけ）
 * - 山札の中身と順番は入れない（枚数だけ）。場に出た札（discards）は全員が見えている
 * - 山札から引いた札は、引いた人だけ。出したときは全員
 * - シードや乱数の状態は入れない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは3件まで）
// 1局戦の結果の窓が読む roundEnd は終局の直前の出来事なので、この範囲に必ず入る
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        you: mine ? seat : null,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        playable: mine && game.turn === seat ? game.playable(seat) : [],
        catchable: mine && game.catchable(seat),
        discards: [...game.discardPile],
        lacks: game.lacks.map(list => [...list]),
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, mine ? seat : null)) : []
    };
}

// 手札は本人の分だけを見せる
function hideEvent(event, seat) {
    const { hands, ...rest } = event;
    const shown = { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
    // 引いた札は、引いた本人にだけ（枚数は残す）。マウの指摘で引く札も、引く人（target）にだけ
    const owner = event.type === 'catch' ? event.target : event.seat;
    if (event.cards && seat !== owner) shown.cards = event.cards.map(() => null);
    return shown;
}
