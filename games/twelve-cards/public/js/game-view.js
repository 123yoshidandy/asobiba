/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * 伏せた札の数・山札の中身・シードは入れない。引いた札の数は、引いた本人にだけ入れる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        actors: game.actors(),
        round: game.round,
        length: game.options.length,
        ender: game.ender,
        deckCount: game.deck.length,
        discardTop: game.discard.at(-1) ?? null,
        hasDrawn: game.drawn !== null,
        drawn: game.drawn !== null && seat === game.turn ? game.drawn : null,
        last: game.last ? { ...game.last } : null,
        lastRound: game.lastRound ? structuredClone(game.lastRound) : null,
        winners: [...game.winners],
        players: game.players.map(p => ({
            id: p.id, name: p.name, isCPU: p.isCPU, total: p.total,
            grid: p.grid.map(c => (c ? { v: c.up ? c.v : null, up: c.up } : null))
        })),
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
