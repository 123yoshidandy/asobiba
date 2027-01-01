import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
import Shell from '../public/js/shell.js';
import { load } from '../public/js/storage.js';

// 音は画面（document）がないと用意できないので、置き換える
vi.mock('../public/js/music.js', () => ({ music: { play() {}, stopBgm() {} } }));

describe('面の進み', () => {
    it('2つのタブで遊んでも、あとから解いた側がもう一方の進みを戻さない', () => {
        const map = new Map();
        vi.stubGlobal('localStorage', { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)) });
        const record = vi.spyOn(Shell.prototype, 'record').mockImplementation(() => {});
        const tab = () => Object.assign(Object.create(UI.prototype), { progress: { easy: 1, normal: 1, strong: 1 } });
        const a = tab();
        const b = tab();
        a.state = { phase: 'clear', level: 'easy', stage: 5 };
        a.record();
        b.state = { phase: 'clear', level: 'normal', stage: 2 };
        b.record();
        expect(load('progress')).toMatchObject({ easy: 6, normal: 3 });
        record.mockRestore();
        vi.unstubAllGlobals();
    });
});
