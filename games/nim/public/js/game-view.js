/**
 * プレイヤーから見るビュー（JSON にできる形）
 * ニムには伏せる情報がないので、だれから見ても同じ中身になる（you だけが違う）
 * ランダム配置のシードは入れない（最初の山の並び initial は、結果の表示に使う）
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const over = game.isOver();
    const { piles, layout, maxStones, rule, limit } = game.options;
    return {
        you: seat,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, taken: p.taken })),
        turn: over ? null : game.turn,
        round: game.round,
        ply: game.commands.filter(c => c.command.type !== 'timeout').length,   // 打った手の数（終局のあとの見返しに使う）
        config: { piles, layout, maxStones, rule, limit },
        misere: game.misere,
        odd: game.odd,
        wythoff: game.wythoff,
        kayles: game.kayles,
        limit: game.limit,
        piles: [...game.piles],
        initial: [...game.initial],
        lastMove: game.lastMove ? { ...game.lastMove } : null, // 直前に取った { seat, pile, count }
        phase: game.phase,                // play・end
        winners: [...game.winners],
        results: over ? game.results() : null,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => structuredClone(event)) : []
    };
}
