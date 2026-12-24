import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import {
    deckCards, fullDeck, usesPremium, guessNumbers, GUARD, BARON, PRINCESS,
    BISHOP, DOWAGER, COUNT, CARDINAL, SYCOPHANT, ASSASSIN, PRIEST
} from '../public/js/cards.js';

const cpus = n => Array.from({ length: n }, (_, i) => ({ name: `CPU${i}`, isCPU: true }));
// 手札を決めて、0番の人の番にする
function arranged(hands, deck = [PRIEST, PRIEST, PRIEST]) {
    const game = new Game(cpus(hands.length), { seed: 1, premium: true });
    game.hands = hands.map(h => [...h]);
    game.deck = [...deck];
    game.current = 0;
    return game;
}

describe('追加の役（5〜8人）', () => {
    it('32 枚で、好意の印は 4 つ。7人からは必ず使う', () => {
        expect(fullDeck(true)).toHaveLength(32);
        expect(deckCards(true).filter(c => c.number === 1).map(c => c.count)).toEqual([8]);
        expect([usesPremium(4, true), usesPremium(5, false), usesPremium(6, true), usesPremium(7, false)]).toEqual([false, false, true, true]);
        expect(new Game(cpus(7), { seed: 1 }).premium).toBe(true);
        expect(new Game(cpus(8), { seed: 1 }).tokensToWin).toBe(4);
        expect(new Game(cpus(5), { seed: 1 }).premium).toBe(false);
        expect(new Game(cpus(4), { seed: 1, premium: true }).premium).toBe(false);
        expect(guessNumbers(GUARD, true)).not.toContain(1);
    });

    it('王太后は大きい方が脱落する', () => {
        const game = arranged([[DOWAGER, PRIEST], [BARON], [PRIEST], [PRIEST], [PRIEST]]);
        expect(game.applyCommand(0, { type: 'play', card: DOWAGER, target: 1 })).toBe(true);
        expect(game.out[1]).toBe(true);
    });

    it('刺客を兵士で指すと、指した人が脱落する', () => {
        const game = arranged([[GUARD, PRIEST], [ASSASSIN], [PRIEST], [PRIEST], [PRIEST]]);
        expect(game.applyCommand(0, { type: 'play', card: GUARD, target: 1, guess: 0 })).toBe(true);
        expect(game.out.slice(0, 2)).toEqual([true, false]);
    });

    it('大司教が当たると印が増え、当てられた人が引き直すかを決める', () => {
        const game = arranged([[BISHOP, PRIEST], [BARON], [PRIEST], [PRIEST], [PRIEST]]);
        expect(game.applyCommand(0, { type: 'play', card: BISHOP, target: 1, guess: 3 })).toBe(true);
        expect([game.phase, game.actor(), game.players[0].tokens]).toEqual(['redraw', 1, 1]);
        expect(game.applyCommand(0, { type: 'redraw', redraw: true })).toBe(false);
        expect(game.applyCommand(1, { type: 'redraw', redraw: true })).toBe(true);
        expect(game.discards[1]).toEqual([BARON]);
    });

    it('取り巻きに指された人を、次のカードで選ぶ。枢機卿は2人の手札を入れ替える', () => {
        const game = arranged([[SYCOPHANT, PRIEST], [CARDINAL], [BARON], [COUNT], [PRIEST]], [PRIEST, PRIEST, PRIEST]);
        expect(game.applyCommand(0, { type: 'play', card: SYCOPHANT, target: 3 })).toBe(true);
        expect(game.applyCommand(1, { type: 'play', card: PRIEST, target: 2 })).toBe(false);
        expect(game.applyCommand(1, { type: 'play', card: CARDINAL, target: 2, target2: 4 })).toBe(false);
        expect(game.applyCommand(1, { type: 'play', card: CARDINAL, target: 3, target2: 2 })).toBe(true);
        expect(game.hands[2]).toContain(COUNT);
        expect(game.hands[3]).toEqual([BARON]);
    });

    it('大司教は、終わりの比べ合いで姫に負ける', () => {
        const game = arranged([[BISHOP], [PRINCESS], [PRIEST], [PRIEST], [PRIEST]]);
        const scores = game.showdownScores([0, 1]);
        expect(scores[1]).toBeGreaterThan(scores[0]);
    });

    it('CPU だけの対局が最後まで進み、記録から再現できる。ビューに人の手札は入らない', () => {
        for (const n of [5, 6, 7, 8]) {
            for (const level of ['easy', 'normal', 'strong']) {
                const game = new Game(cpus(n), { seed: n * 31, premium: true });
                let steps = 0;
                while (!game.isOver()) {
                    expect(runCpuStep(game, () => level)).toBe(true);
                    const view = createGameView(game, null);
                    expect(view.hand).toBeNull();
                    expect(view.events.some(e => e.secret)).toBe(false);
                    expect(view.players.every(p => p.known === null)).toBe(true);
                    expect(++steps).toBeLessThan(5000);
                }
                expect(Game.replay(cpus(n), game.options, game.commands).winner).toBe(game.winner);
            }
        }
    });
});
