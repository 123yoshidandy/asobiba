/**
 * プレイヤーから見たビュー（JSON にできる形）
 * ヨテに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    const legal = game.legal(game.current);
    const counts = [0, 1].map(s => game.countsOf(s));
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board: [...game.board],
        hands: [...game.hand],
        on: counts.map(c => c.on),
        totals: counts.map(c => c.total),
        current: game.current,
        firstSeat: game.firstSeat ?? 0,
        phase: game.phase,
        // 局面ごとの出た回数（同じ局面に戻る手を CPU が避けるために使う。[値, 回数] の組。値は rules.js の positionHash）
        seen: [...game.seen],
        step: game.step(),      // act（置く・歩く・跳ぶのどれか）・remove（ボーナスで取る駒を選ぶ）。終わったら null
        ply: game.ply,
        // 手番の人の合法手（画面で光らせる）。2人で1台を使うときは、どちらの席のビューでも手番の人の分を入れる
        legal: { place: [...legal.place], moves: legal.moves.map(m => ({ ...m })), remove: [...legal.remove] },
        myTurn,
        lastMove: game.lastMove ? { ...game.lastMove } : null,
        winner: game.winner,
        reason: game.reason,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
