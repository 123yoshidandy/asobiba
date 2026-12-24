import { test, expect } from 'vitest';
import Game, { CHOICES } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { PAIRS, wordsIn } from '../public/js/topics.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i}` }));
const readyAll = (game) => game.players.forEach(p => game.applyCommand(p.id, { type: 'ready' }));

test('お題の組は 100 以上。同じ言葉どうしの組はなく、選択肢が足りる', () => {
    expect(PAIRS.length).toBeGreaterThanOrEqual(100);
    for (const { category, words } of PAIRS) {
        expect(words.length).toBe(2);
        expect(words[0]).not.toBe(words[1]);
        expect(wordsIn(category).length).toBeGreaterThan(CHOICES);
    }
});

test('少数派を当てても、多数派のお題を答えられると逆転される。記録から再現できる', () => {
    for (let n = 3; n <= 8; n++) {
        for (const hit of [true, false]) {
            const game = new Game(players(n), { seed: n });
            readyAll(game);
            const [target] = game.odd;
            game.players.forEach(p => game.applyCommand(p.id, { type: 'vote', target: p.id === target ? (target + 1) % n : target }));
            expect(game.phase).toBe('answer');
            const right = game.choices.indexOf(game.majorWord);
            expect(game.applyCommand(target, { type: 'answer', choice: hit ? right : (right + 1) % CHOICES })).toBe(true);
            expect(game.winner).toBe(hit ? 'minor' : 'major');
            expect(Game.replay(game.players, game.options, game.commands).winners).toEqual(game.winners);
        }
    }
});

test('同数は決選。また同数なら少数派の勝ち', () => {
    const game = new Game(players(4), { seed: 1 });
    readyAll(game);
    for (const [seat, target] of [[0, 1], [1, 0], [2, 1], [3, 0]]) game.applyCommand(seat, { type: 'vote', target });
    expect([game.round, game.phase, game.candidates]).toEqual([2, 'vote', [0, 1]]);
    for (const [seat, target] of [[0, 1], [1, 0], [2, 1], [3, 0]]) game.applyCommand(seat, { type: 'vote', target });
    expect([game.phase, game.winner]).toEqual(['end', 'minor']);
});

test('ビューには自分のお題だけ。少数派・他人の票・シードは入らない', () => {
    const game = new Game(players(5), { seed: 4, odd: '2' });
    expect(game.odd.length).toBe(2);
    for (const seat of [0, 1, 2, 3, 4, null]) {
        const view = createGameView(game, seat);
        expect(view.result).toBeNull();
        expect(view.choices).toBeNull();
        const text = JSON.stringify(view);
        expect(text).not.toContain('seed');
        const other = seat === null ? [game.majorWord, game.minorWord] : [game.wordOf(seat) === game.majorWord ? game.minorWord : game.majorWord];
        for (const word of other) expect(text).not.toContain(`"${word}"`);
    }
});
