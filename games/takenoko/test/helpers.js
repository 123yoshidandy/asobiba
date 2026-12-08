import Game, { key } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

export const PLAYERS = n => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: false }));
export const newGame = (n = 2, seed = 1) => new Game(PLAYERS(n), { seed });

// 区画を直接置く（テスト用）
export function put(game, q, r, color, { improvement = null, bamboo = 0 } = {}) {
    game.tiles[key(q, r)] = { q, r, color, improvement, fixed: !!improvement, bamboo, wet: true };
    return game.tiles[key(q, r)];
}

// 手番を作り直す（天気なし、行動2つ）
export function freshTurn(game, seat = game.current, extra = {}) {
    game.current = seat;
    game.turnState = { weather: null, pending: null, actions: [], max: 2, repeat: false, drawn: null, ...extra };
}

// 打てる手からランダムに選ぶ（CPU のやさしいと同じもの）
import { randomCommand } from '../public/js/cpu-player.js';
export { randomCommand };

export function playRandom(game, seed, maxSteps = 600, onStep = () => {}) {
    const random = createRandom(seed);
    for (let i = 0; i < maxSteps && !game.isOver; i++) {
        const command = randomCommand(game, random);
        if (!game.applyCommand(game.current, command)) throw new Error(`${JSON.stringify(command)} ${game.lastError}`);
        onStep(game);
    }
}

export const snapshot = game => JSON.stringify({
    tiles: game.tiles, channels: game.channels, plotDeck: game.plotDeck, tokens: game.tokens, irrigationLeft: game.irrigationLeft,
    gardener: game.gardener, panda: game.panda, decks: game.decks, players: game.players, current: game.current,
    round: game.round, finalRound: game.finalRound, phase: game.phase, turnState: game.turnState, commands: game.commands, result: game.result
});
