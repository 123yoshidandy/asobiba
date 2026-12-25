import { describe, it, expect } from 'vitest';

// 画面のコードを読むための、最小の代わり
const el = () => ({ hidden: false, textContent: '', innerHTML: '', style: {}, addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} } });
globalThis.MutationObserver = class { observe() {} };
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.document = { addEventListener() {}, getElementById: el, querySelector: () => null, querySelectorAll: () => [], documentElement: el(), head: el(), body: el(), createElement: el };
const { default: UI } = await import('../public/js/ui.js');

describe('観戦', () => {
    const watching = (seat, over, shots) => {
        const calls = [];
        const events = Array.from({ length: shots }, (_, i) => ({ seq: i + 1, type: 'flick' }));
        const ui = Object.assign(Object.create(UI.prototype), {
            controller: { getView: () => ({ seat, over, events, eventSeq: shots }) }, phase: 'replay', lastSeq: 0, queue: [], resultShown: true,
            collectLog() {}, clearTimers() {}, settled: () => calls.push('settled'), pump: () => calls.push('pump')
        });
        ui.onControllerUpdate();
        return [calls, ui.phase, ui.queue.length];
    };

    it('再生が大きく遅れたら、観戦だけ今の盤まで飛ばす', () => {
        expect(watching(null, false, 2)).toEqual([['settled'], 'idle', 0]);
        expect(watching(null, true, 1)).toEqual([['settled'], 'idle', 0]);
        expect(watching(null, false, 1)).toEqual([['pump'], 'replay', 1]);
        expect(watching(0, true, 3)).toEqual([['pump'], 'replay', 3]);
    });
});

describe('打った操作が失われたとき', () => {
    const updated = (awaitingResponse) => {
        const ui = Object.assign(Object.create(UI.prototype), {
            controller: { isOnline: true, awaitingResponse, getView: () => ({ seat: 0, over: false, events: [], eventSeq: 0 }) },
            phase: 'hold', lastSeq: 0, queue: [], resultShown: false, collectLog() {}, settled() {}
        });
        ui.onControllerUpdate();
        return ui.phase;
    };

    it('つなぎ直して出来事がなければ、打てる状態に戻す（返事を待つ間は戻さない）', () => {
        expect(updated(false)).toBe('idle');
        expect(updated(true)).toBe('hold');
    });
});
