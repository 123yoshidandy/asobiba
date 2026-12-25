import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import definition from '../server/src/game-definition.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, suggest } from '../public/js/cpu-player.js';
import { resultOf } from '../public/js/engine.js';
import { CENTER, initialBoard, ptOf } from '../public/js/rules.js';
import { players, place } from './helpers.js';

const three = (cpu = [false, false], level) => new Game(players(cpu, level), { three: true });

describe('駒3個の遊び方（タパタン）', () => {
    it('先手の最初の1手は中央に置けない。2手目からは置ける', () => {
        const game = three();
        expect(game.legal().places).toHaveLength(8);
        expect(game.legal().places).not.toContain(CENTER);
        expect(place(game, 0, '5')).toBe(false);
        expect(game.commands).toEqual([]);
        expect(place(game, 0, '1')).toBe(true);
        expect(place(game, 1, '5')).toBe(true);
    });

    it('各自3個を置き終えたら、動かす段階になる', () => {
        const game = three();
        ['1', '2', '3', '5', '8', '7'].forEach((name, i) => expect(place(game, i % 2, name), name).toBe(true));
        expect(game.phase).toBe('move');
        expect(game.countsOf(0)).toEqual({ on: 3, hand: 0, total: 3 });
    });

    it('完全に読むと引き分け（4個は先手の勝ち）', () => {
        expect(resultOf(initialBoard(), 1, true).v).toBe(0);
        expect(resultOf(initialBoard(), 1).v).toBe(1);
    });

    it('CPU どうしの対局が、どの強さでも終わり、記録から再現できる', () => {
        ['easy', 'normal', 'strong'].forEach(level => {
            const game = three([true, true], level);
            let steps = 0;
            while (!game.isOver() && steps++ < 600) expect(runCpuStep(game)).toBe(true);
            expect(game.isOver(), level).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(saved.options.three).toBe(true);
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect([again.winner, again.reason, again.board]).toEqual([game.winner, game.reason, game.board]);
        });
    });

    it('ヒントは打てる手。ビューには three が入り、4個の対局には入らない', () => {
        const game = three();
        const hint = suggest(game, 0);
        expect(hint.to).not.toBe(ptOf('5'));
        expect(createGameView(game, 0).three).toBe(true);
        expect('three' in createGameView(new Game(players([false, false])), 0)).toBe(false);
    });

    it('部屋の設定：駒の数は 4 か 3。設定のない古い部屋は4個', () => {
        const make = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings, firstSeat: 0 });
        expect(make({ pieces: '3' }).three).toBe(true);
        expect(make({ pieces: '4' }).three).toBe(false);
        expect(make({}).three).toBe(false);
        expect(definition.settings.defaults().pieces).toBe('4');
        expect(definition.settings.validate({ pieces: '9' }, { pieces: '3' }).pieces).toBe('4');
    });
});
