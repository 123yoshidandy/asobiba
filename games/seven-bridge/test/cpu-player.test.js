import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import {
    chooseCpuCommand, runCpuStep, cpuActors, bestPartition, leftoverAfterLaying, normalizeLevel, linkScore, LEVELS, PROFILES
} from '../public/js/cpu-player.js';
import { players, makeGame, setup, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const playOut = (game, profile) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 20000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};

describe('CPU', () => {
    it('全員 CPU の試合が、どの強さ・人数でも最後まで進み、記録から再現できる', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong, PROFILES.random]) {
            for (let seed = 1; seed <= 8; seed++) {
                const game = playOut(new Game(players(3 + seed % 3, true), { seed }), profile);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    it('ほかの人の手札・山札の並びで、手を変えない（のぞかない）', () => {
        const a = new Game(players(4, true), { seed: 7 });
        const b = new Game(players(4, true), { seed: 7 });
        // 0 番以外の手札と山札を入れ替える
        [b.players[1].hand, b.players[2].hand] = [b.players[2].hand, b.players[1].hand];
        b.stock = [...b.stock].reverse();
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, 0, profile)).toEqual(chooseCpuCommand(b, 0, profile));
    });

    it('手札を、重ならない組に分けて、出せる札が最も多くなる組み合わせを選ぶ', () => {
        const best = bestPartition(['3S', '4S', '5S', '7H', '7D', '7C', '9C', 'KD']);
        expect(best.melds.map(m => m.join(' ')).sort()).toEqual(['3S 4S 5S', '7H 7D 7C'].sort());
        expect(bestPartition(['3S', '9H', 'KD']).melds).toEqual([]);
        // 取った札を使う組を優先する
        const must = bestPartition(['5S', '6S', '7S', '7H', '7D', '7C'], { must: '7C' });
        expect(must.melds.some(m => m.includes('7C'))).toBe(true);
    });

    it('上がれる形かを数える：組と付け札で出し、残りが1枚以下なら上がれる', () => {
        expect(leftoverAfterLaying(['4S', '4H', '4D', 'KC'], [])).toBe(1);
        expect(leftoverAfterLaying(['4S', '4H', '9D', 'KC'], [])).toBe(4);
        const melds = [{ id: 'a', owner: 0, type: 'run', suit: 'D', low: 4, high: 6, cards: ['4D', '5D', '6D'] }];
        expect(leftoverAfterLaying(['7D', '8D', '2C'], melds)).toBe(1);
    });

    it('2枚のつながり：同じ数字・同じマークで続く札。A は K の次にもなる', () => {
        expect(linkScore('7S', '7H')).toBe(3);
        expect(linkScore('7S', '8S')).toBe(3);
        expect(linkScore('7S', '9S')).toBe(1.5);
        expect(linkScore('7S', '8H')).toBe(0);
        expect(linkScore('AS', 'KS')).toBe(3);
        expect(linkScore('AS', '2S')).toBe(3);
        expect(linkScore('AS', 'QS')).toBe(1.5);
        expect(linkScore('JO1', '8S')).toBe(0);
    });

    it('つよい：場のジョーカーを、本物の札で入れ替える。ふつうはしない', () => {
        const game = makeGame(3);
        setup(game, { hands: [['6C', '9H', 'KD', '2S', '3D', '8S', 'QH'], [], [], []], melds: [{ cards: ['5C', 'JO1', '7C'], owner: 1 }] });
        expect(chooseCpuCommand(game, 0, PROFILES.strong)).toEqual({ type: 'swap', card: '6C', meld: 'm1' });
        expect(chooseCpuCommand(game, 0, PROFILES.normal).type).not.toBe('swap');
    });

    it('つよい：捨て札がすぐ使えるなら取る。やさしいは山札から引く', () => {
        const game = makeGame(3);
        setup(game, { phase: 'draw', hands: [['8H', '8D', '2C', '5S', '6D', 'JC', 'KD'], [], [], []], pile: ['8S'] });
        expect(chooseCpuCommand(game, 0, PROFILES.strong)).toEqual({ type: 'draw', from: 'discard' });
        expect(chooseCpuCommand(game, 0, PROFILES.easy)).toEqual({ type: 'draw', from: 'stock' });
    });

    it('つよい：ジョーカーを温存して、ジョーカーを捨てない', () => {
        const game = makeGame(3);
        // ジョーカーを使えば組が出せるが、上がれもしないので、使わずに別の札を捨てる
        setup(game, { hands: [['5S', '6S', 'JO1', 'KD', '2C', '9H', 'QH', '3D']] });
        const command = chooseCpuCommand(game, 0, PROFILES.strong);
        expect(command.type).toBe('discard');
        expect(command.card).not.toBe('JO1');
        // 上がれるなら、使う
        setup(game, { hands: [['5S', '6S', 'JO1']] });
        expect(chooseCpuCommand(game, 0, PROFILES.strong)).toEqual({ type: 'meld', cards: ['5S', '6S', 'JO1'] });
    });

    it('取った捨て札が捨てられなくならない（使うまで、別の手で前に進む）', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong]) {
            const game = makeGame(3);
            setup(game, { phase: 'draw', hands: [['8H', '8D', '2C', '5S', '6D', 'JC', 'KD'], [], [], []], pile: ['8S'] });
            game.players.forEach(p => { p.isCPU = true; });
            expect(runCpuStep(game, 0, { ...profile, takeDiscard: true })).toBe(true);
            for (let i = 0; i < 6 && game.turn === 0; i++) expect(runCpuStep(game, 0, profile)).toBe(true);
            expect(game.turn).toBe(1);
        }
    });

    it('強さの3段階：古い名前を読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('practice')).toBe('easy');
        expect(normalizeLevel('?')).toBe('normal');
        expect(normalizeLevel(undefined)).toBe('normal');
    });

    it('強さの順（やさしい < ふつう < つよい）が、決まった少ない試合で出る', () => {
        const e = runMatches({ games: 24, profiles: ['normal', 'easy', 'easy'], rounds: 3 });
        expect(e.stuck).toBe(0);
        expect(e.wins[0]).toBeGreaterThan((e.wins[1] + e.wins[2]) / 2 * 3);
        const s = runMatches({ games: 120, profiles: ['strong', 'normal', 'normal', 'normal'], rounds: 3 });
        expect(s.stuck).toBe(0);
        expect(s.scores[0].reduce((a, b) => a + b, 0)).toBeGreaterThan(s.scores[1].reduce((a, b) => a + b, 0));
        expect(s.wins[0]).toBeGreaterThan(s.wins[1] + s.wins[2] + s.wins[3] > 0 ? (s.wins[1] + s.wins[2] + s.wins[3]) / 3 : 0);
    });

    it('ビューから、手札と山札の中身は漏れない', () => {
        const game = makeGame(4);
        const view = createGameView(game, 0);
        expect(JSON.stringify(view)).not.toContain('"stock"');
        expect(view.stockCount).toBe(game.stock.length);
        expect(view.hand).toEqual(game.players[0].hand);
        expect(JSON.stringify(view)).not.toContain(JSON.stringify(game.stock.slice(-1)[0]) + ',"hand"');
    });
});
