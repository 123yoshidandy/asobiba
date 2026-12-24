import { describe, it, expect } from 'vitest';
import Game, { TILES, STAR, tilePoints, sumOf, pointsOf } from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame, players, snapshot } from './helpers.js';

// 振ったあとの局面を作る
function rig(game, { kept = [], rolled = null, stacks = [] } = {}) {
    game.kept = [...kept];
    if (rolled) Object.assign(game, { rolled: [...rolled], phase: 'pick' });
    stacks.forEach((stack, seat) => {
        game.players[seat].stack = [...stack];
        game.center = game.center.filter(t => !stack.includes(t));
    });
}

describe('ルール', () => {
    it('タイルは21〜36の16枚。点は4枚ごとに1〜4点', () => {
        expect(TILES).toHaveLength(16);
        expect([21, 24, 25, 29, 33, 36].map(tilePoints)).toEqual([1, 1, 2, 3, 4, 4]);
        expect(sumOf([1, 5, STAR])).toBe(11);
    });

    it('2〜6人', () => {
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(7))).toThrow();
    });

    it('選んだ目のサイコロは全部取り置く。同じ目は2度選べない', () => {
        const game = makeGame();
        rig(game, { rolled: [2, 3, 3, 5, 5, 5, STAR, STAR] });
        expect(game.applyCommand(0, { type: 'keep', face: 5 })).toBe(true);
        expect(game.kept).toEqual([5, 5, 5]);
        rig(game, { kept: game.kept, rolled: [2, 3, 5, 5, STAR] });
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'keep', face: 5 })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('星がないと取れない。星があれば、合計以下でいちばん大きいタイルを取る', () => {
        const game = makeGame();
        rig(game, { kept: [5, 5, 5, 5, 5] });
        expect(game.takable()).toBe(null);
        rig(game, { kept: [STAR, STAR, 5, 5, 3] });
        game.center = [21, 22, 25];
        expect(game.takable()).toBe(22);
        expect(game.applyCommand(0, { type: 'take' })).toBe(true);
        expect(game.players[0].stack).toEqual([22]);
        expect(game.turn).toBe(1);
        expect(game.kept).toEqual([]);
    });

    it('合計が、ほかの人のいちばん上とちょうど同じなら奪える', () => {
        const game = makeGame();
        rig(game, { kept: [STAR, STAR, 5, 5, 3], stacks: [[], [30, 23]] });
        expect(game.stealable()).toEqual([1]);
        expect(game.applyCommand(0, { type: 'steal', from: 2 })).toBe(false);
        expect(game.applyCommand(0, { type: 'steal', from: 1 })).toBe(true);
        expect(game.players[0].stack).toEqual([23]);
        expect(game.players[1].stack).toEqual([30]);
    });

    it('失敗すると、一番上を返して、場の一番大きいタイルが裏返る', () => {
        const game = makeGame();
        rig(game, { kept: [3], rolled: [3], stacks: [[23]] });
        game.bust();
        expect(game.players[0].stack).toEqual([]);
        expect(game.center).toContain(23);
        expect(game.removed).toEqual([36]);
        expect(game.turn).toBe(1);
    });

    it('返したタイルがいちばん大きいときは、裏返さない。タイルがなくても裏返る', () => {
        const game = makeGame();
        rig(game, { stacks: [[36]] });
        game.bust();
        expect(game.removed).toEqual([]);
        expect(game.center).toContain(36);
        game.bust();
        expect(game.removed).toEqual([36]);
    });

    it('サイコロを使い切って届かなければ、失敗になる', () => {
        const game = makeGame();
        rig(game, { kept: [1, 1, 1, 1, 1, 1, 1], rolled: [2] });
        expect(game.applyCommand(0, { type: 'keep', face: 2 })).toBe(true);
        expect(game.turn).toBe(1);
        expect(game.last.kind).toBe('bust');
    });

    it('場がなくなったら終わり。同点は、大きい数のタイルを持つ人', () => {
        const game = makeGame(1, 2);
        rig(game, { kept: [STAR, STAR, 5, 5, 1], stacks: [[24], [23, 22]] });
        game.center = [21];
        game.applyCommand(0, { type: 'take' });
        expect(game.isOver()).toBe(true);
        expect(pointsOf(game.players[0].stack)).toBe(2);
        expect(pointsOf(game.players[1].stack)).toBe(2);
        expect(game.winners).toEqual([0]);
        expect(game.applyCommand(1, { type: 'roll' })).toBe(false);
    });

    it('番でない人の操作と、知らない操作は断る', () => {
        const game = makeGame();
        const before = snapshot(game);
        expect(game.applyCommand(1, { type: 'roll' })).toBe(false);
        expect(game.applyCommand(0, { type: 'take' })).toBe(false);
        expect(game.applyCommand(0, { type: 'proxy' })).toBe(false);
        expect(game.applyCommand(0, { type: 'keep', face: 1 })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });
});

describe('記録からの再現', () => {
    it.each([2, 4, 6])('%i人：記録から同じ局面になる', (count) => {
        const game = new Game(players(count), { seed: 77 });
        for (let i = 0; i < 5000 && !game.isOver(); i++) {
            expect(game.applyCommand(game.turn, suggest(game, game.turn)), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });
});
