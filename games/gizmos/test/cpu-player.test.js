import { describe, it, expect } from 'vitest';
import Game, { CARDS } from '../public/js/game.js';
import { chooseCpuCommand, runCpuStep, normalizeLevel, PROFILES } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, snapshot, energy, giveBuilt } from './helpers.js';

const cpuPlayers = (n, level) => Array.from({ length: n }, (_, i) => ({ name: `C${i}`, isCPU: true, cpuLevel: level }));

const playOut = (game, limit = 4000) => {
    let steps = 0;
    while (!game.isOver() && steps < limit) {
        expect(runCpuStep(game)).toBe(true);
        steps++;
    }
    return game;
};

describe('CPU', () => {
    it.each([2, 3, 4])('全員 CPU の%i人戦が、20シードとも最後まで進み、記録から再現できる', (n) => {
        for (let seed = 1; seed <= 20; seed++) {
            const level = ['easy', 'normal', 'strong'][seed % 3];
            const game = playOut(new Game(cpuPlayers(n, level), { seed }));
            expect(game.isOver()).toBe(true);
            expect(game.endReason).toBe('gizmos');
            const saved = game.persist();
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        }
    });

    it('同じ場面では同じ手を選ぶ', () => {
        const a = new Game(cpuPlayers(3, 'normal'), { seed: 7 });
        const b = new Game(cpuPlayers(3, 'normal'), { seed: 7 });
        expect(chooseCpuCommand(a)).toEqual(chooseCpuCommand(b));
    });

    it('山札の並びをのぞかない', () => {
        const base = new Game(cpuPlayers(2, 'normal'), { seed: 11 });
        const other = new Game(cpuPlayers(2, 'normal'), { seed: 11 });
        [1, 2, 3].forEach(level => other.decks[level].reverse());
        expect(chooseCpuCommand(other)).toEqual(chooseCpuCommand(base));
    });

    it('連鎖の場面と研究の場面でも手を選べる', () => {
        const game = new Game(players(2, true), { seed: 3, startPlayer: 0 });
        // 保管したら1個取る（黒・レベル1）を持たせ、エネルギーを上限近くにして、選ぶ場面を作る
        giveBuilt(game, 0, 20);
        game.players[0].energy = energy({ red: 4 });
        game.applyCommand(0, { type: 'file', card: game.display[1][0] });
        expect(game.phase).toBe('chain');
        expect(runCpuStep(game)).toBe(true);

        const research = new Game(players(2, true), { seed: 3, startPlayer: 0 });
        research.applyCommand(0, { type: 'research', level: 1 });
        expect(['researchBuild', 'researchFile', 'researchSkip']).toContain(chooseCpuCommand(research).type);
        expect(runCpuStep(research)).toBe(true);
        expect(research.phase).not.toBe('research');
    });

    it('建てられるギズモが一杯でも、手を返す', () => {
        const game = new Game(cpuPlayers(2, 'normal'), { seed: 5, startPlayer: 0 });
        game.players[0].energy = energy({ red: 2, yellow: 1, blue: 1, black: 1 });
        const command = chooseCpuCommand(game);
        expect(command).toBeTruthy();
        expect(game.applyCommand(0, command)).toBe(true);
    });

    it('古い名前は3段階に読み替え、知らない名前はふつうにする', () => {
        for (const old of ['easy', 'practice', 'novice', '見習い']) expect(normalizeLevel(old)).toBe('easy');
        for (const old of ['strong', 'hard', 'expert', 'master']) expect(normalizeLevel(old)).toBe('strong');
        for (const other of ['normal', undefined, null, 'random', 'zzz']) expect(normalizeLevel(other)).toBe('normal');
    });

    it('やさしい < ふつう < つよい（シード固定の勝率）', () => {
        const a = runMatches({ games: 100, count: 2, profiles: ['easy', 'normal'] });
        expect(a.stuck).toBe(0);
        expect(a.finished).toBe(100);
        expect(a.wins[1] / a.finished).toBeGreaterThan(0.9);
        const b = runMatches({ games: 200, count: 2, profiles: ['strong', 'normal'] });
        expect(b.stuck).toBe(0);
        expect(b.wins[0] / b.finished).toBeGreaterThan(0.55);
    });

    it('旧名（hard・practice）の席も最後まで進む', () => {
        ['hard', 'practice'].forEach((level, i) => {
            const game = playOut(new Game(cpuPlayers(2, level), { seed: 40 + i }));
            expect(game.isOver()).toBe(true);
        });
    });

    it('強さの設定がそろっている', () => {
        expect(Object.keys(PROFILES)).toEqual(['easy', 'normal', 'strong']);
        expect(CARDS.length).toBe(112);
    });
});

describe('3人・4人のつよい', () => {
    for (const [count, least] of [[3, 0.56], [4, 0.45]]) {
        it(`${count}人：つよい1人は、人数ごとの重みで、ふつうに大きく勝ち越す`, () => {
            const profiles = ['strong', ...Array(count - 1).fill('normal')];
            const result = runMatches({ games: 300, count, profiles });
            expect(result.stuck).toBe(0);
            expect(result.wins[0] / result.finished).toBeGreaterThan(least);
        });
    }
});
