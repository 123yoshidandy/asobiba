import { describe, it, expect } from 'vitest';
import Game, { evaluate } from '../public/js/game.js';
import { strength, ruleDiscard, runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const ev = (text) => evaluate(text.split(' '), 'low');
const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isCPU: true }));

describe('弱い手が勝つ（2-7）', () => {
    it('7-5-4-3-2 がいちばん良く、ストレート・フラッシュ・A は不利', () => {
        const order = ['7S 5H 4D 3C 2S', '8S 5H 4D 3C 2S', 'AS 5H 4D 3C 2S', '2S 2H 4D 3C 5S', '6S 5H 4D 3C 2S', '7S 5S 4S 3S 2S'];
        const scores = order.map(text => ev(text).score);
        expect([...scores].sort((a, b) => b - a)).toEqual(scores);
        expect(ev('AS 5H 4D 3C 2S').category).toBe(0);
        expect(strength('7S 5H 4D 3C 2S'.split(' '), 'low')).toBeGreaterThan(strength('KS QH 9D 3C 2S'.split(' '), 'low'));
    });

    it('交換は大きい札と重なりを捨てる', () => {
        expect(ruleDiscard(['KS', '7H', '7D', '3C', '2S'], 'low').sort()).toEqual(['7D', 'KS'].sort());
        expect(ruleDiscard(['9S', '5H', '4D', '3C', '2S'], 'low')).toEqual([]);
    });

    it('CPU だけで最後まで進み、記録から再現できる', () => {
        const game = new Game(players(5), { seed: 4, hands: 10, lowball: true });
        for (let i = 0; i < 3000 && !game.isOver(); i++) {
            const seat = cpuActors(game)[0];
            expect(runCpuStep(game, seat, PROFILES[['easy', 'normal', 'strong'][seat % 3]])).toBe(true);
        }
        expect(game.isOver()).toBe(true);
        const saved = game.persist();
        expect(Game.replay(saved.players, saved.options, saved.commands).players.map(p => p.chips)).toEqual(game.players.map(p => p.chips));
    });

    it('部屋の設定：ワイルドと一緒には選べない', () => {
        const defaults = definition.settings.defaults();
        expect(definition.settings.validate({ lowball: 'on' }, defaults).lowball).toBe('on');
        expect(() => definition.settings.validate({ lowball: 'on', wild: 'joker' }, defaults)).toThrow('ワイルド');
    });
});
