// 結果の窓の「ホーム」の二度押しが、タイトルの「バトル開始」に当たらないこと
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

vi.mock('../public/js/music.js', () => ({ music: { play() {} } }));

describe('二度押し', () => {
    it('タイトルに戻った直後の指のタップは、下のボタンに届かない', () => {
        const captures = [];
        const element = () => ({
            addEventListener() {}, removeEventListener() {}, ownerDocument: { addEventListener() {}, removeEventListener() {} }
        });
        const title = { ...element(), addEventListener: (type, fn, capture) => { if (capture) captures.push(fn); } };
        globalThis.document = { getElementById: (id) => (id === 'screen-title' ? title : element()) };
        const ui = Object.assign(Object.create(UI.prototype), { endReview() {}, closeSheet() {}, showScreen() {}, renderTitle() {} });
        const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
        ui.bindTitle();
        ui.showTitle();
        const tap = (detail) => {
            const event = { detail, stopPropagation: vi.fn() };
            captures.forEach((fn) => fn(event));
            return event.stopPropagation.mock.calls.length > 0;
        };
        now.mockReturnValue(1200);
        expect(tap(1)).toBe(true);
        expect(tap(0)).toBe(false); // キーボードは通す
        now.mockReturnValue(1600);
        expect(tap(1)).toBe(false);
    });
});
