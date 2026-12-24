/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * 数は、開く前は本人の分だけ。言葉の表の数・先のお題・シードは入れない
 */

import { THEMES } from './themes.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const theme = THEMES[game.theme];
    const open = game.phase === 'reveal' || game.phase === 'end';
    return {
        you: seat ?? null,
        phase: game.phase,
        actors: game.actors(),
        round: game.round,
        rounds: game.rounds,
        lives: game.lives,
        maxLives: game.maxLives,
        perfect: game.perfect,
        won: game.won,
        freeText: game.freeText,
        theme: { name: theme.name, low: theme.low, high: theme.high },
        words: game.phase === 'clue' ? game.wordOrder.map(i => ({ id: i, text: theme.words[i][0] })) : [],
        turn: open ? null : game.step,
        cards: game.cards.map((c, id) => ({ id, seat: c.seat, text: c.text, number: open || c.seat === seat ? c.number : null })),
        row: [...game.row],
        result: open ? structuredClone(game.result) : null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
