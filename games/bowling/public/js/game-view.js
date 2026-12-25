/**
 * 見る人ごとの見え方
 * ボウリングには隠れた情報がない（得点もピンも全員に見える）。
 * ただし、シードと操作の記録は送らない（先の倒れ方の乱数が分かってしまうため）
 * seat が null なら観戦者
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const players = game.players.map((p, id) => {
        const score = game.scoreOf(id);
        return {
            id, name: p.name, isCPU: p.isCPU,
            frames: score.frames,
            total: score.total,
            complete: score.complete
        };
    });
    const turn = over ? null : game.progressOf(game.current);
    return {
        seat,
        mode: game.mode,
        current: game.current,
        phase: over ? 'end' : 'throw',
        standing: game.standing,              // 次の 1 投で立っているピン（ビット）
        frame: turn ? turn.frame : null,      // 今の人の、何フレーム目か（0〜9）
        roll: turn ? turn.roll : null,        // 何投目か（0〜）
        players,
        ...(game.mode === 'candlepin' ? { wood: game.wood.map(w => w.slice()) } : {}),
        over,
        winners: game.winners.slice(),
        events: game.events.filter(e => e.seq > since).map(e => ({ ...e, params: e.params ? { ...e.params } : undefined })),
        eventSeq: game.eventSeq,
        lastError: game.lastError
    };
}
