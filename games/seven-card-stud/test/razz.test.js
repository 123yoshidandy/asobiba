import { describe, it, expect } from 'vitest';
import Game, { evaluateLow, bestFive, upLowScore, razzBringInKey } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { adviceFromView, madeStrength } from '../public/js/cpu-player.js';
import { playMatch, runMatches, mean } from '../scripts/cpu-match.mjs';
import definition from '../server/src/game-definition.js';

const cpus = (n) => Array.from({ length: n }, (_, i) => ({ name: `C${i}`, isCPU: true }));
const low = (text) => evaluateLow(text.split(' '));
const better = (a, b) => expect(low(a).score, `${a} > ${b}`).toBeGreaterThan(low(b).score);

describe('ラズの役', () => {
    it('A は低く、ストレートとフラッシュは数えない。ペアなし・低いほうが勝つ', () => {
        expect(low('5S 4S 3S 2S AS').label).toBe('5ロー（5-4-3-2-A）');
        better('5S 4S 3S 2S AS', '6D 4C 3H 2S AH');
        better('8S 7D 6C 5H 4S', '9S 4D 3C 2H AS');
        better('KS QD JC TH 9S', 'AS AD 2C 3H 4S');
        better('AS AD 2C 3H 4S', '2S 2D AC 3H 4S');
        better('KS KD AC 2H 3S', '2S 2D 3C 3H AS');
        better('2S 2D 3C 3H AS', 'AS AD AC 2H 3S');
    });

    it('7枚からいちばん低い5枚を選ぶ。ペアしかなければ、低いペアを選ぶ', () => {
        expect(low('KS KD 8C 6H 4S 2D AC').label).toBe('8ロー（8-6-4-2-A）');
        expect(low('9S 9D 4C 4H AS AD 2C').label).toBe('ワンペア（A）');
        expect(low('KS KD KC KH 2S 2D 2C').name).toBe('フルハウス');
        const best = bestFive('KS KD 8C 6H 4S 2D AC'.split(' '), true);
        expect(best.cards).toEqual(['8C', '6H', '4S', '2D', 'AC']);
        expect(best.ev.score).toBe(low('KS KD 8C 6H 4S 2D AC').score);
    });

    it('ブリング・インはいちばん高い札、4th 以降はいちばん低い表の札', () => {
        expect(razzBringInKey('KS')).toBeGreaterThan(razzBringInKey('KH'));
        expect(razzBringInKey('2C')).toBeGreaterThan(razzBringInKey('AS'));
        expect(upLowScore(['3S', 'AD'])).toBeGreaterThan(upLowScore(['4S', '2D']));
        expect(upLowScore(['KS', 'QD'])).toBeGreaterThan(upLowScore(['AS', 'AD']));
    });
});

describe('ラズの対局', () => {
    it('ブリング・インと最初に動く人が入れかわり、低い手がポットを取る', () => {
        for (let seed = 1; seed <= 20; seed++) {
            const game = playMatch({ profiles: ['easy', 'easy', 'easy'], seed, razz: true });
            expect(game.isOver()).toBe(true);
            const bringin = game.logs.find(line => line.includes('ブリング・イン'));
            if (bringin) expect(bringin).toContain('いちばん高い');
            const { players, options, commands } = game.persist();
            expect(options.razz).toBe(true);
            expect(Game.replay(players, options, commands).ranking()).toEqual(game.ranking());
        }
        const game = new Game(cpus(4), { seed: 5, razz: true });
        const event = game.events.find(e => e.type === 'bringin');
        const keys = event.state.players.map(p => razzBringInKey(p.up[0]));
        expect(keys[event.seat]).toBe(Math.max(...keys));
    });

    it('ラズでない対局の保存の形とビューは今までどおり', () => {
        const game = new Game(cpus(3), { seed: 1, razz: false });
        expect(Object.keys(game.persist().options)).toEqual(['seed', 'hands']);
        expect('razz' in createGameView(game, 0)).toBe(false);
        expect(createGameView(new Game(cpus(3), { seed: 1, razz: true }), 0).razz).toBe(true);
    });

    it('部屋の設定 rule で選ぶ。ないときは強い役', () => {
        const random = () => 0.5;
        const players = cpus(3);
        expect(definition.settings.validate({ rule: 'razz' }, definition.settings.defaults()).rule).toBe('razz');
        expect(definition.create({ players, settings: { level: 'normal', hands: '10', rule: 'razz' }, random }).razz).toBe(true);
        expect(definition.create({ players, settings: { level: 'normal', hands: '10' }, random }).razz).toBe(false);
    });

    it('強さは低い手ほど高く、ヒントはラズの役の名前を出す', () => {
        expect(madeStrength(['AS', '2D', '3C'], true)).toBeGreaterThan(0.99);
        expect(madeStrength(['KS', 'KD', 'KC'], true)).toBeLessThan(0.01);
        const game = new Game([{ name: 'a', isCPU: false }, ...cpus(1)], { seed: 2, razz: true });
        while (game.turn !== 0) game.applyCommand(game.turn, game.legalFor(game.turn).check ? { type: 'check' } : { type: 'call' });
        const advice = adviceFromView(createGameView(game, 0));
        expect(advice.label).toMatch(/ロー|ペア|スリー/);
    });

    it('つよいは、ふつうより多くのチップを取る', () => {
        const r = runMatches({ games: 100, profiles: ['strong', 'normal'], razz: true });
        expect(r.stuck).toBe(0);
        expect(mean(r.chips[0])).toBeGreaterThan(mean(r.chips[1]));
    }, 60000);
});
