import { describe, it, expect } from 'vitest';
import { applyCommand, createState, advance, replay } from '../public/js/game.js';
import { chartOf } from './helpers.js';

describe('記録からの再現', () => {
    it('押した記録から、同じ判定になる', () => {
        const chart = chartOf('breakshot', 'normal');
        const state = createState(chart);
        chart.forEach((note, i) => {
            if (i % 5 === 0) return;
            applyCommand(state, { type: 'tap', lane: note.lane, time: note.time + ((i % 7) - 3) * 0.04 });
        });
        advance(state, Infinity);
        expect(replay(chart, state.log)).toEqual(state);
    });
});
