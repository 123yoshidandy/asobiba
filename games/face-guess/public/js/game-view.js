/**
 * プレイヤーから見てよい情報だけを集めたビュー
 * 相手の顔（secrets）とシードは、終わるまで入れない。質問と答え・残りの候補は、全員に見える
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const end = game.phase === 'end';
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        actors: game.actors(),
        lastChance: game.solved !== null && !end,
        faces: game.faces.map(f => ({ ...f })),
        boards: [0, 1].map(s => ({ alive: game.candidates(s), asked: game.asked[s].map(a => a.q) })),
        mine: seat === 0 || seat === 1 ? game.secrets[seat] : null,
        secrets: end ? [...game.secrets] : null,
        winner: game.winner,
        last: game.last ? { ...game.last } : null,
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
