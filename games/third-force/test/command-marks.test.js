import { describe, it, expect, beforeEach } from 'vitest';
import { COMMAND_MARK_KEY, loadMarks, stageOfFoe, markResult, markTally } from '../public/js/command-marks.js';
import { STAGES, BASE_COUNT } from '../public/js/stages.js';
import { normalizeTactic } from '../public/js/rules.js';
import { normalizeManual } from '../public/js/command.js';
import { BUILTIN, cpuTactic, CPU_LEVELS } from '../public/js/cpu-tactics.js';
import { foeIdOf } from '../public/js/command-screen.js';

const data = new Map();
globalThis.localStorage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k)
};
beforeEach(() => data.clear());

const record = (stage, help = false) => ({ seed: 1, tactics: [BUILTIN.sample, stage.tactic], manual: { help, inputs: [] } });

describe('指揮の印', () => {
    it('相手の戦術から、ステージが分かる。組み込みの相手は null', () => {
        for (const stage of STAGES) expect(stageOfFoe(stage.tactic)).toBe(stage.id);
        for (const tactic of Object.values(BUILTIN)) expect(stageOfFoe(tactic)).toBe(null);
    });

    it('対戦の相手の戦術から、相手の id が分かる', () => {
        expect(foeIdOf(STAGES[3].tactic)).toBe(`stage:${STAGES[3].id}`);
        for (const l of CPU_LEVELS) expect(foeIdOf(cpuTactic(l.id))).toBe(`level:${l.id}`);
        expect(foeIdOf(BUILTIN.offense)).toBe('level:offense'); // 前の「つよい」で始めた対戦
        expect(foeIdOf(normalizeTactic({ ...BUILTIN.sample, rules: [] }))).toBe(null);
    });

    it('手伝いなしで勝つと、印が残る', () => {
        expect(markResult('command', record(STAGES[2]), true)).toContain('付きました');
        expect(loadMarks()).toEqual([STAGES[2].id]);
    });

    it('手伝いあり・引き分けや負け・再生では付かない', () => {
        expect(markResult('command', record(STAGES[0], true), true)).toContain('手伝いなし');
        expect(markResult('command', record(STAGES[0]), false)).toBe('');
        expect(markResult('replay', record(STAGES[0]), true)).toBe('');
        expect(loadMarks()).toEqual([]);
    });

    it('「続きから」で読み直した記録でも付く', () => {
        const saved = JSON.parse(JSON.stringify(record(STAGES[1])));
        markResult('command', { seed: saved.seed, tactics: saved.tactics.map(normalizeTactic), manual: normalizeManual(saved.manual) }, true);
        expect(loadMarks()).toEqual([STAGES[1].id]);
    });

    it('壊れた保存と、いない id は無視する', () => {
        data.set(COMMAND_MARK_KEY, '{こわれ');
        expect(loadMarks()).toEqual([]);
        data.set(COMMAND_MARK_KEY, JSON.stringify({ v: 1, done: 'wave' }));
        expect(loadMarks()).toEqual([]);
        data.set(COMMAND_MARK_KEY, JSON.stringify({ v: 1, done: ['nobody', STAGES[0].id] }));
        expect(loadMarks()).toEqual([STAGES[0].id]);
    });

    it('一覧の数の分母は、しばりと同じ', () => {
        expect(markTally([], {}, false)).toBe(null);
        expect(markTally([STAGES[0].id], {}, false)).toEqual({ done: 1, total: BASE_COUNT });
        expect(markTally([], { [STAGES[0].id]: 1 }, true)).toEqual({ done: 0, total: STAGES.length });
    });
});
