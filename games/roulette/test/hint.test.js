import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { suggest, suggestFromView, hintText, runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { totalOf } from '../public/js/game.js';
import { makeGame } from './helpers.js';

describe('ヒント（賭け方のおすすめ）', () => {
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
        game.applyCommand(0, { type: 'bet', bets: [] });
        expect(suggest(game, 0)).toBe(null);
        expect(suggestFromView(createGameView(game, null))).toBe(null);
        game.players.forEach(p => { p.isCPU = true; });
        while (!game.isOver()) runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
        expect(suggest(game, 0)).toBe(null);
    });

    it('ビューだけから、同じ答えを返す（オンライン対戦でも使える）。同じラウンドなら、何度聞いても同じ', () => {
        const game = makeGame(33, {}, 2);
        const seat = game.actors()[0];
        const view = createGameView(game, seat);
        expect(suggestFromView(view)).toEqual(suggest(game, seat));
        expect(suggestFromView(view)).toEqual(suggestFromView(createGameView(game, seat)));
    });

    it('CPU の強さの設定に左右されない（ヒントは、つよい CPU と同じ考え方）', () => {
        const a = makeGame(34, { level: 'easy' }, 2);
        const b = makeGame(34, { level: 'strong' }, 2);
        expect(suggest(a, 0)).toEqual(suggest(b, 0));
    });

    it('先頭なら見送りを、追う側の最後のラウンドなら追い越せる額をすすめ、説明も返す', () => {
        const game = makeGame(35, { rounds: 10 }, 2);
        game.players[0].chips = 1400;
        expect(suggest(game, 0)).toEqual({ type: 'bet', bets: [] });
        expect(hintText(createGameView(game, 0), { type: 'bet', bets: [] })).toContain('見送り');
        game.round = 10;
        const command = suggest(game, 1);
        expect(totalOf(command.bets)).toBe(405);
        expect(hintText(createGameView(game, 1), command)).toContain('最後のラウンド');
    });
});
