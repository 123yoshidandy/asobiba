import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { PROFILES, LEVELS, normalizeLevel, chooseCpuCommand, runCpuStep, suggest } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { makeGame, setup, snapshot } from './helpers.js';

describe('CPU', () => {
    it('どの強さも、全員 CPU で最後まで進む（止まらない）', () => {
        for (const level of ['easy', 'normal', 'strong', 'random']) {
            const result = runMatches({ games: 6, profiles: [level, level], target: 50 });
            expect(result.stuck, level).toBe(0);
        }
    });

    it('選ぶのは見えている情報だけ：相手の手札と山札を入れ替えても、同じ手を選ぶ', () => {
        const a = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 7 });
        const b = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 7 });
        a.applyCommand(0, { type: 'draw', from: 'discard' });
        b.applyCommand(0, { type: 'draw', from: 'discard' });
        [b.players[1].hand, b.stock] = [b.stock.slice(0, 10), [...b.stock.slice(10), ...b.players[1].hand]];
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, 0, profile)).toEqual(chooseCpuCommand(b, 0, profile));
    });

    it('選ぶだけでは状態を変えない', () => {
        const game = makeGame(4);
        const before = snapshot(game);
        chooseCpuCommand(game, 0, PROFILES.strong);
        suggest(game, 0);
        expect(snapshot(game)).toBe(before);
    });

    it('ふつう・つよい：ノックできるなら（低い点で）ノックする。ジンは必ず', () => {
        const game = makeGame(3);
        setup(game, { hands: [['3S', '4S', '5S', '7H', '7D', '7C', '9C', 'TC', 'JC', 'QC', 'KD']] });
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong]) {
            expect(chooseCpuCommand(game, 0, profile)).toEqual({ type: 'knock', card: 'KD' });
        }
        // デッドウッド 5（3 と 2）：ふつうもつよいも、まだ山札が多いが、7点以下なのでノックする
        setup(game, { hands: [['4S', '5S', '6S', '7H', '7D', '7C', '9C', 'TC', 'JC', '3D', '2H']] });
        expect(chooseCpuCommand(game, 0, PROFILES.normal).type).toBe('knock');
    });

    it('デッドウッドの大きい札から捨てる（ふつう・つよい）。やさしいも、組を崩さない', () => {
        const game = makeGame(3);
        setup(game, { hands: [['3S', '4S', '5S', '7H', '7D', '7C', 'KC', '9H', '2D', '5D', 'AS']] });
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong]) {
            const command = chooseCpuCommand(game, 0, profile);
            expect(command.type).toBe('discard');
            expect(['3S', '4S', '5S', '7H', '7D', '7C']).not.toContain(command.card);
        }
        expect(chooseCpuCommand(game, 0, PROFILES.strong).card).toBe('KC');
    });

    it('つよい：相手が捨て札から取った札と同じ数字は、捨てずに残す', () => {
        const game = makeGame(3);
        // 相手が8Hを取ったと分かっている。8Sは危ない。同じ点の 8D を捨てるより…ここでは 8S と 8C のどちらも点は同じ。危ない 8S を避けて別の札を選ぶ
        setup(game, { hands: [['3S', '4S', '5S', '7H', '7D', '7C', '8S', '9C', 'AD', '2C', 'KH']] });
        game.known[1] = ['8H'];
        const strong = chooseCpuCommand(game, 0, PROFILES.strong);
        expect(strong.card).not.toBe('8S');
    });

    it('つよい：捨て札で大きくデッドウッドが減るなら取る。やさしいは、取れても山札から引くことが多い', () => {
        const game = makeGame(3);
        setup(game, { phase: 'draw', hands: [['8H', '8D', '2C', '5S', '6D', 'JC', 'KD', '3H', 'QS', '9C'], []], pile: ['8S'] });
        expect(chooseCpuCommand(game, 0, PROFILES.strong)).toEqual({ type: 'draw', from: 'discard' });
        expect(chooseCpuCommand(game, 0, PROFILES.normal)).toEqual({ type: 'draw', from: 'discard' });
    });

    it('はじめの上札：役に立たなければパスする', () => {
        const game = makeGame(3);
        setup(game, { phase: 'draw', offer: 1, hands: [['3S', 'KH', '9D', 'QC', '5H', '2C', '8D', 'TS', 'AD', '6H'], []], pile: ['JD'] });
        for (const profile of [PROFILES.normal, PROFILES.strong]) expect(chooseCpuCommand(game, 0, profile)).toEqual({ type: 'pass' });
    });

    it('レイオフ：デッドウッドが減る札だけ足す。やさしいは足さない', () => {
        const game = makeGame(3);
        game.phase = 'layoff';
        game.turn = 1;
        game.show = {
            knocker: 0, gin: false, deadwood: ['2D'], layoffs: [],
            melds: [{ id: 'k1', type: 'run', suit: 'S', low: 3, high: 5, cards: ['3S', '4S', '5S'] }]
        };
        game.players[1].hand = ['6S', '2H', 'KS', 'AC', '5C', '8H', 'TH', 'QD', '4C', '9D'];
        expect(chooseCpuCommand(game, 1, PROFILES.normal)).toEqual({ type: 'layoff', card: '6S', meld: 'k1' });
        expect(chooseCpuCommand(game, 1, PROFILES.easy)).toEqual({ type: 'done' });
        game.players[1].hand = ['2H', 'KS', 'AC', '5C', '8H', 'TH', 'QD', '4C', '9D', 'JH'];
        expect(chooseCpuCommand(game, 1, PROFILES.strong)).toEqual({ type: 'done' });
    });

    it('取った捨て札を捨てようとして止まらない（決めた手が断られても、前に進む）', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong]) {
            const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 9 });
            expect(runCpuStep(game, 0, profile)).toBe(true);
            for (let i = 0; i < 4 && game.turn === 0 && game.phase !== 'end'; i++) expect(runCpuStep(game, 0, profile)).toBe(true);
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
        const e = runMatches({ games: 24, profiles: ['normal', 'easy'], target: 50 });
        expect(e.stuck).toBe(0);
        expect(e.wins[0]).toBeGreaterThan(e.wins[1]);
        const s = runMatches({ games: 80, profiles: ['strong', 'normal'], target: 50 });
        expect(s.stuck).toBe(0);
        expect(s.wins[0]).toBeGreaterThan(s.wins[1]);
    });

    it('ビューから、相手の手札と山札の中身は漏れない', () => {
        const game = makeGame(4);
        const view = createGameView(game, 0);
        expect(JSON.stringify(view)).not.toContain('"stock"');
        expect(view.stockCount).toBe(game.stock.length);
        expect(view.hand).toEqual(game.players[0].hand);
        expect(view.players[1].count).toBe(10);
        expect(JSON.stringify(view)).not.toContain(game.players[1].hand.join('","'));
    });
});
