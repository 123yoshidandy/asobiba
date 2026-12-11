import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { suggest, suggestFromView, adviceFromView, runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { makeGame, rigged } from './helpers.js';

describe('ヒント（出た札を数えた見込みではこの手）', () => {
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
        expect(suggest(game, 0)).toBe(null);   // 親は子を待つ
        expect(suggestFromView(createGameView(game, null))).toBe(null);
        game.players.forEach(p => { p.isCPU = true; });
        while (!game.isOver()) runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
        expect(suggest(game, 0)).toBe(null);
    });

    it('ビューだけから同じ手を返す（オンライン対戦でも使える）。勝つ見込みを添える', () => {
        const game = makeGame(33, {}, 3);
        const seat = game.actors()[0];
        const view = createGameView(game, seat);
        expect(suggestFromView(view)).toEqual(suggest(game, seat));
        const { win } = adviceFromView(view);
        expect(win.stand).toBeGreaterThanOrEqual(0);
        expect(win.stand).toBeLessThanOrEqual(1);
        expect(win.hit).not.toBe(null);
    });

    it('下1桁が低いときは引き、9 に近いときは勝負をすすめる', () => {
        const low = rigged(['3S', '10S', '4S', '4H', '10H', '4D', '5C']); // 席1：10・10 → 0
        expect(suggest(low, 1)).toEqual({ type: 'hit' });
        const high = rigged(['3S', '6S', '4S', '4H', '2H', '4D', '5C']);  // 席1：6・2 → 8（引けない）
        expect(suggest(high, 1)).toBe(null);
        const seven = rigged(['3S', '3D', '4S', '4H', '4C', '4D', '5C']); // 席1：3・4 → 7
        expect(suggest(seven, 1)).toEqual({ type: 'stand' });
    });

    it('結果の画面では、次へをすすめる', () => {
        const game = makeGame(34, {}, 2);
        game.players.forEach(p => { p.isCPU = true; });
        while (game.phase === 'play') runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
        expect(suggest(game, 0)).toEqual({ type: 'next' });
    });
});
