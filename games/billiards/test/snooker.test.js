import { describe, it, expect } from 'vitest';
import Game, { rackSnooker, judgeSnooker, snookerTargets, snookerSpot, SNOOKER_SPOTS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, suggest, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = [{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }];
const shot = (firstContact, potted) => ({ firstContact, potted });

describe('スヌーカーの色玉の置き場所', () => {
    it('桃は青と奥のクッションの中間。ふさがっていれば、空いている点の高い場所へ', () => {
        expect(SNOOKER_SPOTS[11].y).toBe(SNOOKER_SPOTS[10].y / 2);
        const balls = rackSnooker();
        balls[7].out = true;
        expect(snookerSpot(balls, 7)).toEqual(SNOOKER_SPOTS[7]);
        balls[1] = { id: 1, ...SNOOKER_SPOTS[7], out: false };
        balls[12].out = true;
        expect(snookerSpot(balls, 7)).toEqual(SNOOKER_SPOTS[12]);
    });
});

describe('小型スヌーカー', () => {
    it('赤と色玉を交互に狙い、赤がなくなったら黄から順', () => {
        const balls = rackSnooker();
        expect(snookerTargets(balls, false)).toEqual([1, 2, 3, 4, 5, 6]);
        expect(judgeSnooker(balls, false, shot(1, [1, 2]))).toMatchObject({ foul: null, points: 2, onColour: true, keep: true });
        expect(judgeSnooker(balls, true, shot(12, [12]))).toMatchObject({ points: 7, respot: [12], onColour: false });
        for (let id = 1; id <= 6; id++) balls[id].out = true;
        expect(snookerTargets(balls, false)).toEqual([7]);
        expect(judgeSnooker(balls, false, shot(7, [7]))).toMatchObject({ points: 2, respot: [] });
    });

    it('ファウルは相手に4点以上で、落ちた色玉は戻す', () => {
        const balls = rackSnooker();
        expect(judgeSnooker(balls, false, shot(null, []))).toMatchObject({ foul: 'miss', penalty: 4 });
        expect(judgeSnooker(balls, false, shot(11, []))).toMatchObject({ foul: 'wrong', penalty: 6 });
        expect(judgeSnooker(balls, false, shot(1, [1, 12]))).toMatchObject({ foul: 'pot', penalty: 7, respot: [12] });
    });

    it('CPU どうしが最後まで打てて、記録から再現できる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game(players, { seed: 4, variant: 'snooker' });
            for (let i = 0; i < 120 && !game.isOver(); i++) expect(runCpuStep(game, PROFILES[level])).toBe(true);
            expect(game.isOver()).toBe(true);
            const { options, commands } = game.persist();
            expect(Game.replay(players, options, commands).state).toEqual(game.state);
        }
    });

    it('ヒントとビューと部屋の設定が使える', () => {
        const game = new Game(players, { seed: 4, variant: 'snooker' });
        const command = suggest(game, game.current);
        expect(game.applyCommand(game.current, command)).toBe(true);
        const view = createGameView(game, null);
        expect(view.variant).toBe('snooker');
        expect(view.players[0].score).toBeGreaterThanOrEqual(0);
        expect(definition.settings.validate({ variant: 'snooker' }, definition.settings.defaults()).variant).toBe('snooker');
    });
});
