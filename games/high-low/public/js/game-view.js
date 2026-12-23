/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 隠れた情報は山札の並びだけ。ビューには、場の札・残りの枚数・残りの札のランクごとの枚数（めくった札を数えれば分かる）だけを入れる
 * - シードと操作の記録は入れない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る
export function createGameView(game, seat, { since = 0 } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        you: mine ? seat : null,
        ...game.publicState(),
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length
    };
}
