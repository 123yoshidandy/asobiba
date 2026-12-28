/**
 * プレイヤーから見てよい情報だけを集めたビュー
 * ほかの人の手札は枚数だけ。山の並びを決めるシードと、時刻は入れない
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const end = game.phase === 'end';
    return {
        you: seat ?? null,
        phase: game.phase,
        field: game.field,
        fieldId: game.fieldId,
        hand: game.players[seat] ? [...game.hands[seat]] : [],
        counts: game.hands.map((h) => h.length),
        passed: [...game.passed],
        swapped: [...game.swapped],
        deck: game.deck.length,
        used: game.used.slice(-4),
        hands: end ? game.hands.map((h) => [...h]) : null,
        winners: game.winners ? [...game.winners] : null,
        last: game.last ? { ...game.last } : null,
        players: game.players.map((p) => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        logs: game.logs.slice(since),
        logCount: game.logs.length
    };
}

// 決着の音。席のない観戦の人には、勝ち負けの音ではなく知らせを鳴らす
export function resultSound(view) {
    if (view.you === null) return 'notify';
    return view.winners.includes(view.you) ? 'win' : 'lose';
}
