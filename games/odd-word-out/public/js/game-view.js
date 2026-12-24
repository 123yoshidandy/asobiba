/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * お題は自分の分だけ。だれが少数派か・シードは、終わるまで入れない。投票先は、開票するまで本人の分だけ
 * seat が null のビュー（観戦・端末を渡している間）には、お題を入れない
 */

export function createGameView(game, seat) {
    const you = seat ?? null;
    const over = game.phase === 'end';
    return {
        you,
        phase: game.phase,
        round: game.round,
        actors: game.actors(),
        category: game.category,
        word: you === null ? null : game.wordOf(you),
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, ready: game.ready[p.id], voted: game.votes[p.id] !== null })),
        myVote: you === null ? null : game.votes[you],
        targets: you !== null && game.phase === 'vote' ? game.targetsOf(you) : [],
        candidates: [...game.candidates],
        lastVotes: game.lastVotes ? [...game.lastVotes] : null,
        accused: game.accused,
        // 当てる選択肢は、指された本人にだけ
        choices: game.phase === 'answer' && you === game.accused ? [...game.choices] : null,
        result: over ? { winner: game.winner, odd: [...game.odd], majorWord: game.majorWord, minorWord: game.minorWord, answer: game.answer } : null,
        winners: game.winners,
        oddCount: game.odd.length
    };
}
