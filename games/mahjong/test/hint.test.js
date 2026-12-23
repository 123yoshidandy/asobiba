import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep, cpuActors, normalizeLevel } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { makeGame, players, snapshot } from './helpers.js';

describe('ヒント（おすすめの手）', () => {
    it.each([1, 2])('全員がおすすめの手だけを打っても、手が通って最後まで進む（シード %i）', (seed) => {
        const game = makeGame(seed);
        let steps = 0;
        while (!game.isOver() && steps++ < 40000) {
            const seat = game.actors()[0];
            const before = snapshot(game);
            const command = suggest(game, seat);
            expect(snapshot(game)).toBe(before); // 求めるだけでは状態を変えない
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('操作する番でない人には出さない', () => {
        const game = makeGame(7);
        const other = [0, 1, 2, 3].find(s => !game.actors().includes(s));
        expect(suggest(game, other)).toBe(null);
    });
});

describe('CPU の強さ', () => {
    it('やさしいだけの対局も最後まで進み、強さは記録に残って再現される', () => {
        const game = new Game(players(true), { seed: 3, level: 'easy' });
        let steps = 0;
        while (!game.isOver() && steps++ < 40000) expect(runCpuStep(game, cpuActors(game)[0])).toBe(true);
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(saved.options.level).toBe('easy');
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });

    it('知らない強さは、ふつうにする。旧い id は読み替える', () => {
        expect(new Game(players(true), { seed: 1, level: 'x' }).options.level).toBe('normal');
        expect(new Game(players(true), { seed: 1, level: 'hard' }).options.level).toBe('strong');
        expect(new Game(players(true), { seed: 1, level: 'practice' }).options.level).toBe('easy');
        expect(new Game(players(true), { seed: 1, level: 'strong' }).options.level).toBe('strong');
    });

    it('normalizeLevel：旧い id を読み替える', () => {
        expect(['hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['practice', 'novice', '見習い'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect([undefined, null, 'x', 'random', '__proto__'].map(normalizeLevel)).toEqual(Array(5).fill('normal'));
    });

    it('強さの順：ふつう1 対 やさしい3 で、ふつうが平均順位 1.5 位より上。つよいも最後まで進む', () => {
        const r = runMatches({ games: 24, levels: ['normal', 'easy', 'easy', 'easy'] });
        expect(r.finished).toBe(24);
        expect(r.rankSum[0] / r.finished).toBeLessThan(1.5);
        const s = runMatches({ games: 8, levels: ['strong', 'normal', 'strong', 'easy'] });
        expect(s.finished).toBe(8);
    });

    it('強さの順：つよい1 対 ふつう3 で、つよいの1位が 35% 以上（決まったシードの40対局）', () => {
        const r = runMatches({ games: 40, levels: ['strong', 'normal', 'normal', 'normal'] });
        expect(r.finished).toBe(40);
        expect(r.firsts[0] / r.finished).toBeGreaterThanOrEqual(0.35);
        // 差がなければ 2.5。40対局では誤差が 0.17 ほどあるので、順が逆でないことだけを見る
        expect(r.rankSum[0] / r.finished).toBeLessThan(2.4);
    });
});
