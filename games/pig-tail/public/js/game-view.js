/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 輪の札は、残っているかどうかだけ。中身は、めくって場に出るまで入れない
 * - 場と、全員の手元の札は、全員が見ている（引き取った札は表向きに置くため）。見る席による違いはない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは2件まで）
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    return {
        you: seat === null || seat === undefined ? null : seat,
        ...game.publicState(),
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => structuredClone(event)) : []
    };
}
