/**
 * ビュー：ある席から見てよい情報だけを JSON にしたもの（ローカルでもオンラインでも同じ形）
 * 山札の並びとシードは入れない（入れると、これから出るカードを計算できてしまう）。山札は枚数だけ、場は枚数と、見えている一番上の数枚だけ
 */

const LOG_LIMIT = 40;

export function createGameView(game, viewer = null) {
    const flipDue = game.flipDue();
    return {
        viewer,
        mode: game.mode,
        level: game.level,
        speed: game.speed,
        interval: game.interval,
        timeLimit: game.timeLimit,
        limitMs: game.limitMs,
        phase: game.phase,
        turn: game.turn,
        turnStartedAt: game.turnStartedAt,
        pauseUntil: game.pauseUntil,
        nextFlipAt: Number.isFinite(flipDue) ? flipDue : null,
        tableVersion: game.tableVersion,
        changedAt: game.changedAt,
        lastT: game.lastT,
        endT: game.endT,
        startedAt: game.startedAt ?? null, // オンラインだけ：サーバーの時刻での始まり
        sameRank: game.sameRank,
        // 場：枚数と、一番上から数えて3枚まで（古い順。一番上が末尾）
        pile: { count: game.pile.length, recent: game.pile.slice(-3) },
        players: game.players.map(player => ({
            seat: player.seat,
            name: player.name,
            isCPU: player.isCPU,
            auto: player.isCPU || player.auto,
            deckCount: player.deck.length,
            out: player.out,
            lastChance: player.lastChance,
            slaps: player.slaps,
            misses: player.misses,
            lockUntil: player.lockUntil
        })),
        events: game.events.map(event => ({ ...event })),
        commandCount: game.commands.length,
        result: game.result ? structuredClone(game.result) : null,
        logs: game.logs.slice(-LOG_LIMIT)
    };
}
