import { describe, it, expect } from 'vitest';
import { applyCommand, createGame, replay, step } from '../public/js/game.js';
import { autoPlay } from './helpers.js';

const comparable = (state) => ({ ...state, lastError: null });

describe('記録からの再現', () => {
    it('最後まで遊んだ記録から、同じ結果になる', () => {
        const state = autoPlay('fork', 'normal');
        const again = replay('fork', 'normal', state.log, { ticks: state.tick });
        expect(comparable(again)).toEqual(comparable(state));
    });

    it('波の途中の操作も、同じ刻みで再現する', () => {
        const state = createGame('wind', 'easy');
        applyCommand(state, { type: 'build', x: 1, y: 0, kind: 'rapid' });
        applyCommand(state, { type: 'start' });
        for (let i = 0; i < 90; i++) step(state);
        applyCommand(state, { type: 'build', x: 2, y: 2, kind: 'slow' });
        for (let i = 0; i < 90; i++) step(state);
        applyCommand(state, { type: 'sell', x: 1, y: 0 });
        for (let i = 0; i < 90; i++) step(state);
        const again = replay('wind', 'easy', state.log, { ticks: state.tick });
        expect(comparable(again)).toEqual(comparable(state));
    });
});
