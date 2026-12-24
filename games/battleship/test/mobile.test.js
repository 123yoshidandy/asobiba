import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES, suggest } from '../public/js/cpu-player.js';
import { shipMoves, shipCells, cellOf, NONE } from '../public/js/rules.js';

const players = [{ name: 'A' }, { name: 'B' }];
const ROWS = [0, 1, 2, 3, 4].map(i => ({ x: 0, y: i * 2, o: 'h' }));
const start = () => {
    const game = new Game(players, { seed: 2, mobile: true });
    game.applyCommand(0, { type: 'place', ships: ROWS });
    game.applyCommand(1, { type: 'place', ships: ROWS });
    return game;
};

describe('艦が動ける遊び方', () => {
    it('撃つ前に1回だけ動かせて、相手には動いたことだけが伝わる', () => {
        const game = start();
        const seat = game.current;
        const move = shipMoves(game.state, seat)[0];
        expect(game.applyCommand(seat, { type: 'move', ...move })).toBe(true);
        expect(game.applyCommand(seat, { type: 'move', ...move })).toBe(false);
        expect(game.events.at(-1)).toEqual({ seq: game.eventSeq, type: 'move', seat });
        const view = createGameView(game, 1 - seat);
        expect(view.theirs.fleet).toBe(null);
        expect(view.mine.moves).toEqual([]);
        expect(game.applyCommand(seat, { type: 'fire', x: 9, y: 9 })).toBe(true);
        expect(shipMoves(game.state, 1 - seat).length).toBeGreaterThan(0);
    });

    it('当てられた艦は動かせず、撃たれたマスには入れない', () => {
        const game = start();
        const seat = game.current;
        const foe = 1 - seat;
        game.applyCommand(seat, { type: 'fire', x: 0, y: 0 });   // 相手の空母に当てる
        expect(shipMoves(game.state, foe).some(m => m.ship === 0)).toBe(false);
        game.applyCommand(foe, { type: 'fire', x: 9, y: 9 });
        game.applyCommand(seat, { type: 'fire', x: 0, y: 3 });   // はずれ（戦艦のすぐ下）
        expect(shipMoves(game.state, foe).some(m => m.ship === 1 && m.dir === 2)).toBe(false);
    });

    it('自動対局が最後まで進み、記録から再現できる。撃ったマスに艦は入らない', () => {
        for (const salvo of [false, true]) {
            const game = new Game(players.map(p => ({ ...p, isCPU: true })), { seed: 9, mobile: true, salvo });
            let steps = 0;
            while (!game.isOver() && steps++ < 600) expect(runCpuStep(game, PROFILES.strong)).toBe(true);
            expect(game.isOver()).toBe(true);
            const saved = game.persist();
            expect(Game.replay(saved.players, saved.options, saved.commands).state).toEqual(game.state);
            for (const seat of [0, 1]) {
                game.state.fleets[seat].forEach((ship, i) => shipCells(ship).forEach(c => {
                    if (game.state.hits[seat][i] === 0) expect(game.state.incoming[seat][cellOf(c.x, c.y)]).toBe(NONE);
                }));
            }
        }
    });

    it('ヒントは撃つ手を返す。前からある部屋と保存は動かない', () => {
        const game = start();
        expect(suggest(game, game.current).type).toBe('fire');
        expect(definition.settings.validate({}, {}).mobile).toBe(false);
        expect(new Game(players, { seed: 1 }).options).toEqual({ seed: 1, chain: false });
    });
});
