/**
 * プレイヤーに渡すビュー。盤の上はすべて見えている。シードは入れない
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        turns: game.turns,
        actors: game.actors(),
        pieces: game.pieces.map(p => ({ ...p })),
        scores: [...game.scores],
        winner: game.winner,
        last: game.last ? structuredClone(game.last) : null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        logs: game.logs.slice(since),
        logCount: game.logs.length
    };
}

// 決着の音。席のない観戦の人には、勝ち負けの音ではなく知らせを鳴らす
export function resultSound(view) {
    if (view.winner === 'draw') return 'notify';
    if (view.hotseat) return 'win';
    if (view.you === null) return 'notify';
    return view.winner === view.you ? 'win' : 'lose';
}
