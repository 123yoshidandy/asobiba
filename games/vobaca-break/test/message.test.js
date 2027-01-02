import { describe, it, expect } from 'vitest';
import * as Board from '../public/js/board.js';

const base = { turn: 0, you: 0, now: {}, players: [{ court: { serve: [], block: [], receive: [], toss: [], attack: [] } }] };
const ctx = (view) => ({ view: { ...base, ...view }, can: true, sel: { picks: [] }, who: () => '' });

describe('選べる札がないときの案内', () => {
    it('登場できるキャラ・加えられる札がなければ、選べと言わない', () => {
        expect(Board.message(ctx({ wait: 'enter', phase: 'receive', hand: [] }))).toBe('レシーブに登場できるキャラがいません。「ロスト」を押してください');
        expect(Board.message(ctx({ wait: 'look', phase: 'draw', look: [] }))).toBe('加えられる札がありません。「加えない」を押してください');
    });
});
