/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 伏せた札の中身は入れない。入るのは、今めくられている札・取られた札・直近の出来事でめくられた札だけ
 * - 神経衰弱は全員が同じものを見るので、席による違いは you だけ
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

const LOGS_SHOWN = 40;

// seat：見る人の席（null なら観戦者）
export function createGameView(game, seat) {
    return {
        you: seat,
        ...game.publicState(),
        size: game.size, // そろえる枚数（2・3・4）
        ...(game.options.swap && { swap: true }),
        winners: [...game.winners],
        logs: game.logs.slice(-LOGS_SHOWN),
        events: structuredClone(game.events)
    };
}
