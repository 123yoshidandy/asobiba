import { describe, it, expect } from 'vitest';
import Game, { rackEight, judgeEight, eightTargets, groupOf } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuSeat, PROFILES, suggest } from '../public/js/cpu-player.js';
import { canPlaceCue, R } from '../public/js/physics.js';
import { createRandom } from '../public/js/random.js';
import definition from '../server/src/game-definition.js';

const players = [{ name: 'あ', isCPU: true }, { name: 'い', isCPU: true }];
// id の球だけを落とした状態の盤
const table = (out = []) => rackEight(createRandom(1)).map(b => ({ ...b, out: out.includes(b.id) }));
const shot = (potted, firstContact) => ({ potted, firstContact });

describe('エイトボール', () => {
    it('ラックは15球。真ん中が8番、後ろの両端は無地としまが1つずつで、重ならない', () => {
        for (const seed of [1, 2, 3, 99]) {
            const balls = rackEight(createRandom(seed));
            expect(balls).toHaveLength(16);
            const rack = balls.slice(1).sort((a, b) => b.y - a.y || a.x - b.x);
            expect(rack[4].id).toBe(8);
            expect([groupOf(rack[10].id), groupOf(rack[14].id)].sort()).toEqual(['solid', 'stripe']);
            for (const a of rack) for (const b of rack) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(2 * R);
        }
    });

    it('組が未定のうちは8番以外が的。最初に落とした球の組が自分の組', () => {
        expect(eightTargets(table(), null)).toHaveLength(14);
        expect(judgeEight(table(), null, false, shot([10, 2], 10))).toMatchObject({ foul: null, assign: 'stripe', keep: true, outcome: null });
        expect(judgeEight(table(), null, false, shot([], 8)).foul).toBe('wrong');
        expect(judgeEight(table(), 'solid', false, shot([9], 9)).foul).toBe('wrong');
        expect(judgeEight(table(), 'solid', false, shot([9], 1))).toMatchObject({ foul: null, keep: false });
        expect(judgeEight(table(), null, false, shot([3, 0], 3))).toMatchObject({ foul: 'scratch', assign: null });
    });

    it('8番：全部落としてからなら勝ち。先に落とす・最後の球と同時・手球も一緒なら負け。ブレイクは台に戻す', () => {
        const cleared = table([1, 2, 3, 4, 5, 6, 7]);
        expect(eightTargets(cleared, 'solid')).toEqual([8]);
        expect(judgeEight(cleared, 'solid', false, shot([8], 8)).outcome).toBe('win');
        expect(judgeEight(cleared, 'solid', false, shot([8, 0], 8)).outcome).toBe('loss');
        expect(judgeEight(table(), 'solid', false, shot([8], 1)).outcome).toBe('loss');
        expect(judgeEight(table([1, 2, 3, 4, 5, 6]), 'solid', false, shot([7, 8], 7)).outcome).toBe('loss');
        expect(judgeEight(table(), null, true, shot([8], 1))).toMatchObject({ respot: true, outcome: null });
    });

    it('CPU 同士の対戦が最後まで進み、記録から同じ盤面になる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game(players, { seed: 5, variant: 'eight' });
            game.recordTracks = false;
            for (let n = 0; n < 600 && !game.isOver(); n++) {
                expect(runCpuStep(game, PROFILES[level], cpuSeat(game))).toBe(true);
                if (game.state.inHand && !game.state.balls[0].out) expect(game.placement).toBe('free');
            }
            expect(game.isOver()).toBe(true);
            const again = Game.replay(game.players, game.options, game.commands);
            expect(again.state).toEqual(game.state);
        }
    });

    it('ヒントは打てる手を返し、ビューに組と残りの球が出る。置ける所に手球を置く', () => {
        const game = new Game(players, { seed: 8, variant: 'eight' });
        const command = suggest(game, game.state.current);
        expect(canPlaceCue(game.state.balls, command.cue.x, command.cue.y, { kitchen: true })).toBe(true);
        const view = createGameView(game, 0);
        expect([view.variant, view.lowest]).toEqual(['eight', null]);
        expect(view.targets).toHaveLength(14);
        expect(view.players[0].group).toBeNull();
    });

    it('部屋の設定がなければナインボール。ナインボールの記録の形は変えない', () => {
        const nine = definition.create({ players, random: createRandom(5), settings: { level: 'normal' } });
        expect(nine.variant).toBe('nine');
        expect(Object.keys(nine.persist().options)).toEqual(['seed']);
        const settings = definition.settings.validate({ variant: 'eight' }, definition.settings.defaults());
        const eight = definition.create({ players, random: createRandom(5), settings });
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(eight))));
        expect(restored.variant).toBe('eight');
        expect(restored.state.balls).toHaveLength(16);
    });
});
