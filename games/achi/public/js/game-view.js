/**
 * プレイヤーから見たビュー（JSON にできる形）
 * アチに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    const legal = game.legal(game.current);
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board: [...game.board],
        ...(game.three ? { three: true } : {}),
        current: game.current,
        firstSeat: game.firstSeat ?? 0,
        phase: game.phase,
        step: game.step(),      // place（置く）・move（動かす）。終わったら null
        ply: game.ply,
        // 手番の人の合法手（画面で光らせる）。2人で1台を使うときは、どちらの席のビューでも手番の人の分を入れる
        legal: { places: [...legal.places], moves: legal.moves.map(m => ({ ...m })) },
        myTurn,
        // 出た局面（盤と手番）の回数。CPU が、同じ局面のくり返しを避けるのに使う
        seen: Object.fromEntries(game.seen),
        // 今の局面が出た回数（引き分けの予告に使う）
        repeat: game.seen.get(game.positionKey()) ?? 0,
        lastMove: game.lastMove ? { ...game.lastMove } : null,
        winner: game.winner,
        reason: game.reason,
        winLine: game.winLine ? [...game.winLine] : null,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}

// 引き分けが近いことの知らせ（なければ空。repeat のないビューでは出さない）
export function drawNotice(view) {
    return !view.over && view.repeat >= 2 ? '同じ局面が2回目（もう1回で引き分け）' : '';
}
