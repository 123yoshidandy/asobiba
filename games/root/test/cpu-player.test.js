import { describe, it, expect } from 'vitest';
import { runMatches } from '../scripts/cpu-match.mjs';
import { chooseCpuCommand, runCpuStep, cpuActors, normalizeLevel } from '../public/js/cpu-player.js';
import Game from '../public/js/game.js';
import { finishSetup, makeGame, snapshot } from './helpers.js';

const SETS = [
    ['marquise', 'eyrie', 'alliance', 'vagabond'],
    ['marquise', 'eyrie'], ['marquise', 'alliance'], ['marquise', 'vagabond'],
    ['eyrie', 'alliance'], ['eyrie', 'vagabond'], ['alliance', 'vagabond'],
    ['marquise', 'eyrie', 'alliance'], ['eyrie', 'alliance', 'vagabond'], ['marquise', 'alliance', 'vagabond']
];

describe('CPU', () => {
    it.each(SETS.map(s => [s.join('・'), s]))('CPU だけの試合が最後まで進む（%s）', (name, factions) => {
        const r = runMatches({ games: 12, factions, seedBase: 100 });
        expect(r.stuck).toBe(0);
        expect(r.finished).toBe(12);
    });

    it('CPU の判断はゲームの状態を変えない', () => {
        const game = finishSetup(makeGame());
        const before = snapshot(game);
        chooseCpuCommand(game, game.actors()[0]);
        expect(snapshot(game)).toBe(before);
    });
});

describe('CPU の強さ', () => {
    it('やさしいでも最後まで進み、強さは記録に残って同じに再現できる', () => {
        const game = new Game(['marquise', 'eyrie', 'alliance', 'vagabond'].map((faction, i) => ({ name: `P${i}`, faction, isCPU: true })), { seed: 3, level: 'easy' });
        let steps = 0;
        while (!game.isOver() && steps++ < 20000) runCpuStep(game, cpuActors(game)[0]);
        expect(game.isOver()).toBe(true);
        const saved = game.persist();
        expect(saved.options.level).toBe('easy');
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });

    it('旧い強さの id を、やさしい・ふつう・つよいに読み替える', () => {
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['practice', 'novice', '見習い'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy']);
        expect([undefined, null, 'ふしぎ'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal']);
        const players = ['marquise', 'eyrie'].map((faction, i) => ({ name: `P${i}`, faction, isCPU: true }));
        expect(new Game(players, { seed: 1, level: 'hard' }).options.level).toBe('strong');
        expect(new Game(players, { seed: 1, level: 'practice' }).options.level).toBe('easy');
        expect(new Game(players, { seed: 1 }).options.level).toBeUndefined();
    });

    it('やさしい < ふつう：2人の対戦（陣営を入れ替え・固定シード）で、ふつうがやさしいに大きく勝ち越す', () => {
        let normalWins = 0;
        let finished = 0;
        for (const [a, b] of [['marquise', 'eyrie'], ['eyrie', 'marquise'], ['alliance', 'vagabond'], ['vagabond', 'alliance']]) {
            const r = runMatches({ games: 8, factions: [a, b], seedBase: 300, levels: { [a]: 'normal', [b]: 'easy' } });
            expect(r.stuck).toBe(0);
            normalWins += r.wins[a];
            finished += r.finished;
        }
        expect(normalWins / finished).toBeGreaterThan(0.7);
    });

    it('ふつう < つよい：侯爵と鷹の2人の対戦（陣営を入れ替え・固定シード）で、つよいがふつうに6割以上勝つ', () => {
        let strongWins = 0;
        let finished = 0;
        for (const [a, b] of [['marquise', 'eyrie'], ['eyrie', 'marquise']]) {
            const r = runMatches({ games: 30, factions: [a, b], seedBase: 500, levels: { [a]: 'strong', [b]: 'normal' } });
            expect(r.stuck).toBe(0);
            strongWins += r.wins[a];
            finished += r.finished;
        }
        expect(strongWins / finished).toBeGreaterThan(0.6);
    });

    it('放浪者は、鷲の王朝との2人の対戦（固定シード）で、40局のうち6局以上勝つ', () => {
        const r = runMatches({ games: 40, factions: ['eyrie', 'vagabond'], seedBase: 900 });
        expect(r.finished).toBe(40);
        expect(r.wins.vagabond).toBeGreaterThanOrEqual(6);
    });

    it('全員がやさしい・つよいでも、最後まで進む', () => {
        const factions = ['marquise', 'eyrie', 'alliance', 'vagabond'];
        for (const level of ['easy', 'strong']) {
            const r = runMatches({ games: 6, factions, seedBase: 77, levels: Object.fromEntries(factions.map(f => [f, level])) });
            expect(r.stuck, level).toBe(0);
        }
    });
});
