/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - ねらいの宝は本人だけ。ほかの人は、見つけた宝と残りの数だけ（このあとの宝の順は、本人にも出さない）
 * - 盤・余り板・こまの位置は全員に見える
 * 画面と CPU はこのビューだけを見る。オンライン対戦では、このビューをそのまま各端末に送る
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る
export function createGameView(game, seat, { since = 0 } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        you: mine ? seat : null,
        players: game.players.map((p) => ({ id: p.id, name: p.name, isCPU: p.isCPU, pos: p.pos, found: [...p.found] })),
        each: game.each,
        board: structuredClone(game.board),
        spare: { ...game.spare },
        phase: game.phase,
        turn: game.turn,
        ply: game.turns,
        lastPush: game.lastPush,
        lastMove: game.lastMove ? { ...game.lastMove } : null,
        slots: game.openSlots(),
        target: mine ? game.targetOf(seat) : null,
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: game.logTotal
    };
}
