/**
 * プレイヤーから見てよい情報だけを集めたビュー
 * ほかの人の手札は枚数だけ。山の並びを決めるシードと、時刻は入れない（CPU が待つ長さから札が分かるため）
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const end = game.phase === 'end';
    return {
        you: seat ?? null,
        phase: game.phase,
        actors: game.actors(),
        level: game.level,
        levels: game.levels,
        lives: game.lives,
        mistakes: game.mistakes,
        won: game.won,
        pile: [...game.pile],
        hand: game.players[seat] ? [...game.hands[seat]] : [],
        counts: game.hands.map(h => h.length),
        ready: [...game.ready],
        hands: end ? game.hands.map(h => [...h]) : null,
        last: game.last ? structuredClone(game.last) : null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        logs: game.logs.slice(since),
        logCount: game.logs.length
    };
}
