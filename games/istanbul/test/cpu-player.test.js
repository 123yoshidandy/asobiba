import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, chooseCpuCommand, PROFILES, LEVELS, normalizeLevel } from '../public/js/cpu-player.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { players, snapshot } from './helpers.js';

describe('CPU', () => {
    it('2〜5人・3つの並びで、CPU だけの試合が最後まで進み、記録から同じ結果を再現できる', () => {
        for (let n = 2; n <= 5; n++) {
            ['short', 'order', 'random'].forEach((layout, i) => {
                const profiles = Array.from({ length: n }, (_, k) => (['easy', 'normal', 'strong'][k % 3]));
                const game = playMatch({ profiles, seed: n * 10 + i, layout });
                expect(game.isOver(), `${n}人 ${layout}`).toBe(true);
                expect(Math.max(...game.players.map(p => p.rubies))).toBeGreaterThanOrEqual(game.rubyTarget());
                const saved = JSON.parse(JSON.stringify(game.persist()));
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            });
        }
    });

    it('手を決めても、ゲームの状態（乱数を含む）を変えない', () => {
        const game = new Game(players(3, true), { seed: 9 });
        for (let i = 0; i < 30; i++) {
            const seat = cpuActors(game)[0];
            const before = snapshot(game);
            chooseCpuCommand(game, seat, PROFILES.strong);
            expect(snapshot(game)).toBe(before);
            runCpuStep(game, seat, PROFILES.strong);
        }
    });

    it('強さの順になる（つよい ＞ ふつう ＞ やさしい）', () => {
        const strongVsNormal = runMatches({ games: 12, profiles: ['strong', 'normal'] });
        expect(strongVsNormal.stuck).toBe(0);
        expect(strongVsNormal.wins[0]).toBeGreaterThan(strongVsNormal.wins[1]);
        const normalVsEasy = runMatches({ games: 12, profiles: ['normal', 'easy', 'random'] });
        expect(normalVsEasy.stuck).toBe(0);
        expect(normalVsEasy.wins[0]).toBeGreaterThan(normalVsEasy.wins[1]);
    });

    it('強さは3段階（やさしい・ふつう・つよい）で、旧い id は読み替える', () => {
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(['easy', 'normal', 'strong', 'hard', 'expert', 'practice', 'random', undefined, 'x'].map(normalizeLevel))
            .toEqual(['easy', 'normal', 'strong', 'strong', 'strong', 'easy', 'normal', 'normal', 'normal']);
    });
});
