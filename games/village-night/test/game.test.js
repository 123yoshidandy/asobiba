import { describe, it, expect } from 'vitest';
import Game, { ROLE_COUNTS, ROUNDS } from '../public/js/game.js';
import { makeGame, players, seatsOf, playNight, passDay } from './helpers.js';

describe('村の夜のルール', () => {
    it.each([5, 6, 7, 8, 9])('%i人の役の数', (count) => {
        const game = makeGame(3, count);
        for (const [role, n] of Object.entries(ROLE_COUNTS[count])) expect(seatsOf(game, role)).toHaveLength(n);
    });

    it('人数が足りない・多すぎると始められない', () => {
        expect(() => new Game(players(4))).toThrow();
        expect(() => new Game(players(10))).toThrow();
    });

    it('最初の夜はだれも去らず、そのあと全員が2回ずつ話して投票する', () => {
        const game = makeGame(5, 7);
        playNight(game);
        expect(game.phase).toBe('talk');
        expect(game.alive()).toHaveLength(7);
        for (let i = 0; i < 7 * ROUNDS; i++) expect(game.applyCommand(game.actors()[0], { type: 'say', kind: 'pass' })).toBe(true);
        expect(game.phase).toBe('vote');
        expect(game.actors()).toHaveLength(7);
    });

    it('番でない人と、自分を相手にした操作は断る', () => {
        const game = makeGame(5);
        expect(game.applyCommand(0, { type: 'night', target: 0 })).toBe(false);
        expect(game.applyCommand(0, { type: 'vote', target: 1 })).toBe(false);
        playNight(game);
        const speaker = game.actors()[0];
        expect(game.applyCommand((speaker + 1) % 6, { type: 'say', kind: 'pass' })).toBe(false);
        expect(game.applyCommand(speaker, { type: 'say', kind: 'suspect', target: speaker })).toBe(false);
        expect(game.applyCommand(speaker, { type: 'say', kind: 'claim', role: 'wolf' })).toBe(false);
    });

    it('騎士が守った相手は、村を去らない', () => {
        const game = makeGame(2, 7);
        playNight(game);
        passDay(game);
        const wolves = seatsOf(game, 'wolf');
        const [knight] = seatsOf(game, 'knight');
        const [a, b] = game.alive().filter(id => !wolves.includes(id) && id !== knight);
        game.actors().forEach(seat => game.applyCommand(seat, { type: 'vote', target: seat === a ? b : a }));
        expect(game.phase).toBe('night');
        const target = game.alive().find(id => !wolves.includes(id) && id !== knight);
        const before = game.alive().length;
        playNight(game, (seat) => (wolves.includes(seat) || seat === knight ? target : game.targets(seat)[0]));
        expect(game.alive()).toHaveLength(before);
    });

    it('人狼が村を去れば村の勝ちで、村の陣営の全員が勝つ', () => {
        const game = makeGame(4, 6);
        playNight(game);
        passDay(game);
        const [wolf] = seatsOf(game, 'wolf');
        game.actors().forEach(seat => game.applyCommand(seat, { type: 'vote', target: seat === wolf ? (wolf + 1) % 6 : wolf }));
        expect(game.winner).toBe('village');
        expect(game.winners).toHaveLength(5);
        expect(game.winners).not.toContain(wolf);
    });

    it('記録から同じ局面を再現できる', () => {
        const game = makeGame(9, 8);
        playNight(game);
        game.applyCommand(game.actors()[0], { type: 'say', kind: 'claim', role: 'seer' });
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const back = Game.replay(saved.players, saved.options, saved.commands);
        expect(back.players).toEqual(game.players);
        expect(back.events).toEqual(game.events);
        expect(back.queue).toEqual(game.queue);
    });
});
