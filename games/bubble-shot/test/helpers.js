import { createGame } from '../public/js/game.js';

// 段を文字で書いて局面を作る（'.' は空き、数字は色）。1段目は 11 文字、次は 10 文字
export function board(lines, { queue = [0, 1], every = 100, mode = 'level' } = {}) {
    const game = createGame({ mode, level: 1 });
    game.rows = lines.map(line => [...line].map(ch => (ch === '.' ? -1 : Number(ch))));
    game.queue = [...queue];
    game.every = every;
    return game;
}
