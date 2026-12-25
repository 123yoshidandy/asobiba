/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札の中身は本人だけ（ほかの人は枚数だけ）
 * - 出したカード・場のカードの中身は、ダウトで開くまでだれにも入れない（出した本人にも、手札から減った分しか見せない）
 * - 開いたカード（ダウトの結果）は全員に見せる。シードも山札の並びも入れない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// ダウトを選ぶ残り時間。ms：残り、from：棒の始まりの幅（全体を1とする）
// オンラインは、サーバーの締め切りに合わせる（now はサーバーの時刻）。端末の中の対局（now が null）は、いつも満額
export function answerTime(view, now = null) {
    const total = view.challengeMs;
    if (now === null || !view.challengeEndsAt) return { ms: total, from: 1 };
    const ms = Math.max(0, Math.min(total, view.challengeEndsAt - now));
    return { ms, from: ms / total };
}

// 自分が時間切れで「しない」になった出来事か（画面で知らせる）
export const isOwnTimeout = (event, you) => event.type === 'answer' && Boolean(event.timeout) && event.seat === you;

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは2件まで）
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        you: mine ? seat : null,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, mine ? seat : null)) : []
    };
}

// 手札は本人の分だけを見せる
function hideEvent(event, seat) {
    const { hands, ...rest } = event;
    return { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
}
