// 勝ち抜きの3戦の合間の保存。画面の代わりを渡して確かめる
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createStageScreen } from '../public/js/stage-screen.js';
import { stageById, loadProgress, PROGRESS_KEY } from '../public/js/stages.js';
import { decodeTactic } from '../public/js/codec.js';
import { SOLUTIONS } from './stage-solutions.js';
import { KEYS, store } from '../public/js/storage.js';
import { builtinTactic } from '../public/js/cpu-tactics.js';
import { ENGINE_VERSION } from '../public/js/battle.js';

describe('勝ち抜きの3戦の合間', () => {
    const data = new Map();
    let nodes;
    let played;
    let screen;
    const element = () => {
        const listeners = {};
        return {
            innerHTML: '', textContent: '', hidden: false, scrollTop: 0, open: false, classList: { toggle() {} },
            addEventListener: (type, fn) => { listeners[type] = fn; },
            showModal() { this.open = true; }, close() { this.open = false; }, querySelector: () => null,
            go(go) { listeners.click({ detail: 0, target: { closest: () => ({ dataset: { go } }) } }); }
        };
    };
    const $ = (id) => nodes.get(id) ?? nodes.set(id, element()).get(id);
    const stage = stageById('wave');
    const tactic = decodeTactic(SOLUTIONS.wave); // 3戦全勝する戦術
    const record = (index) => ({ engine: ENGINE_VERSION, seed: stage.seeds[index], tactics: [tactic, stage.tactic] });
    const start = (index) => {
        expect(screen.resume({ id: 'wave', index }, record(index), 0)).toBe(true);
        return played.at(-1).stage;
    };

    beforeEach(() => {
        data.clear();
        nodes = new Map();
        played = [];
        vi.stubGlobal('document', { getElementById: $ });
        vi.stubGlobal('localStorage', {
            getItem: (k) => data.get(k) ?? null,
            setItem: (k, v) => data.set(k, String(v)),
            removeItem: (k) => data.delete(k)
        });
        screen = createStageScreen({ play: (options) => played.push(options), showScene: () => {}, editTactic: () => {}, sound: () => {} });
    });
    afterEach(() => vi.unstubAllGlobals());

    it('1戦が終わると、次の戦いを同じ形で残し、「続きから」で同じシードから始まる', () => {
        screen.keepNext(start(0));
        const save = store.load(KEYS.save);
        expect(save).toMatchObject({ kind: 'battle', tick: 0, stage: { id: 'wave', index: 1 }, record: { seed: stage.seeds[1] } });
        expect(screen.resume(save.stage, save.record, save.tick)).toBe(true);
        expect(played.at(-1).stage.index).toBe(1);
    });

    it('最後の戦いと、見直しの戦いは残さない', () => {
        screen.keepNext(start(2));
        screen.keepNext({ ...start(0), replay: true });
        expect(store.load(KEYS.save)).toBeNull();
    });

    it('星は、最後の戦いが決着した時点で記録し、結果を開いても二重に記録しない', () => {
        screen.settle(start(0));
        expect(loadProgress()).toEqual({});
        const state = start(2);
        screen.settle(state);
        expect(loadProgress()).toEqual({ wave: 3 });
        expect(data.has(PROGRESS_KEY)).toBe(true);
        data.delete(PROGRESS_KEY);
        screen.showResult(state);
        expect(data.has(PROGRESS_KEY)).toBe(false);
    });

    it('合間の窓で「戦術を直す」を押すと消し、ほかの対戦の保存は残す', () => {
        const state = start(0);
        screen.keepNext(state);
        screen.showResult(state);
        $('stage-result-buttons').go('edit');
        expect(store.load(KEYS.save)).toBeNull();
        const other = { kind: 'battle', tick: 10 };
        store.save(KEYS.save, other);
        screen.showResult(state);
        $('stage-result-buttons').go('edit');
        expect(store.load(KEYS.save)).toEqual(other);
    });
});
