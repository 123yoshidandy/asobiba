/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * 手札は枚数だけ（札の中身も並びも、出るまで分からない）。場の札は、上から見える数枚だけ入れる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 * 全員が同じ情報を見るので、観戦者のビュー（seat が null）も、you 以外は同じ
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る
export function createGameView(game, seat, { since = 0 } = {}) {
    return {
        you: seat === null || seat === undefined ? null : seat,
        ...game.publicState(),
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length
    };
}
