import { describe, it, expect } from 'vitest';
import Game, { TURN_LIMIT } from '../public/js/game.js';
import { movesFrom, cardsOfKind, kindOf, ROOM_BASE } from '../public/js/cards.js';
import { makeGame } from './helpers.js';

const askOf = (game) => ({ type: 'ask', room: movesFrom(game.players[game.turn].room)[0], suspect: 0, tool: 6 });

describe('配り方', () => {
    it.each([3, 4, 5, 6])('%i人：答えは1種類ずつで、残り18枚を配る', (count) => {
        const game = makeGame(7, count);
        expect(game.solution.map(kindOf)).toEqual([0, 1, 2]);
        const hands = game.players.flatMap(p => p.hand);
        expect(hands).toHaveLength(18);
        expect(new Set([...hands, ...game.solution]).size).toBe(21);
    });
});

describe('手番', () => {
    it('角からは、となりと反対の角へ移れる。同じ部屋には居られない', () => {
        expect(movesFrom(0)).toEqual([1, 3, 8]);
        expect(movesFrom(4)).toEqual([1, 3, 5, 7]);
        const game = makeGame();
        expect(game.applyCommand(0, { ...askOf(game), room: game.players[0].room })).toBe(false);
        expect(game.commands).toHaveLength(0);
    });

    it('左隣から順に、持っている最初の人だけが見せる', () => {
        for (let seed = 1; seed <= 20; seed++) {
            const game = makeGame(seed);
            const command = askOf(game);
            expect(game.applyCommand(0, command)).toBe(true);
            const cards = [command.suspect, command.tool, ROOM_BASE + command.room];
            const first = [1, 2, 3].find(seat => cards.some(c => game.players[seat].hand.includes(c)));
            expect(game.events[0].shower).toBe(first ?? null);
            if (first === undefined) continue;
            expect(game.actors()).toEqual([first]);
            const other = game.players[first].hand.find(c => !cards.includes(c));
            expect(game.applyCommand(first, { type: 'show', card: other })).toBe(false);
            expect(game.applyCommand(first, { type: 'show', card: game.showable(first)[0] })).toBe(true);
            expect(game.phase).toBe('after');
        }
    });

    it('外れた人は見せるだけになり、全員が外れると勝ちなし', () => {
        const game = makeGame(3, 3);
        const wrong = () => {
            const suspect = cardsOfKind(0).find(c => c !== game.solution[0]);
            return { type: 'accuse', suspect, tool: game.solution[1], room: game.solution[2] - ROOM_BASE };
        };
        for (let i = 0; i < 3; i++) expect(game.applyCommand(game.turn, wrong())).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(null);
        expect(game.turnNo).toBeLessThan(TURN_LIMIT);
    });

    it('当てた人の勝ち', () => {
        const game = makeGame(4);
        const [suspect, tool, room] = game.solution;
        expect(game.applyCommand(0, { type: 'accuse', suspect, tool, room: room - ROOM_BASE })).toBe(true);
        expect(game.winners).toEqual([0]);
    });
});

describe('記録からの再現', () => {
    it('保存した形から同じ局面になる', () => {
        const game = makeGame(9);
        game.applyCommand(0, askOf(game));
        if (game.phase === 'show') game.applyCommand(game.responder, { type: 'show', card: game.showable(game.responder)[0] });
        game.applyCommand(0, { type: 'end' });
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(again.players).toEqual(game.players);
        expect(again.events).toEqual(game.events);
    });
});
