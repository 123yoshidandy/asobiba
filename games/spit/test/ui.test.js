// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import UI from '../public/js/ui.js';

describe('行き詰まりの知らせ', () => {
    it('山札をめくるときに知らせる', () => {
        const toasts = [];
        const ui = Object.assign(Object.create(UI.prototype), {
            view: { you: 0 }, toast: text => toasts.push(text), withState: () => ({}), render: () => {}, zoneEl: () => document.querySelector('.zone')
        });
        ui.stepFlip({ type: 'flip', cards: [null, null] });
        expect(toasts).toEqual(['2人とも出せないので、山札をめくります']);
    });
});
