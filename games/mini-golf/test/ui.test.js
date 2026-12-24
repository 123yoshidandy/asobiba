import { describe, it, expect, vi } from 'vitest';

// 画面のコードを読むための、最小の代わり
const el = () => ({ addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, style: { setProperty() {} }, querySelector: () => null, querySelectorAll: () => [] });
globalThis.MutationObserver = class { observe() {} };
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.document = { addEventListener() {}, getElementById: el, querySelector: () => null, querySelectorAll: () => [], documentElement: el(), head: el(), body: el(), createElement: el };
const { default: UI } = await import('../public/js/ui.js');

// 打球の再生が終わったところ（finishShot）で出る、大きな知らせ
const callouts = (seat, result, events) => {
    vi.useFakeTimers();
    const ui = Object.create(UI.prototype);
    const list = [];
    Object.assign(ui, {
        playing: {}, view: { seat: 0, events, players: [{ name: 'あなた' }, { name: 'CPU1' }] },
        shown: { balls: [] }, callout: (text) => list.push(text), shake() {}
    });
    ui.finishShot({ seq: 5, type: 'shot', seat, hole: 0, result, from: [0, 0], path: [0, 0, 1, 1], strokes: 8 });
    vi.useRealTimers();
    return list;
};

describe('打ち切りの知らせ', () => {
    const pickup = (seat) => [{ seq: 6, type: 'pickup', seat, hole: 0, strokes: 8 }];

    it('打ち切りになった打球のあとに、自分にも相手にも出る', () => {
        expect(callouts(0, 'stop', pickup(0))).toEqual(['8打で打ち切り']);
        expect(callouts(0, 'water', pickup(0))).toEqual(['8打で打ち切り']);
        expect(callouts(1, 'stop', pickup(1))).toEqual(['CPU1　8打で打ち切り']);
    });

    it('打ち切りでない打球には出ない', () => {
        expect(callouts(0, 'stop', [])).toEqual([]);
        expect(callouts(0, 'stop', [{ seq: 9, type: 'pickup', seat: 0, hole: 0, strokes: 8 }])).toEqual([]);
    });
});
