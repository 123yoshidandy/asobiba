import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { decide, runCpuStep, CPU_LEVELS } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { players } from './helpers.js';

const finish = (game) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 200) runCpuStep(game);
    return game;
};

describe('5人（キアマータ）', () => {
    it('8枚ずつ配り、宣言・呼び出し・プレイの順に進む。4人がパスしたら必ず宣言する', () => {
        const game = new Game(players(5), { seed: 4 });
        expect(game.players.map(p => p.hand.length)).toEqual([8, 8, 8, 8, 8]);
        for (let i = 0; i < 4; i++) expect(game.applyCommand(game.turn, { type: 'pass' })).toBe(true);
        expect(game.applyCommand(game.turn, { type: 'pass' })).toBe(false);
        const bidder = game.turn;
        expect(game.applyCommand(bidder, { type: 'bid', value: 'A' })).toBe(true);
        expect(game.phase).toBe('call');
        expect(game.applyCommand(bidder, { type: 'call', suit: 'C' })).toBe(true);
        expect([game.phase, game.trump, game.call.card, game.turn]).toEqual(['play', 'C', 'AC', game.first]);
    });

    it('前より低い宣言は断る。数字は弱いほど高い', () => {
        const game = new Game(players(5), { seed: 4 });
        expect(game.applyCommand(game.turn, { type: 'bid', value: 'K' })).toBe(true);
        expect(game.applyCommand(game.turn, { type: 'bid', value: '3' })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'bid', value: '2' })).toBe(true);
    });

    it('相棒は、呼んだ札が出るまで本人のほかには見えない', () => {
        const game = new Game(players(5, true), { seed: 12 });
        while (game.phase !== 'play') runCpuStep(game);
        const { partner } = game.call;
        for (let seat = 0; seat < 5; seat++) expect(createGameView(game, seat).call.partner).toBe(seat === partner ? partner : null);
        expect(createGameView(game, null).call.partner).toBe(null);
        finish(game);
        expect(createGameView(game, null).call.partner).toBe(partner);
    });

    it('CPU は、ほかの人の手札を入れ替えても同じ手を選ぶ', () => {
        const game = new Game(players(5, true), { seed: 8 });
        for (let steps = 0; steps < 60 && !game.isOver(); steps++) {
            const seat = game.turn;
            const before = decide(createGameView(game, seat), 'strong');
            const saved = game.players.map(p => p.hand);
            const hidden = game.players.flatMap(p => (p.id === seat ? [] : p.hand)).sort().reverse();
            game.players.forEach(p => { if (p.id !== seat) p.hand = hidden.splice(0, p.hand.length); });
            expect(decide(createGameView(game, seat), 'strong')).toEqual(before);
            game.players.forEach((p, i) => { p.hand = saved[i]; });
            runCpuStep(game, seat);
        }
    });

    it.each(CPU_LEVELS)('%s どうしで終局まで進み、記録から再現できる', (level) => {
        const game = finish(new Game(players(5, true), { seed: 33, cpuLevel: level }));
        expect(game.isOver()).toBe(true);
        expect(game.teamPoints().reduce((a, b) => a + b, 0)).toBe(120);
        expect(game.winners.length).toBeGreaterThan(0);
        expect(Game.replay(players(5, true), game.options, game.commands).winners).toEqual(game.winners);
    });
});
