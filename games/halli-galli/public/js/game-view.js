/**
 * ビュー：ある席から見てよい情報だけを JSON にしたもの（ローカルでもオンラインでも同じ形）
 * 山札の並びとシードは入れない（入れると、これから出るカードを計算できてしまう）。山札は枚数だけ、場の配置は枚数と、配置それぞれの一番上だけ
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
        phase: game.phase,
        lastFlipAt: game.lastFlipAt,
        pauseUntil: game.pauseUntil,
        nextFlipAt: Number.isFinite(flipDue) ? flipDue : null,
        tableVersion: game.tableVersion,
        changedAt: game.changedAt,
        lastT: game.lastT,
        endT: game.endT,
        startedAt: game.startedAt ?? null, // オンラインだけ：サーバーの時刻での始まり
        piles: game.piles.map(pile => ({ count: pile.length, top: pile.length ? pile[pile.length - 1] : null })),
        pileIndex: game.pileIndex, // 次に置く配置
        stockCount: game.stock.length, // 共通の山札の残り
        fieldCount: game.fieldCount(), // 場にある札の枚数
        players: game.players.map(player => ({
            seat: player.seat,
            name: player.name,
            isCPU: player.isCPU,
            cards: player.cards,
            points: player.points,
            bells: player.bells,
            misses: player.misses,
            reactionAverage: player.bells ? Math.round(player.reactionSum / player.bells) : null,
            reactionBest: player.reactionBest,
            lockUntil: player.lockUntil
        })),
        events: game.events.map(event => (event.fruits ? { ...event, fruits: [...event.fruits] } : { ...event })),
        commandCount: game.commands.length,
        result: game.result ? structuredClone(game.result) : null,
        logs: game.logs.slice(-LOG_LIMIT)
    };
}
