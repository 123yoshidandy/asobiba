/**
 * 見る人ごとの見え方（秘密の情報を隠したもの）
 * - ほかの人のサイコロの目は送らない（持っている数だけ）。自分の目は見える
 * - 疑ったあとの reveal の出来事には、全員の目が入る（その場で全員に開かれるので、隠さない）
 * seat が null なら観戦者
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const me = seat !== null && game.players[seat] ? seat : null;
    return {
        seat: me,
        phase: game.phase,
        round: game.round,
        current: game.current,
        start: game.start,
        wild: game.wild,
        spot: game.spot,
        bid: game.bid ? { ...game.bid } : null,
        bids: game.bids.map(b => ({ ...b })),
        total: game.totalDice(),
        players: game.players.map(p => ({
            id: p.id, name: p.name, isCPU: p.isCPU,
            count: p.count,
            out: p.out,
            outRound: p.outRound,
            lost: p.lost
        })),
        myDice: me !== null ? [...game.players[me].dice] : null,
        winner: game.winner,
        logs: [...game.logs],
        events: game.events.filter(e => e.seq > since).map(e => ({ ...e })),
        eventSeq: game.eventSeq,
        lastError: game.lastError
    };
}
