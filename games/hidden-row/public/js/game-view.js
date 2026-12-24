/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 相手の伏せた札の数は入れない（色と場所、はずれと分かった数は全員に見える）。観戦者には、どの伏せ札の数も入れない
 * - 引いた札の数は、引いた本人だけ。山の中身とシードは入れない
 * - ゲームが終わったあとは、全部の札を見せる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const viewer = seat ?? null;
    const state = game.observe(viewer);
    if (game.isOver()) state.players.forEach((p, i) => p.row.forEach((t, j) => { t.id = game.players[i].row[j].id; }));
    return {
        you: viewer,
        ...state,
        players: state.players.map((p, i) => ({ ...p, name: game.players[i].name, isCPU: game.players[i].isCPU })),
        turns: game.turns,
        last: game.last ? { ...game.last } : null,
        outOrder: [...game.outOrder],
        winners: [...game.winners],
        turnMs: game.options.turnMs,
        deadline: game.deadline,
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
