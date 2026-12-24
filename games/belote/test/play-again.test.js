// 結果の「もう一度」は、終わった対局を始めたときの設定で始める
// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, beforeEach } from 'vitest';
import UI from '../public/js/ui.js';

beforeEach(() => {
    const store = new Map();
    globalThis.localStorage = {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: key => store.delete(key)
    };
});

const open = () => {
    const started = [];
    const ui = Object.assign(Object.create(UI.prototype), { startGame: setup => started.push(setup) });
    return { ui, started };
};

describe('もう一度', () => {
    it('タイトルで選び直しても、始めたときの設定で始め、選びは変えない', () => {
        const { ui, started } = open();
        ui.settings = { level: 'strong', target: 501 };
        ui.newGame();
        const chosen = { level: 'easy', target: 1001 };
        ui.settings = chosen;
        ui.playAgain();
        expect(started[1].level).toBe(started[0].level);
        expect(started[1].options).toEqual(started[0].options);
        expect(ui.settings).toBe(chosen);
        expect(chosen).toEqual({ level: 'easy', target: 1001 });
    });

    it('控えがなければ、今の選びで始める', () => {
        const { ui, started } = open();
        ui.settings = { level: 'easy', target: 1001 };
        ui.playAgain();
        expect(started).toHaveLength(1);
    });
});
