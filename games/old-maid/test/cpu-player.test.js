import { describe, it, expect } from 'vitest';
import Game, { JOKER } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { normalizeLevel, LEVELS, PROFILES, chooseCpuCommand, decideDraw, decideArrange, drawValues, isHot, cpuActors, runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, makeGame, setup, draw } from './helpers.js';

describe('強さ', () => {
    it('3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(['easy', 'practice', 'normal', 'hard', 'expert', 'strong', 'x', undefined].map(normalizeLevel))
            .toEqual(['easy', 'easy', 'normal', 'strong', 'strong', 'strong', 'normal', 'normal']);
    });

    it('やさしい < ふつう < つよい（負けの割合で比べる）', () => {
        const games = 1200;
        const strong = runMatches({ games, profiles: ['strong', 'normal', 'normal', 'normal'] });
        const normal = runMatches({ games, profiles: ['normal', 'easy', 'easy', 'easy'] });
        expect(strong.stuck + normal.stuck).toBe(0);
        // 公平なら 25%。つよいは、ふつう3人より負けにくい。ふつうは、やさしい3人より負けにくい
        expect(strong.losses[0] / games).toBeLessThan(0.22);
        expect(normal.losses[0] / games).toBeLessThan(0.14);
        const easyDuel = runMatches({ games, profiles: ['normal', 'easy'] });
        expect(easyDuel.losses[0] / games).toBeLessThan(0.3);
        const duel = runMatches({ games, profiles: ['strong', 'normal'] });
        expect(duel.losses[0] / games).toBeLessThan(0.46);
    });
});

describe('CPU の決め方', () => {
    it('同じ局面では同じ手を選び、ゲームの状態を変えない', () => {
        const game = new Game(players(4, true), { seed: 9 });
        const before = JSON.stringify(game.persist());
        const a = chooseCpuCommand(game, game.turn, PROFILES.strong);
        const b = chooseCpuCommand(game, game.turn, PROFILES.strong);
        expect(a).toEqual(b);
        expect(JSON.stringify(game.persist())).toBe(before);
    });

    it('つよい：場所を追えているババは引かず、そろう札を引く', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['2S', JOKER, '9H'], ['4S', '5S'], ['6S', '7S']], turn: 1 });
        draw(game, 1); // 席1が席0からババを引く。席0は、ババが席1の右端にあると知っている
        draw(game, 0); // 席2が席1から 4S を引く
        draw(game, 0); // 席0が席2から 6S を引く
        // 席1の番：席0から引く。次に席2が席1から引く……と進めて、席0が席1から引く番まで回す代わりに、手で組む
        setup(game, { hands: [['2S', '9H'], ['5S', '9D', JOKER], ['6S', '7S']], turn: 2 });
        game.known[2][1] = [null, '9D', JOKER];
        game.players[2].hand = ['6S', '9C'];
        const view = createGameView(game, 2);
        const values = drawValues(view, PROFILES.strong);
        expect(values[1]).toBeGreaterThan(values[0]);
        expect(values[2]).toBeLessThan(values[0]);
        for (let seed = 1; seed <= 20; seed++) expect(decideDraw(view, createRandom(seed), PROFILES.strong)).toBe(1);
    });

    it('ふつう：追えているババを、たいてい避ける', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['2S', '9H'], ['5S', JOKER], ['6S', '7S']], turn: 2 });
        game.known[2][1] = [null, JOKER];
        const view = createGameView(game, 2);
        let joker = 0;
        for (let seed = 1; seed <= 200; seed++) if (decideDraw(view, createRandom(seed), PROFILES.normal, 3) === 1) joker++;
        expect(joker).toBeLessThan(60);
    });

    it('つよい：ババを、次に引く人がよく引く区分に置く', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['2S', '3S', '4S', '5S', '6S', JOKER], ['7S', '8S'], ['9S', 'TS']], turn: 2 });
        game.habits[1] = { buckets: [1, 0, 7], offered: 0, taken: 0 }; // 席1は右をよく引く
        const view = createGameView(game, 0);
        for (let seed = 1; seed <= 30; seed++) {
            const { order } = decideArrange(view, createRandom(seed), PROFILES.strong);
            const at = order.map(i => view.hand[i]).indexOf(JOKER);
            expect(at).toBeGreaterThanOrEqual(4);
            expect([...order].sort()).toEqual([0, 1, 2, 3, 4, 5]);
        }
    });

    it('やさしい：ほとんど並べ替えない', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['2S', '3S', '4S', '5S', '6S', JOKER], ['7S', '8S'], ['9S', 'TS']], turn: 2 });
        const view = createGameView(game, 0);
        let kept = 0;
        for (let seed = 1; seed <= 100; seed++) if (decideArrange(view, createRandom(seed), PROFILES.easy).order.every((v, i) => v === i)) kept++;
        expect(kept).toBeGreaterThan(80);
    });

    it('ジジ抜き：同じ数字の組が1組だけ捨てられた札を、あやしいとみる', () => {
        const view = { mode: 'jiji', discards: [['8S', '8H'], ['3S', '3H'], ['3D', '3C']] };
        expect(isHot('8D', view)).toBe(true);
        expect(isHot('5D', view)).toBe(false);
        expect(isHot('3D', view)).toBe(false);
        expect(isHot(JOKER, { mode: 'baba', discards: [] })).toBe(true);
    });

    it('人の番では止まり、手番の CPU は引いてから並べ方を決める', () => {
        const game = new Game([{ name: 'A', isCPU: false }, { name: 'B', isCPU: true }, { name: 'C', isCPU: true }], { seed: 4 });
        for (let i = 0; i < 200 && cpuActors(game).length > 0; i++) runCpuStep(game, cpuActors(game)[0]);
        expect(game.isOver() || game.turn === 0).toBe(true);
        expect(game.dirty[1] || game.dirty[2]).toBe(false);
    });
});
