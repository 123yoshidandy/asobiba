import { describe, it, expect } from 'vitest';
import Game, { COMMAND_FIELDS, PLAYER_COUNTS } from '../public/js/game.js';
import { createGameView, stateFromView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

const people = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isCPU: false }));

describe('進行', () => {
    it('2〜4人で、盤は 3・4・5。それ以外は作れない', () => {
        expect(PLAYER_COUNTS).toEqual([2, 3, 4]);
        for (const n of [2, 3, 4]) expect(new Game(people(n), { seed: 1 }).players).toHaveLength(n);
        expect(() => new Game(people(1))).toThrow();
        expect(() => new Game(people(5))).toThrow();
        expect(() => new Game(people(2), { size: 6 })).toThrow();
        expect(new Game(people(2), { seed: 1 }).options.size).toBe(4);
    });

    it('最初の手番はシードで決まる（同じシードなら同じ）。ばらつく', () => {
        const firsts = new Set();
        for (let seed = 1; seed <= 20; seed++) {
            const a = new Game(people(3), { seed });
            expect(new Game(people(3), { seed }).first).toBe(a.first);
            firsts.add(a.first);
        }
        expect(firsts.size).toBe(3);
    });

    it('手番でない人・引いた線・知らない操作は断り、状態を変えない', () => {
        const game = new Game(people(2), { seed: 3 });
        const other = 1 - game.current;
        const before = JSON.stringify(game.state);
        expect(game.applyCommand(other, { type: 'line', e: 0 })).toBe(false);
        expect(game.lastError).toBe('あなたの手番ではありません');
        expect(game.applyCommand(game.current, { type: 'move', e: 0 })).toBe(false);
        expect(game.applyCommand(game.current, { type: 'line', e: 999 })).toBe(false);
        expect(game.applyCommand(game.current, null)).toBe(false);
        expect(JSON.stringify(game.state)).toBe(before);
        expect(game.applyCommand(game.current, { type: 'line', e: 0, junk: 'x'.repeat(50) })).toBe(true);
        expect(game.commands.at(-1).command).toEqual({ type: 'line', e: 0 });
        expect(game.applyCommand(game.current, { type: 'line', e: 0 })).toBe(false);
        expect(game.lastError).toBe('その線はもう引かれています');
        expect(Object.keys(COMMAND_FIELDS)).toEqual(['line']);
    });

    it('出来事に、四角を取った線が残る', () => {
        const game = new Game(people(2), { seed: 2, size: 3 });
        const cpu = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 2, size: 3 });
        while (!cpu.isOver()) runCpuStep(cpu, cpu.current, PROFILES.easy);
        const takes = cpu.events.filter(e => e.type === 'line' && e.taken.length);
        expect(takes.reduce((n, e) => n + e.taken.length, 0)).toBe(9);
        expect(cpu.events.at(-1)).toMatchObject({ type: 'end', winners: cpu.winners });
        expect(game.events).toEqual([]);
    });
});

describe('記録からの再現', () => {
    it.each([[2, 3, 7], [3, 4, 8], [4, 5, 9]])('%i人・%i×%i：記録から同じゲームを作れる（途中も最後も）', (n, size, seed) => {
        const game = new Game(Array.from({ length: n }, (_, i) => ({ name: `C${i}`, isCPU: true })), { seed, size });
        const profiles = ['easy', 'normal', 'strong', 'normal'];
        let steps = 0;
        while (!game.isOver()) {
            runCpuStep(game, game.current, PROFILES[profiles[game.current]]);
            if (++steps === 7) {
                const mid = Game.replay(game.players, game.options, game.commands);
                expect(JSON.stringify(mid.state)).toBe(JSON.stringify(game.state));
            }
        }
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(JSON.stringify(again.state)).toBe(JSON.stringify(game.state));
        expect(again.winners).toEqual(game.winners);
        expect(again.first).toBe(game.first);
    });

    it('食い違う記録は、再現できずに投げる', () => {
        const game = new Game(people(2), { seed: 1 });
        const other = 1 - game.first;
        expect(() => Game.replay(game.players, game.options, [{ playerId: other, command: { type: 'line', e: 0 } }])).toThrow();
    });
});

describe('ビュー', () => {
    it('全員に同じ盤を見せ、ビューから状態を作り直せる', () => {
        const game = new Game(people(3), { seed: 5, size: 3 });
        game.applyCommand(game.current, { type: 'line', e: 4 });
        const v0 = createGameView(game, 0);
        const v2 = createGameView(game, 2);
        expect({ ...v0, seat: null }).toEqual({ ...v2, seat: null });
        expect(createGameView(game, null).seat).toBe(null);
        expect(v0.edges[4]).toBe(game.first);
        const s = stateFromView(v0);
        expect(s.edges).toEqual(game.state.edges);
        expect(s.sides).toEqual(game.state.sides);
        expect(s.current).toBe(game.state.current);
        // 前に見た出来事は省ける
        expect(createGameView(game, 0, { since: game.eventSeq }).events).toEqual([]);
    });
});
