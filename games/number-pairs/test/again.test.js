import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
import * as rules from '../public/js/game.js';

// 音は画面（document）がないと用意できないので、置き換える
vi.mock('../public/js/music.js', () => ({ music: { play() {}, stopBgm() {} } }));

describe('続きから遊んだあとの「もう一度」', () => {
    it('タイトルの選択でなく、今の回と同じ遊び方で始める', () => {
        const ui = Object.assign(Object.create(UI.prototype), {
            rules, level: 'easy', state: { level: 'strong' },
            enter(state) { this.state = state; },
            addLog() {}
        });
        ui.startGame();
        expect(ui.state).toMatchObject({ level: 'strong' });
    });
});

describe('1手もない所まで戻したとき', () => {
    it('戻したあとの局面を保存し直す（続きからで、戻す前に返らない）', () => {
        const map = new Map();
        vi.stubGlobal('localStorage', { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) });
        const state = rules.createGame({ level: 'easy', seed: 1 });
        const ui = Object.assign(Object.create(UI.prototype), {
            state, playing: () => true, render() {}, updateHud() {}, addLog() {}, toast() {}, startLoop() {}
        });
        const move = rules.suggest(state);
        ui.command({ type: 'pair', a: move.a, b: move.b });
        ui.command({ type: 'undo' });
        expect(JSON.parse(map.get('number-pairs.save')).log).toEqual([]);
        vi.unstubAllGlobals();
    });
});
