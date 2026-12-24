/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札と伏せた駒の中身は、本人だけ（組の相手にも出さない）。ほかの人は枚数と、伏せたという事実だけ
 * 画面と CPU はこのビューだけを見る。オンライン対戦では、このビューをそのまま各端末に送る
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る
export function createGameView(game, seat, { since = 0 } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        you: mine ? seat : null,
        players: game.players.map((p) => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length })),
        phase: game.phase,
        turn: game.turn,
        dealer: game.dealer,
        round: game.round,
        target: game.options.target,
        scores: [...game.scores],
        attacker: game.attacker,
        attack: game.attack,
        passed: [...game.passed],
        table: game.table.map((row, id) => row.map((t) => ({
            kind: t.kind,
            piece: t.kind !== 'hide' || t.open || id === seat ? t.piece : null
        }))),
        history: structuredClone(game.history),
        ply: game.commands.length,
        hand: mine ? [...game.players[seat].hand] : [],
        legal: mine ? game.legalFor(seat) : [],
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: game.logTotal
    };
}
