/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - めくった札・道の余り・各自の宝は、全員に見せる
 * - 山札の並びは見せない（枚数だけ）。ほかの人の「進む／戻る」は、全員がそろうまで「決めたかどうか」だけ
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    return {
        you: seat,
        ...game.publicState(),
        myChoice: seat === null ? null : game.choices[seat],
        options: seat !== null && game.actors().includes(seat) ? { choose: true } : null,
        history: structuredClone(game.history), // 探検ごとの精算の内訳
        winners: [...game.winners],
        results: game.isOver() ? game.results() : null,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => structuredClone(event)) : []
    };
}
