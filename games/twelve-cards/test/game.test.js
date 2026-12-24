import { describe, it, expect } from 'vitest';
import Game, { DECK, fullColumns, gridSum } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, players } from './helpers.js';

const openAll = (game) => {
    while (game.phase === 'open') {
        const slot = game.players[game.turn].grid.findIndex(c => !c.up);
        game.applyCommand(game.turn, { type: 'open', slot });
    }
};
const card = (v, up = true) => ({ v, up });

describe('十二枚くらべのルール', () => {
    it('札は150枚。12枚ずつ伏せて配り、2枚ずつ開いて始まる', () => {
        expect(DECK).toHaveLength(150);
        const game = makeGame(1, 4);
        expect(game.players.every(p => p.grid.length === 12 && p.grid.every(c => !c.up))).toBe(true);
        openAll(game);
        expect(game.phase).toBe('turn');
        expect(game.players.every(p => p.grid.filter(c => c.up).length === 2)).toBe(true);
    });

    it('捨て札は必ず入れ替える。山札の札は、捨てて1枚開ける', () => {
        const game = makeGame(2, 2);
        openAll(game);
        const seat = game.turn;
        const top = game.discard.at(-1);
        expect(game.applyCommand(seat, { type: 'take', slot: 11 })).toBe(true);
        expect(game.players[seat].grid[11]).toEqual({ v: top, up: true });
        const next = game.turn;
        game.applyCommand(next, { type: 'draw' });
        const up = game.players[next].grid.findIndex(c => c.up);
        expect(game.applyCommand(next, { type: 'drop', slot: up })).toBe(false);
        const down = game.players[next].grid.findIndex(c => !c.up);
        expect(game.applyCommand(next, { type: 'drop', slot: down })).toBe(true);
    });

    it('縦の3枚が同じ数で表になると、列が消える', () => {
        const game = makeGame(3, 2);
        openAll(game);
        const seat = game.turn;
        const grid = game.players[seat].grid;
        grid[0] = card(7);
        grid[4] = card(7);
        grid[8] = card(1);
        game.discard.push(7);
        game.applyCommand(seat, { type: 'take', slot: 8 });
        expect([grid[0], grid[4], grid[8]]).toEqual([null, null, null]);
        expect(fullColumns(grid)).toEqual([]);
    });

    it('開き切った人が最少でなければ、点が2倍。あとの人は1回ずつ', () => {
        const game = makeGame(4, 3, { length: 'short' });
        openAll(game);
        const seat = game.turn;
        game.players.forEach(p => { p.grid = Array.from({ length: 12 }, (_, i) => card((i % 4) + Math.floor(i / 4), p.id === seat)); });
        game.players[seat].grid[11] = card(12, false);
        game.players.filter(p => p.id !== seat).forEach(p => { p.grid = p.grid.map(() => card(0, false)); p.grid[0].v = 1; });
        game.discard.push(12);
        game.applyCommand(seat, { type: 'take', slot: 11 });
        expect(game.ender).toBe(seat);
        const before = gridSum(game.players[seat].grid);
        for (let i = 0; i < 2; i++) {
            game.applyCommand(game.turn, { type: 'draw' });
            game.applyCommand(game.turn, { type: 'place', slot: 1 });
        }
        expect(game.phase).toBe('end');
        expect(game.lastRound.doubled).toBe(true);
        expect(game.players[seat].total).toBe(before * 2);
    });

    it('伏せた札・山札・ほかの人が引いた札は、ビューに入らない', () => {
        const game = makeGame(5, 3);
        openAll(game);
        game.applyCommand(game.turn, { type: 'draw' });
        const other = createGameView(game, (game.turn + 1) % 3);
        expect(other.drawn).toBeNull();
        expect(createGameView(game, null).drawn).toBeNull();
        expect(other.players.every(p => p.grid.every(c => c.up || c.v === null))).toBe(true);
        expect(other.deck).toBeUndefined();
        expect(createGameView(game, game.turn).drawn).toBe(game.drawn);
    });

    it('記録から同じ局面を再現できる（席が CPU に替わっていても）', () => {
        const game = new Game(players(2), { seed: 9 });
        openAll(game);
        game.applyCommand(game.turn, { type: 'draw' });
        const saved = JSON.parse(JSON.stringify(game.persist()));
        saved.players[0].isCPU = true;
        const back = Game.replay(saved.players, saved.options, saved.commands);
        expect(back.players.map(p => p.grid)).toEqual(game.players.map(p => p.grid));
        expect(back.drawn).toBe(game.drawn);
    });
});
