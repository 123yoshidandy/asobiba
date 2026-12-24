/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * ほかの人の手札・手札の向きの選び方・取った札を入れた向き・シードは入れない
 * 画面と CPU はビューだけを見る。オンライン対戦では、このビューをそのまま各端末に送る
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const r = game.state;
    const mine = seat === null || seat === undefined ? null : seat;
    return {
        you: mine,
        phase: game.phase,
        turn: r.turn,
        actors: game.actors(),
        round: game.round,
        rounds: game.rounds,
        table: [...r.table],
        owner: r.owner,
        passes: r.passes,
        must: r.must,
        moves: r.moves,
        hand: mine === null ? [] : [...r.hands[mine]],
        last: game.last ? structuredClone(game.last) : null,
        lastRound: game.lastRound ? structuredClone(game.lastRound) : null,
        winners: [...game.winners],
        players: game.players.map(p => ({
            id: p.id, name: p.name, isCPU: p.isCPU, total: p.total, handCount: r.hands[p.id].length,
            captured: r.captured[p.id], chips: r.chips[p.id], used: r.used[p.id], ready: game.ready[p.id]
        })),
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
