import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { advanceTo, snapshot } from '../public/js/game.js';

const make = (settings = {}) => definition.create({
    players: [{ id: 0, name: 'a', isCPU: false }, { id: 1, name: 'b', isCPU: true }],
    random: () => 0.25, settings: definition.settings.validate(settings, definition.settings.defaults()), now: 5000
});

describe('定義', () => {
    it('設定は決まった値に直る（古い・知らない値は ふつう・7点）', () => {
        expect(definition.settings.validate({ points: 99, level: 'hard' }, definition.settings.defaults())).toEqual({ points: 7, level: 'strong', pucks: 1, moving: false });
        expect(definition.settings.validate({ points: 11 }, { points: 7, level: 'easy' })).toEqual({ points: 11, level: 'easy', pucks: 1, moving: false });
    });
    it('保存から作り直したビューは、戻らないと決めた項目のほかは同じ', () => {
        const a = make();
        advanceTo(a, 600);
        const b = definition.restore(JSON.parse(JSON.stringify(definition.persist(a))));
        const kept = (view) => JSON.parse(JSON.stringify(view, (key, value) => (definition.notRestoredViewKeys.includes(key) ? undefined : value)));
        expect(definition.notRestoredViewKeys).toEqual(['events']);
        expect(kept(definition.view(b, 0))).toEqual(kept(definition.view(a, 0)));
    });
    it('保存して読み直しても、同じように進む（CPU の席が続く）', () => {
        const a = make({ level: 'strong' });
        advanceTo(a, 500);
        const saved = JSON.parse(JSON.stringify(definition.persist(a)));
        const b = definition.restore(saved);
        advanceTo(a, 1500);
        advanceTo(b, 1500);
        expect(snapshot(b)).toEqual(snapshot(a));
        expect(b.startedAt).toBe(5000);
    });
    it('ビューは JSON で変わらず、席ごとの you が入り、シードを含まない', () => {
        const g = make();
        const v = definition.view(g, 1);
        expect(JSON.parse(JSON.stringify(v))).toEqual(v);
        expect(v.you).toBe(1);
        expect(JSON.stringify(v)).not.toMatch(/seed/i);
        expect(definition.spectatorView(g).you).toBeNull();
    });
    it('期限は次のフレームの時刻。決着すると null', () => {
        const g = make();
        expect(definition.deadline(g)).toBeGreaterThan(5000);
        g.phase = 'over';
        expect(definition.deadline(g)).toBeNull();
    });
});
