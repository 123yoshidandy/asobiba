import { describe, it, expect } from 'vitest';
import { flowOf, replayStart, sampleAt, createRecorder, SAMPLE_TICKS, LEAD_TICKS } from '../public/js/flow.js';
import { createBattle, step, advanceTo, summaryOf, runBattle } from '../public/js/battle.js';
import { createCommandBattle, orderSpawn } from '../public/js/command.js';
import { observe } from '../public/js/report.js';
import { BUILTIN } from '../public/js/cpu-tactics.js';

const tactics = [BUILTIN.sample, BUILTIN.random];
const trace = (battle) => {
    const recorder = createRecorder();
    recorder.tick(battle);
    while (!battle.over) { step(battle); recorder.tick(battle); }
    return recorder.result();
};

describe('試合の流れ', () => {
    it('同じ記録なら、同じ結果になる', () => {
        expect(trace(createBattle({ seed: 3, tactics }))).toEqual(trace(createBattle({ seed: 3, tactics })));
        expect(flowOf({ seed: 3, tactics })).toEqual(trace(createBattle({ seed: 3, tactics })));
    });

    it('一定の間隔で取り、最後の値は対戦の結果と一致する', () => {
        const flow = flowOf({ seed: 5, tactics });
        const battle = runBattle({ seed: 5, tactics });
        const last = flow.samples.at(-1);
        expect(flow.end).toBe(battle.time);
        expect(last.t).toBe(battle.time);
        expect(last.life).toEqual(summaryOf(battle).life);
        expect(last.money).toEqual(battle.sides.map((s) => s.money));
        expect(flow.samples.slice(0, -1).every((s, i) => s.t === i * SAMPLE_TICKS)).toBe(true);
        expect(flow.raids.length).toBe(battle.sides[0].stats.raids + battle.sides[1].stats.raids);
    });

    it('指揮は、手の出撃の列も流す', () => {
        const manual = { help: false, inputs: [] };
        const battle = createCommandBattle({ seed: 7, tactics, manual });
        orderSpawn(battle, manual, 'tank', 50);
        advanceTo(battle, Infinity);
        const flow = flowOf({ seed: 7, tactics, manual });
        expect(flow.samples.at(-1).life).toEqual(summaryOf(battle).life);
        expect(flow.samples.some((s) => s.force[0] > 0)).toBe(true);
    });

    it('負けた理由の流し直しでも、同じ流れが取れる', () => {
        expect(observe({ seed: 3, tactics }).flow).toEqual(flowOf({ seed: 3, tactics }));
    });

    it('時刻の端では、始めと終わりの手前に収まる', () => {
        const flow = flowOf({ seed: 3, tactics });
        expect(replayStart(flow, 0)).toBe(0);
        expect(replayStart(flow, LEAD_TICKS - 1)).toBe(0);
        expect(replayStart(flow, flow.end + 1000)).toBe(flow.end - LEAD_TICKS);
        expect(sampleAt(flow, 0).t).toBe(0);
        expect(sampleAt(flow, SAMPLE_TICKS - 1).t).toBe(0);
        expect(sampleAt(flow, flow.end).t).toBe(flow.end);
    });
});
