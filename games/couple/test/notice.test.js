// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import UI from '../public/js/ui.js';
import { createGame, applyCommand } from '../public/js/game.js';

beforeEach(() => {
    const store = new Map();
    globalThis.localStorage = {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: key => store.delete(key)
    };
});

const make = extra => Object.assign(Object.create(UI.prototype), { selected: null, emptiedAt: new Map(), locked: false, toast: vi.fn() }, extra);

describe('手を戻したあと', () => {
    it('全部戻しても、手を動かした対局に数える（やめると負け）', () => {
        const ui = make({
            session: { seed: 1, elapsed: 0, hints: 0 }, game: createGame({ seed: 1 }), timerSince: null, hinted: [], render() {}
        });
        applyCommand(ui.game, { type: 'place', cell: ui.game.field.indexOf(null) });
        ui.undoMove();
        expect(ui.game.commands).toEqual([]);
        expect(ui.hasUnfinished()).toBe(true);
    });
});

describe('押しても動かせないところ', () => {
    it('山札がなくなったあとの空きは、理由を知らせる', () => {
        const ui = make({ game: { won: false, field: new Array(48).fill(null), stock: [], commands: [] } });
        ui.tapEmpty(0);
        expect(ui.toast).toHaveBeenCalledWith('山札がなくなったので、置く札はありません', 1800);
    });
});
