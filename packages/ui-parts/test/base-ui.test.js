// 画面の土台：名前の出し方と、結果の見出し
import { describe, expect, it } from 'vitest';
import BaseUI, { escapeHtml } from '../src/base-ui.js';

const ui = (view) => Object.assign(Object.create(BaseUI.prototype), { view, controller: { humanSeats: [0] } });

describe('画面の土台', () => {
    it('自分の席は「あなた」にして、勝った人を見出しに出す', () => {
        const players = [{ name: 'A' }, { name: 'CPU' }];
        expect(ui({ seat: 0, players, winners: [0] }).resultTitle()).toBe('あなたの勝ち');
        expect(ui({ seat: 0, players, winners: [1] }).resultTitle()).toBe('CPUの勝ち');
        expect(ui({ seat: 0, players, winners: [0, 1] }).resultTitle()).toBe('引き分け');
    });

    it('HTML の記号を置き換える', () => {
        expect(escapeHtml('<a b="1">')).toBe('&lt;a b=&quot;1&quot;&gt;');
    });
});
