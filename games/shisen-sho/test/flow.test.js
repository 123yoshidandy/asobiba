// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, beforeEach } from 'vitest';
import UI from '../public/js/ui.js';
import { createGame, applyCommand, legalPairs, shufflesLeft } from '../public/js/game.js';

beforeEach(() => {
    const store = new Map();
    globalThis.localStorage = {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: key => store.delete(key)
    };
});

// 画面の部品を持たない UI
const bare = (fields) => Object.assign(Object.create(UI.prototype), { armed: null, locked: false, race: null }, fields);
const button = () => ({ textContent: 'ゲーム開始' });

describe('二度押しの確かめ', () => {
    it('続けざまの指の2回目は無視し、キーボードは通す', () => {
        const ui = bare();
        const el = button();
        let runs = 0;
        const press = detail => ui.confirmTwice(el, { detail }, true, 'やめて新しく？', () => runs++);
        press(1);
        expect(el.textContent).toBe('やめて新しく？');
        press(1);
        expect(runs).toBe(0);
        press(0);
        expect(runs).toBe(1);
        expect(el.textContent).toBe('ゲーム開始');
    });

    it('失うものがなければ、1回で進む', () => {
        let runs = 0;
        bare().confirmTwice(button(), { detail: 1 }, false, 'やめて新しく？', () => runs++);
        expect(runs).toBe(1);
    });
});

// 消し進めて、並べ替えが要る局面を作る
function stuckGame() {
    for (let seed = 1; seed < 500; seed++) {
        const game = createGame({ seed, size: 'small', maxShuffles: 3 });
        let pairs = legalPairs(game);
        while (pairs.length) {
            applyCommand(game, { type: 'remove', a: pairs.at(-1).a, b: pairs.at(-1).b });
            pairs = legalPairs(game);
        }
        if (!game.won && shufflesLeft(game) > 0) return game;
    }
    throw new Error('詰まる局面がありません');
}

describe('並べ替えのあとの「元に戻す」', () => {
    it('戻した先に組がなければ、もう1手戻す', () => {
        const game = stuckGame();
        const moves = game.commands.length;
        applyCommand(game, { type: 'shuffle' });
        const noop = () => {};
        const ui = bare({ game, session: { mode: 'free' }, autoToken: 0, els: { pathLayer: { replaceChildren: noop } }, clearHint: noop, setSelected: noop, render: noop, persist: noop });
        ui.undoMove();
        expect(ui.game.commands.length).toBe(moves - 1);
        expect(legalPairs(ui.game).length).toBeGreaterThan(0);
    });
});
