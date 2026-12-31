import { describe, it, expect } from 'vitest';
import Game, { evaluate, bestBadugi, BADUGI_HAND, DECK } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, badugiDiscard, badugiCode, badugiBestMask, badugiKeepMask, badugiPower, strength, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';

const players = n => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, isCPU: true }));

// 全員が降りずに、交換では4枚とも替える
function step(game) {
    const seat = game.turn;
    const legal = game.legalFor(seat);
    const command = legal.draw !== null ? { type: 'draw', cards: [...game.players[seat].hand] }
        : legal.check ? { type: 'check' } : { type: 'call' };
    expect(game.applyCommand(seat, command)).toBe(true);
}

describe('バドゥーギ', () => {
    it('重ならない札が多いほど強く、同じ枚数なら大きい札から比べて小さいほうが強い', () => {
        const order = [['AS', '2H', '3D', '4C'], ['AS', '2H', '3D', '5C'], ['TS', 'JH', 'QD', 'KC'], ['AS', '2H', '3D', '4D'], ['AS', 'AH', '2D', '2C'], ['AS', '2S', '3S', '4S']];
        const scores = order.map(hand => evaluate(hand, 'badugi').score);
        expect([...scores].sort((a, b) => b - a)).toEqual(scores);
        expect(evaluate(['AS', '2H', '3D', '4C'], 'badugi').label).toBe('バドゥーギ（4-3-2-A）');
        const values = order.slice(0, 4).map(hand => strength(hand, 'badugi'));
        expect([...values].sort((a, b) => b - a)).toEqual(values);
        expect(badugiDiscard(['KS', '2H', '3D', '4D'], 3).sort()).toEqual(['4D', 'KS']);
    });

    it('CPU の読みで使う速い版は、元の調べ方と同じ組・強さ・捨て方になる', () => {
        const random = createRandom(11);
        for (let n = 0; n < 3000; n++) {
            const pool = [...DECK];
            const hand = Array.from({ length: BADUGI_HAND }, () => pool.splice(Math.floor(random() * pool.length), 1)[0]);
            const codes = hand.map(badugiCode);
            const mask = badugiBestMask(codes);
            expect(hand.filter((_, i) => mask & (1 << i))).toEqual(bestBadugi(hand).cards);
            expect(badugiPower(mask)).toBe(strength(hand, 'badugi'));
            for (const left of [1, 2, 3]) {
                const keep = badugiKeepMask(codes, left);
                expect(hand.filter((_, i) => !(keep & (1 << i)))).toEqual(badugiDiscard(hand, left));
            }
        }
    });

    it('4枚で始まり、交換3回とベット4回。単位は後半が大きい', () => {
        const game = new Game(players(2), { seed: 3, badugi: true });
        expect(game.players.map(p => p.hand.length)).toEqual([BADUGI_HAND, BADUGI_HAND]);
        const seen = [];
        while (game.handNo === 1) {
            const key = `${game.phase}:${game.phase === 'draw' ? game.draws : game.unit}`;
            if (seen.at(-1) !== key) seen.push(key);
            step(game);
        }
        expect(seen).toEqual(['bet1:10', 'draw:1', 'bet2:10', 'draw:2', 'bet2:20', 'draw:3', 'bet2:20']);
    });

    it('山札が足りなくなったら捨て札を混ぜる。同じ札は2枚出ない。記録から再現できる', () => {
        const game = new Game(players(5), { seed: 8, badugi: true });
        while (game.handNo === 1) {
            const held = game.players.flatMap(p => p.hand);
            const all = [...held, ...game.deck, ...game.muck];
            expect(new Set(all).size).toBe(all.length);
            step(game);
        }
        expect(game.logs.some(line => line.includes('混ぜて'))).toBe(true);
        const { options, commands } = game.persist();
        expect(Game.replay(players(5), options, commands).players).toEqual(game.players);
    });

    it('ビューに、ほかの人の手札・山札・捨て札を入れない', () => {
        const game = new Game(players(2), { seed: 3, badugi: true });
        const view = createGameView(game, 0);
        expect(view.rules.badugi).toBe(true);
        expect(view.deck).toBeUndefined();
        expect(view.muck).toBeUndefined();
        const text = JSON.stringify(view);
        for (const card of game.players[1].hand) expect(text).not.toContain(`"${card}"`);
    });

    it('どの人数・強さでも終わる', () => {
        for (const n of [2, 5]) {
            for (const level of ['easy', 'normal', 'strong']) {
                const game = new Game(players(n), { seed: 11, hands: 10, badugi: true });
                for (let i = 0; i < 3000 && !game.isOver(); i++) expect(runCpuStep(game, game.turn, PROFILES[level])).toBe(true);
                expect(game.isOver()).toBe(true);
            }
        }
    });

    it('部屋の設定で選べる。ワイルドとは併用できない', () => {
        const defaults = definition.settings.defaults();
        expect(definition.settings.validate({ lowball: 'badugi' }, defaults).lowball).toBe('badugi');
        expect(() => definition.settings.validate({ lowball: 'badugi', wild: 'joker' }, defaults)).toThrow('ワイルド');
    });
});
