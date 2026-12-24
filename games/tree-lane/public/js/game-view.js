/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * 庭・捨て札の一番上と枚数・山札の枚数は全員に見える。手札は本人だけ（終わったら点の内訳として全員の分を出す）。山札の中身・シードは入れない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const me = seat === null || seat === undefined ? null : game.players[seat];
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        actors: game.actors(),
        species: game.species,
        deck: game.deck.length,
        drawn: game.drawn,
        sources: game.sources(),
        hand: me ? [...me.hand] : [],
        last: game.last ? { ...game.last } : null,
        result: game.result ? structuredClone(game.result) : null,
        winners: [...game.winners],
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, cards: p.hand.length, garden: structuredClone(p.garden), top: p.discards.at(-1) ?? null, discards: p.discards.length })),
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
