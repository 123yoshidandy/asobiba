import { test, expect } from 'vitest';
import Game, { CARDS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { WORDS, CLUE_WORDS } from '../public/js/words.js';

const make = (seed = 1) => new Game([{ name: 'A' }, { name: 'B' }], { seed });

test('札の色の枚数と、味方の合計', () => {
    expect(WORDS.length).toBeGreaterThan(200);
    expect(new Set(WORDS).size).toBe(WORDS.length);
    expect(CLUE_WORDS.length).toBeGreaterThan(60);
    for (let seed = 1; seed <= 30; seed++) {
        const game = make(seed);
        expect(new Set(game.words).size).toBe(CARDS);
        for (const key of game.keys) expect(['G', 'K', 'N'].map(c => key.filter(k => k === c).length)).toEqual([9, 3, 13]);
        expect(game.keys[0].filter((k, i) => k === 'G' || game.keys[1][i] === 'G').length).toBe(15);
    }
});

test('ヒントを出した人の色で決まり、断った操作は状態を変えない', () => {
    const game = make(3);
    const green = game.keys[0].indexOf('G');
    const neutral = game.keys[0].indexOf('N');
    expect(game.applyCommand(1, { type: 'clue', word: 'てすと', count: 1 })).toBe(false);
    expect(game.applyCommand(0, { type: 'clue', word: game.words[0], count: 1 })).toBe(false);
    expect(game.applyCommand(0, { type: 'clue', word: 'てすと', count: 2 })).toBe(true);
    expect(game.applyCommand(1, { type: 'stop' })).toBe(false);
    expect(game.applyCommand(1, { type: 'guess', index: green })).toBe(true);
    expect(game.applyCommand(1, { type: 'guess', index: green })).toBe(false);
    expect(game.applyCommand(1, { type: 'guess', index: neutral })).toBe(true);
    expect([game.phase, game.giver, game.used, game.neutral[1][neutral]]).toEqual(['clue', 1, 1, true]);
    const again = Game.replay(game.players, game.options, game.commands);
    expect(createGameView(again, 0)).toEqual(createGameView(game, 0));
});

test('ビューには自分の色だけ。シードと相手の色は入らない', () => {
    const game = make(5);
    expect(createGameView(game, 0).key).toEqual(game.keys[0]);
    for (const seat of [0, 1, null]) {
        const view = createGameView(game, seat);
        expect(view.keys).toBeNull();
        expect(JSON.stringify(view)).not.toContain('seed');
        if (seat === null) expect(view.key).toBeNull();
        else expect(view.key).not.toEqual(game.keys[1 - seat]);
    }
});
