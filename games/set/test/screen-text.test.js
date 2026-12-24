import { describe, it, expect } from 'vitest';
import { findSets } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { wrongMessage, hintLoses, hintPress, lastTake, logRows } from '../public/js/screen-text.js';
import { solo, versus } from './helpers.js';

const card = (number, shape, shading, color) => number + shape * 3 + shading * 9 + color * 27;

describe('間違いの理由', () => {
    it('2枚だけ同じ特徴を挙げる', () => {
        expect(wrongMessage([card(0, 0, 0, 0), card(1, 1, 1, 0), card(2, 2, 2, 2)])).toBe('セットではありません：色が2枚だけ同じ');
        expect(wrongMessage([card(0, 0, 0, 0), card(0, 1, 0, 0), card(1, 2, 0, 0)])).toBe('セットではありません：数が2枚だけ同じ');
    });
});

describe('ヒントの2回押し', () => {
    it('タイムアタックは最初の1回、対戦は点が減る最初の1回だけ確かめる', () => {
        const alone = createGameView(solo(1), 0);
        expect(hintLoses(alone, false)).toBe(true);
        expect(hintLoses({ ...alone, hintCard: 3 }, false)).toBe(false);
        expect(hintLoses({ ...alone, players: [{ ...alone.players[0], hints: 1 }] }, false)).toBe(false);
        const battle = createGameView(versus(1), 0);
        expect(hintLoses(battle, false)).toBe(false);   // 0点は減らない
        const scored = { ...battle, players: [{ ...battle.players[0], score: 2 }] };
        expect(hintLoses(scored, false)).toBe(true);
        expect(hintLoses(scored, true)).toBe(false);
    });

    it('二度押しは数えず、4秒で戻る。キーボードは通す', () => {
        expect(hintPress(null, 1000, 1)).toBe('arm');
        expect(hintPress(1000, 1200, 1)).toBe('ignore');
        expect(hintPress(1000, 1200, 0)).toBe('go');
        expect(hintPress(1000, 1450, 1)).toBe('go');
        expect(hintPress(1000, 5000, 1)).toBe('arm');
    });
});

describe('ログの絵', () => {
    it('取った行に、その3枚を付ける', () => {
        const game = solo(3);
        const [first] = findSets(game.board);
        game.applyCommand(0, { type: 'claim', cards: first, t: 1000 });
        const [second] = findSets(game.board);
        game.applyCommand(0, { type: 'claim', cards: second, t: 2000 });
        const view = createGameView(game, 0);
        expect(lastTake(view)).toEqual({ name: 'あなた', cards: second });
        expect(logRows(view).filter(row => row.cards).map(row => row.cards)).toEqual([first, second]);
    });

    it('出来事のないビューでも例外にしない', () => {
        const view = { players: [{ name: 'あなた' }], logs: ['あなた：セット！'] };
        expect(lastTake(view)).toBeNull();
        expect(logRows(view)).toEqual([{ text: 'あなた：セット！', cards: null }]);
    });
});
