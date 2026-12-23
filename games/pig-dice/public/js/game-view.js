/**
 * プレイヤーから見るビュー（JSON にできる形）
 * ピッグには伏せる情報がないので、だれから見ても同じ中身になる（you だけが違う）
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const over = game.isOver();
    return {
        you: seat,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, score: p.score })),
        turn: over ? null : game.turn,
        round: game.round,
        variant: game.options.variant,
        diceCount: game.diceCount,
        target: game.options.target,
        turnPoints: game.turnPoints,      // このターンに積み上げた、まだ持ち点に入れていない点
        chips: [...game.chips],           // このターンの1回ごとの点（積み上がる表示用）
        lastRoll: game.lastRoll ? { ...game.lastRoll, dice: [...game.lastRoll.dice] } : null, // 直前に振った目（だれが振ったか・判定つき）
        phase: game.phase,                // play・end
        winners: [...game.winners],
        results: over ? game.results() : null,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => structuredClone(event)) : []
    };
}
