import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { suggest, suggestFromView, runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { makeGame, solo } from './helpers.js';

describe('ヒント（基本戦略ではこの手）', () => {
    it('いま操作できる席に、受け付けられる手を返す。状態は変えない', () => {
        const game = makeGame(31, { rounds: 10 }, 3);
        for (let i = 0; i < 80 && !game.isOver(); i++) {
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
        game.applyCommand(0, { type: 'bet', ante: 50 });
        expect(suggest(game, 0)).toBe(null);
        expect(suggestFromView(createGameView(game, null))).toBe(null);
        game.players.forEach(p => { p.isCPU = true; });
        while (!game.isOver()) runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
        expect(suggest(game, 0)).toBe(null);
    });

    it('ビューだけから同じ手を返す（オンライン対戦でも使える）', () => {
        const game = makeGame(33, {}, 2);
        game.applyCommand(0, { type: 'bet', ante: 50 });
        game.applyCommand(1, { type: 'bet', ante: 50 });
        const seat = game.actors()[0];
        expect(suggestFromView(createGameView(game, seat))).toEqual(suggest(game, seat));
    });

    it('ベットは、手持ちの5%ほどのアンティで、ペアプラスは見送る。範囲の中に収める', () => {
        const game = makeGame(34, {}, 1);
        expect(suggest(game, 0)).toEqual({ type: 'bet', ante: 50, pairPlus: 0 });
        const poor = makeGame(34, { startChips: 30 }, 1);
        expect(suggest(poor, 0)).toEqual({ type: 'bet', ante: 10, pairPlus: 0 });   // 5% が最小に届かなければ、最小
        expect(game.applyCommand(0, suggest(game, 0))).toBe(true);
    });

    it('選ぶときは、Q-6-4 以上ならプレイ、それ未満はフォールド', () => {
        const cases = [[['QS', '6H', '4D'], 'play'], [['QS', '6H', '3D'], 'fold'], [['KS', '2H', '3D'], 'play'], [['JS', '9H', '8D'], 'fold'], [['2S', '2H', '3D'], 'play']];
        for (const [cards, move] of cases) {
            const game = solo(cards, ['QS'.replace('S', 'C'), '9C', '2C']);
            expect(suggest(game, 0), cards.join('')).toEqual({ type: move });
            expect(game.applyCommand(0, suggest(game, 0))).toBe(true);
        }
    });

    it('ヒントは、CPU の強さに左右されない', () => {
        const game = solo(['QS', '9H', '8D'], ['KC', '9C', '2C']);
        expect(suggest(game, 0)).toEqual({ type: 'play' });   // ふつうの CPU（K ハイ以上）ならフォールドする手でも、基本戦略はプレイ
    });
});
