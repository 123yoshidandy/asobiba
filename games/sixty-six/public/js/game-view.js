/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札は本人だけ（相手は枚数）。山札の中身は見せない（表向きの切り札だけ見える）
 * - 出された札・宣言したマリッジ・点・取ったトリックは全員に見せる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは4件まで）
// 結果の窓が読む dealEnd は終局の直前の出来事なので、この範囲に必ず入る
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null;
    return {
        you: seat,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        legal: mine ? game.legalFor(seat) : [],
        marriage: mine ? game.marriageFor(seat) : [],
        canSwap: mine ? game.canSwap(seat) : false,
        canClose: mine ? game.canClose(seat) : false,
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, seat)) : []
    };
}

// イベントに付いている全員の手札は、本人の分だけにする
function hideEvent(event, seat) {
    const { hands, ...rest } = event;
    return { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
}
