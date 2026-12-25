import { describe, it, expect } from 'vitest';
import Game, { createWalls, startsFor, SIZES } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

const two = () => [{ name: 'A' }, { name: 'B' }];

describe('光の跡の決まり', () => {
    it('全員がそろってから、いっせいに進む。真後ろは選べない', () => {
        const game = new Game(two(), { seed: 1 });
        const head = game.riders[0].path.at(-1);
        expect(game.applyCommand(0, { type: 'move', dir: 3 })).toBe(false);
        expect(game.applyCommand(0, { type: 'move', dir: 1 })).toBe(true);
        expect(game.riders[0].path.at(-1)).toBe(head);
        expect(game.applyCommand(0, { type: 'move', dir: 1 })).toBe(false);
        expect(game.applyCommand(1, { type: 'move', dir: 3 })).toBe(true);
        expect(game.riders[0].path.at(-1)).toBe(head + 1);
    });

    it('同じマスへ入ると両方脱落し、引き分けの回になる', () => {
        const game = new Game(two(), { seed: 1, size: 'small' });
        const n = game.n;
        // 向かい合って、1マスだけ空けて並べる
        game.riders = [{ dir: 1, alive: true, path: [4 * n + 3] }, { dir: 3, alive: true, path: [4 * n + 5] }];
        game.blocked.fill(false);
        game.riders.forEach(r => { game.blocked[r.path[0]] = true; });
        game.applyCommand(0, { type: 'move', dir: 1 });
        game.applyCommand(1, { type: 'move', dir: 3 });
        expect(game.lastRound).toMatchObject({ winner: null, crashed: [0, 1] });
        expect(game.wins).toEqual([0, 0]);
        expect(game.round).toBe(2);
    });

    it('盤の外へ出ると脱落し、残った人が勝ち数を得る', () => {
        const game = new Game(two(), { seed: 1, wins: 1 });
        game.applyCommand(0, { type: 'move', dir: 0 });
        game.applyCommand(1, { type: 'move', dir: 3 });
        for (let i = 0; i < 20 && !game.isOver(); i++) {
            game.applyCommand(0, { type: 'move', dir: 0 });
            if (!game.isOver()) game.applyCommand(1, { type: 'move', dir: 3 });
        }
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([1]);
    });

    it('障害物は、始める位置をふさがず、回して同じ形になる', () => {
        for (const n of Object.values(SIZES)) {
            const walls = createWalls(n, createRandom(n));
            expect(walls.length).toBeGreaterThan(0);
            for (const s of startsFor(n, 4)) expect(walls).not.toContain(s.y * n + s.x);
            for (const c of walls) expect(walls).toContain((c % n) * n + (n - 1 - Math.floor(c / n)));
        }
    });

    it('ほかの人が選んだ向きは、ビューに入らない', () => {
        const game = new Game(two(), { seed: 1 });
        game.applyCommand(0, { type: 'move', dir: 0 });
        const other = createGameView(game, 1);
        const before = createGameView(new Game(two(), { seed: 1 }), 1);
        expect(other.players[0].decided).toBe(true);
        expect({ ...other, players: other.players.map(p => ({ ...p, decided: false })) }).toEqual(before);
        expect(JSON.stringify(other)).not.toContain('seed');
    });
});

describe('記録からの再現', () => {
    it.each([2, 3, 4])('%i人の CPU の対戦が終わり、記録から同じ局面になる', (count) => {
        const players = Array.from({ length: count }, (_, i) => ({ name: `CPU${i + 1}`, isCPU: true, cpuLevel: ['easy', 'normal', 'strong'][i % 3] }));
        const game = new Game(players, { seed: count, obstacles: 'some', wins: 2 });
        for (let step = 0; step < 6000 && !game.isOver(); step++) runCpuStep(game);
        expect(game.isOver()).toBe(true);
        const saved = game.persist();
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(createGameView(again, 0)).toEqual(createGameView(game, 0));
    });
});
