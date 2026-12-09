import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { suggest, suggestFromView, basicStrategy, runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { makeGame, dealWith } from './helpers.js';

describe('ヒント（基本戦略ではこの手）', () => {
    it('いま操作できる席に、受け付けられる手を返す。状態は変えない', () => {
        const game = makeGame(31, { rounds: 10 }, 3);
        for (let i = 0; i < 60 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = JSON.stringify(game.persist());
            const command = suggest(game, seat);
            expect(JSON.stringify(game.persist())).toBe(before);
            expect(command).not.toBe(null);
            expect(game.applyCommand(seat, command)).toBe(true);
        }
    });

    it('操作できない席・終わったゲーム・観戦者には返さない', () => {
        const game = makeGame(32, {}, 2);
        game.applyCommand(0, { type: 'bet', amount: 50 });
        expect(suggest(game, 0)).toBe(null);
        expect(suggestFromView(createGameView(game, null))).toBe(null);
        game.players.forEach(p => { p.isCPU = true; });
        while (!game.isOver()) runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
        expect(suggest(game, 0)).toBe(null);
    });

    it('ビューだけから同じ手を返す（オンライン対戦でも使える）', () => {
        const game = makeGame(33, {}, 2);
        game.applyCommand(0, { type: 'bet', amount: 50 });
        game.applyCommand(1, { type: 'bet', amount: 50 });
        const seat = game.actors()[0];
        expect(suggestFromView(createGameView(game, seat))).toEqual(suggest(game, seat));
    });

    it('ベットは、手持ちの5%ほどを、範囲の中でおすすめする', () => {
        const game = makeGame(34, {}, 1);
        expect(suggest(game, 0)).toEqual({ type: 'bet', amount: 50 });
        const poor = makeGame(34, { startChips: 30 }, 1);
        expect(suggest(poor, 0).amount).toBe(10);
    });

    it('基本戦略の表どおりの手を返す', () => {
        const cases = [
            [['TS', '6H'], '9', 'hit'], [['TS', '6H'], '6', 'stand'], [['5S', '6H'], '7', 'double'], [['5S', '5H'], '9', 'double'],
            [['TS', '2H'], '3', 'hit'], [['TS', '2H'], '4', 'stand'], [['AS', '7H'], '9', 'hit'], [['AS', '7H'], '6', 'double'], [['AS', '7H'], '7', 'stand'],
            [['AS', '6H'], '5', 'double'], [['8S', '8H'], 'T', 'split'], [['TS', 'KH'], '5', 'stand'], [['9S', '9H'], '7', 'stand'], [['9S', '9H'], '6', 'split'],
            [['AS', 'AH'], 'T', 'split'], [['2S', '2H'], '8', 'hit'], [['6S', '6H'], '2', 'split'], [['4S', '4H'], '5', 'split']
        ];
        for (const [cards, rank, move] of cases) {
            expect(basicStrategy({ cards, up: `${rank}H`, canDouble: true, canSplit: true }), `${cards} vs ${rank}`).toBe(move);
        }
    });

    it('ダブル・スプリットができないときは、ヒットかスタンドにする', () => {
        expect(basicStrategy({ cards: ['5S', '6H'], up: '7H', canDouble: false })).toBe('hit');
        expect(basicStrategy({ cards: ['AS', '7H'], up: '6H', canDouble: false })).toBe('stand');
        expect(basicStrategy({ cards: ['8S', '8H'], up: '6H', canDouble: true, canSplit: false })).toBe('stand');
    });

    it('実際の配りで、ダブルをおすすめされたら、できる', () => {
        const game = makeGame(1, {}, 1);
        dealWith(game, ['5S', '6H', '6S', 'TH', '9D'], 100);
        const command = suggest(game, 0);
        expect(command).toEqual({ type: 'double' });
        expect(game.applyCommand(0, command)).toBe(true);
    });
});
