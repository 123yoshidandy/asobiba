import Game from '../public/js/game.js';
import { FREE_CELL } from '../public/js/card.js';

export const players = (n, cpu = false) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (n = 2, seed = 1, options = {}) => new Game(players(n), { seed, ...options });

// 次に出る玉を決める（numbers を順に出し、そのあとは残りの玉）
export function fixDeck(game, ...numbers) {
    const rest = game.deck.filter(n => !numbers.includes(n));
    game.deck = [...numbers, ...rest];
}

// 玉を1つ出す（予定の時刻に）
export function draw(game) {
    return game.applyCommand(0, { type: 'draw', t: game.drawDue() });
}

// n 個の玉を出す
export function drawMany(game, n) {
    for (let i = 0; i < n; i++) if (!draw(game)) throw new Error(game.lastError);
}

// 席のカードの数字を、決めた並びに置き換える（印も初期化）
export function setCard(game, seat, cardIndex, cells) {
    const card = game.players[seat].cards[cardIndex];
    card.cells = cells.slice();
    card.cells[FREE_CELL] = 0;
    card.marks = card.cells.map((_, i) => i === FREE_CELL);
}

// 席のカードの、出た数字すべてに印をつける
export function markAll(game, seat, t = game.lastT) {
    for (const { card, cell } of game.markable(seat)) {
        if (!game.applyCommand(seat, { type: 'mark', card, cell, t })) throw new Error(game.lastError);
    }
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, called: game.called, calledAt: game.calledAt, claims: game.claims, closeAt: game.closeAt, phase: game.phase,
    winners: game.winners, logs: game.logs, events: game.events, commands: game.commands, lastT: game.lastT
});
