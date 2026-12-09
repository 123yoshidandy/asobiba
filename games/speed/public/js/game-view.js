/**
 * ビュー：ある席から見てよい情報だけを JSON にしたもの（ローカルでもオンラインでも同じ形）
 * 山札の並びとシードは入れない（入れると、これから出るカードを計算できてしまう）。山札は枚数だけ
 * 場札と台札の一番上は、2人ともに見えている
 */

const LOG_LIMIT = 60;

export function createGameView(game, viewer = null) {
    const flipDue = game.flipDue();
    return {
        viewer,
        mode: game.mode,
        level: game.level,
        joker: game.joker,
        phase: game.phase,
        version: game.version,
        changedAt: game.changedAt,
        lastT: game.lastT,
        endT: game.endT,
        flips: game.flips,
        stuck: game.stuck(),
        nextFlipAt: Number.isFinite(flipDue) ? flipDue : null,
        startedAt: game.startedAt ?? null, // オンラインだけ：サーバーの時刻での始まり
        piles: game.piles.map(pile => ({ count: pile.length, top: pile.length ? pile[pile.length - 1] : null })),
        players: game.players.map(player => ({
            seat: player.seat,
            name: player.name,
            isCPU: player.isCPU,
            stockCount: player.stock.length,
            tableau: [...player.tableau],
            left: game.cardsLeft(player.seat),
            plays: player.plays
        })),
        events: game.events.map(event => ({ ...event, ...(event.cards ? { cards: [...event.cards], from: [...event.from] } : {}) })),
        commandCount: game.commands.length,
        result: game.result ? structuredClone(game.result) : null,
        logs: game.logs.slice(-LOG_LIMIT)
    };
}
