import { describe, it, expect } from 'vitest';
import { actionReason, newsLines, caughtCause, ignoreTap } from '../public/js/screen.js';
import { makeGame, setRooms, place, noWalls } from './helpers.js';

const rooms = ['safe', 'stairs', ...Array(14).fill('atrium')];

describe('押せないアクションの理由', () => {
    const setup = () => {
        const game = makeGame(1, { floors: 1, chars: ['acrobat'] });
        setRooms(game, 0, rooms, { revealed: true });
        noWalls(game);
        return game;
    };

    it('金庫室の外では、ダイスと解錠の理由を返す', () => {
        const game = setup();
        place(game, 0, 0, 5);
        expect(actionReason(game, 0, 'addDie')).toContain('金庫室');
        expect(actionReason(game, 0, 'crack')).toContain('金庫室');
        expect(actionReason(game, 0, 'pass')).toBe(null);
    });

    it('金庫室では、足りないものを返す', () => {
        const game = setup();
        place(game, 0, 0, 0);
        expect(actionReason(game, 0, 'crack')).toContain('ダイス');
        expect(actionReason(game, 0, 'addDie')).toBe(null);
        game.actionsLeft = 1;
        expect(actionReason(game, 0, 'addDie')).toContain('2つ');
    });

    it('屋上へ出られない理由を返す', () => {
        const game = setup();
        place(game, 0, 0, 1);
        expect(actionReason(game, 0, 'stairs')).toContain('すべての金庫');
    });
});

describe('知らせに残す行', () => {
    const logs = [
        { n: 1, text: 'A（ホーク）の番' },
        { n: 2, text: 'A：監視カメラに映った（隠密 残り2）' },
        { n: 3, text: '見張りが1階の警報を止めた' },
        { n: 4, text: 'B：金庫にダイスを足した' },
        { n: 5, text: 'B：暗証番号が外れた' },
        { n: 6, text: 'B：道具を使った' },
        { n: 7, text: 'B：階段で2階へ' }
    ];

    it('大事な行は残し、ほかは新しい順に足す', () => {
        expect(newsLines(logs, 0).map(l => l.n)).toEqual([2, 5, 6, 7]);
        expect(newsLines(logs, 2).map(l => l.n)).toEqual([4, 5, 6, 7]);
    });

    it('捕まった原因の行を返す', () => {
        expect(caughtCause([{ n: 1, text: 'A：ロビーで見張りに見られた。隠れきれずに捕まった' }])).toContain('ロビー');
        expect(caughtCause(logs)).toBe('');
    });
});

describe('二度押しの守り', () => {
    it('直後の指やマウスの click だけ無視し、キーボードは通す', () => {
        expect(ignoreTap(1, 100, 450)).toBe(true);
        expect(ignoreTap(2, 100, 450)).toBe(true);
        expect(ignoreTap(0, 100, 450)).toBe(false);
        expect(ignoreTap(1, 500, 450)).toBe(false);
    });
});
