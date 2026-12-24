/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * 場の札・決まり・手札の枚数は全員に見える。手札の中身は本人だけ。山札の中身・シードは入れない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const me = seat === null || seat === undefined ? null : game.players[seat];
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        actors: game.actors(),
        round: game.round,
        goal: Number(game.options.wins),
        canvas: game.canvas,
        canvasCard: game.canvasCard,
        hand: me ? [...me.hand] : [],
        last: game.last ? { ...game.last } : null,
        roundWinner: game.roundWinner,
        winners: [...game.winners],
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, wins: p.wins, out: p.out, cards: p.hand.length, palette: [...p.palette] })),
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
