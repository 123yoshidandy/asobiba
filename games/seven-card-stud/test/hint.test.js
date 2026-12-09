import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { suggest, suggestFromView, adviceFromView, cpuActors, runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

describe('ヒント', () => {
    it('手番の人に、受け付けられる手を返す。状態は変えない', () => {
        for (const count of [2, 3, 5]) {
            const game = makeGame(31, {}, count);
            game.players.forEach(p => { p.isCPU = true; });
            for (let i = 0; i < 120 && !game.isOver(); i++) {
                const seat = game.turn;
                const before = JSON.stringify(game.persist());
                const command = suggest(game, seat);
                expect(JSON.stringify(game.persist())).toBe(before);
                expect(command).not.toBe(null);
                expect(game.applyCommand(seat, command), `${i}: ${game.lastError}`).toBe(true);
            }
        }
    });

    it('いまの手の役と、勝てる見込みを返す。7th では、上位○%も返す', () => {
        const game = makeGame(32, {}, 3);
        const advice = adviceFromView(createGameView(game, game.turn));
        expect(advice.command.type).toMatch(/^(check|bet|call|raise|fold)$/);
        expect(advice.label).toMatch(/^(ハイカード|ワンペア|ツーペア|スリーカード|ストレート|フラッシュ|フルハウス|フォーカード|ストレートフラッシュ|ロイヤルフラッシュ)/);
        expect(advice.equity).toBeGreaterThanOrEqual(0);
        expect(advice.equity).toBeLessThanOrEqual(1);
        expect(advice.top).toBe(null);
        // 7th まで進める
        game.players.forEach(p => { p.isCPU = true; });
        while (game.street < 7 && !game.isOver()) runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
        if (!game.isOver() && game.players[game.turn].inHand) {
            const late = adviceFromView(createGameView(game, game.turn));
            expect(late.top).toBeGreaterThanOrEqual(1);
            expect(late.top).toBeLessThanOrEqual(100);
        }
    });

    it('手番でない人・観戦者・終わったゲームには返さない', () => {
        const game = makeGame(33, {}, 3);
        const other = (game.turn + 1) % 3;
        expect(suggest(game, other)).toBe(null);
        expect(suggestFromView(createGameView(game, other))).toBe(null);
        expect(suggestFromView(createGameView(game, null))).toBe(null);
        game.players.forEach(p => { p.isCPU = true; });
        while (!game.isOver()) runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
        expect(suggest(game, 0)).toBe(null);
    });

    it('ビューだけから同じ手を返す（オンライン対戦でも使える）。CPU の強さの設定には左右されない', () => {
        const game = makeGame(34, {}, 4);
        const seat = game.turn;
        expect(suggestFromView(createGameView(game, seat))).toEqual(suggest(game, seat));
        const easy = makeGame(34, { level: 'easy' }, 4);
        const strong = makeGame(34, { level: 'strong' }, 4);
        expect(suggest(easy, easy.turn)).toEqual(suggest(strong, strong.turn));
    });
});
