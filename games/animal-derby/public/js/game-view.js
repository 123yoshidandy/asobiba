/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 道・板・引いたダイス・区間の札・コインは、全員に見せる
 * - 最後の賭けは「誰が置いたか」だけ（本人には自分の賭け）。次のダイス（乱数の状態）は見せない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && game.actors().includes(seat);
    return {
        you: seat,
        ...game.publicState(),
        myFinals: ['win', 'lose'].flatMap(kind => game.finals[kind].filter(b => b.seat === seat).map(b => ({ animal: b.animal, kind }))),
        options: mine ? { spaces: game.trapSpaces(seat) } : null,
        history: structuredClone(game.history), // 区間の精算の内訳
        finalResults: game.isOver() ? structuredClone(game.finalResults) : null,
        winners: [...game.winners],
        results: game.isOver() ? game.results() : null,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => structuredClone(event)) : []
    };
}
