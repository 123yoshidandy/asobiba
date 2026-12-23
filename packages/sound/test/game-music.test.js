import { afterEach, describe, expect, it } from 'vitest';
import { loadEngine } from '../tools/lint-songs.mjs';

const sandbox = {};
const Sound = loadEngine([], sandbox);
Sound.register('game-music-test', { songs: {} });

// ボタンと body の代わり。redraw で、あとから描かれたボタンを足す
function page(saved) {
    const store = new Map(saved ? [['game.sound', JSON.stringify(saved)]] : []);
    const clicks = [];
    let redraw = () => {};
    const button = (type = 'button') => {
        const attributes = { 'aria-pressed': 'true' };
        return { type, checked: true, attributes, getAttribute: name => attributes[name], setAttribute: (name, value) => { attributes[name] = value; }, closest: selector => selector === '.sound-toggle' };
    };
    const buttons = [button(), button('checkbox')];
    Object.assign(sandbox, {
        window: {},
        navigator: {},
        localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) },
        document: {
            hidden: false, body: {}, removeEventListener() {},
            addEventListener: (type, listener) => { if (type === 'click') clicks.push(listener); },
            querySelectorAll: () => buttons
        },
        MutationObserver: class { constructor(callback) { redraw = callback; } observe() {} }
    });
    return { store, buttons, button, click: target => clicks.forEach(listener => listener({ target })), redraw: () => redraw() };
}

afterEach(() => Object.keys(sandbox).filter(key => ['window', 'navigator', 'localStorage', 'document', 'MutationObserver'].includes(key)).forEach(key => delete sandbox[key]));

describe('setupGameMusic（ゲームの「サウンド」のボタン）', () => {
    const setup = () => Sound.setupGameMusic({ library: 'game-music-test', storageKey: 'game.sound' });

    it('保存の ON/OFF を、ボタンの表示（aria-pressed・checked）に合わせる', () => {
        const { buttons } = page({ effects: false, bgm: false, version: 2 });
        setup();
        expect(buttons[0].attributes['aria-pressed']).toBe('false');
        expect(buttons[1].checked).toBe(false);
    });

    it('ボタンを押すと、まとめて切り替えて保存する。ほかの場所を押しても変わらない', () => {
        const { buttons, store, click } = page();
        const music = setup();
        click({ closest: () => null });
        expect(music.getSettings()).toEqual({ effects: true, bgm: true });
        click(buttons[0]);
        expect(JSON.parse(store.get('game.sound'))).toMatchObject({ effects: false, bgm: false });
        expect(buttons[0].attributes['aria-pressed']).toBe('false');
    });

    it('あとから描かれたボタンにも合わせる', () => {
        const { buttons, button, redraw } = page({ effects: false, bgm: false, version: 2 });
        setup();
        buttons.push(button());
        redraw();
        expect(buttons[2].attributes['aria-pressed']).toBe('false');
    });

    it('createPlayer を差し替えていれば、差し替えたほうで作る（画面の検査が使う）', () => {
        page();
        const create = Sound.createPlayer;
        let called = 0;
        Sound.createPlayer = (options) => { called++; return create(options); };
        try {
            setup();
        } finally {
            Sound.createPlayer = create;
        }
        expect(called).toBe(1);
    });
});
