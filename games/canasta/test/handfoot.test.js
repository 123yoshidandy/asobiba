import { describe, it, expect } from 'vitest';
import Game, { HF_DECK, isRed3, sortCards, outProblem } from '../public/js/game.js';
import { runCpuStep, cpuActors, chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';

const people = () => [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }];
const make = (seed) => new Game(people(), { seed, variant: 'handfoot' });

describe('ハンド・アンド・フット', () => {
    it('162枚で、手札とフットを11枚ずつ配り、2枚引く', () => {
        const game = make(1);
        const all = [...game.stock, ...game.pile, ...game.players.flatMap(p => [...p.hand, ...p.foot, ...p.red3])];
        expect(sortCards(all)).toEqual(sortCards(HF_DECK));
        expect(game.players.map(p => [p.hand.length, p.foot.length])).toEqual([[11, 11], [11, 11]]);
        const before = game.players[game.turn].hand.length;
        expect(game.applyCommand(game.turn, { type: 'draw' })).toBe(true);
        expect(game.players[game.turn].hand.length).toBe(before + 2);
    });

    it('最後の1枚を捨てるとフットを手札にして、番が移る', () => {
        const game = make(2);
        const seat = game.turn;
        game.phase = 'meld';
        game.players[seat].hand = ['9S0'];
        expect(game.applyCommand(seat, { type: 'discard', card: '9S0' })).toBe(true);
        const player = game.players[seat];
        expect([player.inFoot, player.foot.length, player.hand.length]).toEqual([true, 0, 11]);
        expect(player.hand.some(isRed3)).toBe(false);
        expect(game.turn).toBe(1 - seat);
    });

    it('フットからは、2種のカナスタがないと上がれない', () => {
        const clean = { rank: 'K', cards: Array(7).fill('KS0') };
        const mixed = { rank: 'Q', cards: [...Array(6).fill('QS0'), 'XJ0'] };
        expect(outProblem({ melds: [clean], restCount: 1, hf: true, inFoot: true })).toBeTruthy();
        expect(outProblem({ melds: [clean, mixed], restCount: 0, hf: true, inFoot: true })).toBeNull();
        expect(outProblem({ melds: [], restCount: 0, hf: true, inFoot: false })).toBeNull();
    });

    it('終局まで進み、4ラウンド以上で決まり、記録から再現できる', () => {
        ['easy', 'normal', 'strong'].forEach(level => {
            const game = make(7);
            let steps = 0;
            while (!game.isOver() && steps++ < 4000) runCpuStep(game, cpuActors(game)[0], PROFILES[level]);
            expect(game.isOver()).toBe(true);
            expect(game.round).toBeGreaterThanOrEqual(4);
            const restored = Game.replay(people(), game.options, game.commands);
            expect(restored.players).toEqual(game.players);
        });
    });

    it('相手の手札・フット・山札は、ビューにも CPU の手にも影響しない', () => {
        const game = make(9);
        for (let steps = 0; steps < 60 && !game.isOver(); steps++) {
            const seat = cpuActors(game)[0];
            const other = game.players[1 - seat];
            const before = chooseCpuCommand(game, seat, PROFILES.strong);
            const saved = [game.stock, other.hand, other.foot, game.players[seat].foot];
            const known = new Set(game.known[1 - seat]);
            const hidden = [...game.stock, ...other.hand.filter(c => !known.has(c)), ...other.foot, ...game.players[seat].foot].reverse();
            other.hand = other.hand.map(c => (known.has(c) ? c : hidden.shift()));
            other.foot = hidden.splice(0, other.foot.length);
            game.players[seat].foot = hidden.splice(0, game.players[seat].foot.length);
            game.stock = hidden;
            expect(chooseCpuCommand(game, seat, PROFILES.strong)).toEqual(before);
            [game.stock, other.hand, other.foot, game.players[seat].foot] = saved;
            const view = createGameView(game, seat);
            expect(view.players[1 - seat].foot).toBeUndefined();
            view.events.filter(e => e.seat !== seat && (e.type === 'draw' || e.type === 'foot'))
                .forEach(e => expect(e.cards.every(c => c === null)).toBe(true));
            runCpuStep(game, seat, PROFILES.strong);
        }
    });
});
