// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, beforeEach } from 'vitest';
import UI from '../public/js/ui.js';
import { createGame } from '../public/js/game.js';

let store;
beforeEach(() => {
    store = new Map();
    globalThis.localStorage = {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: key => store.delete(key)
    };
});

// 画面を持たない UI。called は、呼んだ画面の操作の名前
const open = (fields = {}) => {
    const called = [];
    const ui = Object.assign(Object.create(UI.prototype), fields);
    for (const name of ['startFree', 'resumeFree', 'closeDialogs', 'stopTimer', 'hideTiles', 'setLocked', 'clearHint', 'persist', 'toast', 'setSelected']) ui[name] = () => called.push(name);
    return { ui, called };
};

describe('結果の窓の主のボタン', () => {
    it('途中の対局があるときは、負けにして始めず、続きに戻る', () => {
        store.set('mahjong-solitaire.save', JSON.stringify({ seed: 1, layout: 'small', commands: [] }));
        const { ui, called } = open();
        ui.playAgain();
        expect(called).toContain('resumeFree');
        expect(called).not.toContain('startFree');
    });

    it('途中の対局がなければ、新しく始める', () => {
        const { ui, called } = open();
        ui.playAgain();
        expect(called).toEqual(['startFree']);
    });
});

describe('ヒントの数え方', () => {
    const ask = async (change) => {
        const game = createGame({ seed: 1, layout: 'small' });
        change(game);
        const { ui } = open({ game, locked: false, session: { hints: 0 }, hinted: [], tileEls: [] });
        await ui.showHint();
        return ui.session.hints;
    };

    it('手も戻す数も出せないときは、数えない', async () => {
        // 全部の牌を別の絵柄にすると、取れるペアがない
        expect(await ask(game => { game.tiles = game.tiles.map((_, i) => i); })).toBe(0);
    });
});
