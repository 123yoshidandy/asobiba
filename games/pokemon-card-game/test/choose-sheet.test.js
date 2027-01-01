import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createGameView } from '../public/js/game-view.js';
import { showPrompt } from '../public/js/ui/sheets.js';
import { CARDS } from '../public/js/card-data.js';
import { startedGame, arrange } from './helpers.js';

const byName = name => Object.values(CARDS).find(card => card.supported && card.name === name).id;

// 選択のダイアログの代わり（書き出した HTML のボタンだけを持つ）
function fakeDialog() {
    const buttons = [];
    const dialog = {
        open: false, dataset: {}, setAttribute() {}, showModal() { this.open = true; },
        set innerHTML(html) {
            buttons.length = 0;
            for (const [, attributes, label] of html.matchAll(/<button ([^>]*)>([^<]*)<\/button>/g)) {
                const data = Object.fromEntries([...attributes.matchAll(/data-([a-z-]+)(?:="([^"]*)")?/g)].map(([, key, value]) => [key, value ?? '']));
                const names = new Set();
                const button = {
                    dataset: data, textContent: label, disabled: false, names, pressed: null,
                    classList: { toggle: (name, on) => (on ? names.add(name) : names.delete(name)) },
                    setAttribute: (name, value) => { if (name === 'aria-pressed') button.pressed = value; },
                    closest: () => button
                };
                buttons.push(button);
            }
        },
        querySelector: selector => buttons.find(button => selector === `[${'data-submit'}]` && 'submit' in button.dataset) ?? null,
        querySelectorAll: selector => (selector === '[data-option]' ? buttons.filter(button => 'option' in button.dataset) : []),
        click: button => dialog.onclick({ target: button })
    };
    return dialog;
}

describe('選択肢を2つ以上選ぶ画面', () => {
    it('シャクヤ：押して選び直して「決定」で、番号の配列を答える。サイドの中身は出ない', () => {
        const game = startedGame(3);
        game.turn = 3;
        game.current = 0;
        const me = arrange(game, 0, { hand: [byName('シャクヤ'), 'basic-water-energy', 'basic-water-energy'], prizes: Array(6).fill('basic-fire-energy') });
        expect(game.applyCommand(0, { type: 'playTrainer', uid: me.hand[0].uid })).toBe(true);
        const { prompt } = createGameView(game, 0);
        expect(prompt.options).toEqual([1, 2, 3, 4, 5, 6].map(n => `サイド${n}枚目`));
        expect(JSON.stringify([prompt, createGameView(game, 1)])).not.toContain('basic-fire-energy');

        const dialog = fakeDialog();
        let answered = null;
        showPrompt(dialog, prompt, { onAnswer: answer => { answered = answer; }, onPeek() {}, onDetail() {} });
        const options = dialog.querySelectorAll('[data-option]');
        const submit = dialog.querySelector('[data-submit]');
        expect(submit.disabled).toBe(true);
        [4, 0, 2, 5].forEach(index => dialog.click(options[index])); // 4つ目は、上限なので選べない
        expect(options.map(button => button.pressed)).toEqual(['true', 'false', 'true', 'false', 'true', 'false']);
        dialog.click(options[4]); // 外して選び直す
        dialog.click(options[1]);
        expect([submit.textContent, submit.disabled, answered]).toEqual(['決定（3/3）', false, null]);
        dialog.click(submit);
        expect(answered).toEqual([0, 1, 2]);

        // オンラインの部屋と同じ受け口を通る
        let rejected = null;
        definition.actions.command({ game, seat: 0, message: { command: { type: 'answer', answer: answered } }, reject: reason => { rejected = reason; } });
        expect(rejected).toBeNull();
        expect(me.prizes.length).toBe(3);
    });
});
