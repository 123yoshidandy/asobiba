import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { FISCHER_PRESETS } from '../src/clock-kit.js';

// safe-storage.js は写した先にある部品なので、import を外して、代わりの値を渡して読み込む
const source = readFileSync(new URL('../src/clock-ui.js', import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '')
    .replace(/^export /gm, '');
const withClockUI = new Function('FISCHER_PRESETS', 'loadJson', 'saveJson', `${source}\nreturn withClockUI;`)(
    FISCHER_PRESETS, (key, fallback) => fallback, () => true);

// 持ち時間を使い、人と CPU が打っている対局
const game = ({ seat = 0, cpu = [false, true] } = {}) => ({ clockSeat: () => seat, players: cpu.map(isCPU => ({ isCPU })) });

// 画面のコードを動かすための、最小の代わり
function setup({ controller } = {}) {
    const handlers = {};
    const listen = (name) => (type, handler) => { (handlers[`${name}:${type}`] ??= []).push(handler); };
    const page = { hidden: false, dialog: null };
    vi.stubGlobal('window', { addEventListener: listen('window') });
    vi.stubGlobal('document', {
        get hidden() { return page.hidden; },
        addEventListener: listen('document'),
        querySelector: (selector) => (selector === 'dialog[open]' ? page.dialog : null),
        getElementById: () => ({}), createElement: () => ({}), head: { append() {} }
    });
    vi.stubGlobal('setInterval', () => 0);
    const UI = withClockUI(class {}, { game: 'test' });
    UI.prototype.mountClockPicker = () => {};
    const ui = new UI();
    ui.controller = controller ?? { pause: vi.fn(), resume: vi.fn(), game: game() };
    const emit = (key) => (handlers[key] ?? []).forEach(handler => handler());
    const hide = (hidden) => { page.hidden = hidden; emit('document:visibilitychange'); };
    return { ui, page, emit, hide };
}

describe('画面を離れたときの時計', () => {
    it('blur で止まり、focus で続く', () => {
        const { ui, emit } = setup();
        emit('window:blur');
        expect(ui.controller.pause).toHaveBeenCalledTimes(1);
        emit('window:focus');
        expect(ui.controller.resume).toHaveBeenCalledTimes(1);
    });

    it('blur と隠れる知らせの両方が届いても、止めるのも再開も1回', () => {
        const { ui, emit, hide } = setup();
        emit('window:blur');
        hide(true);
        emit('window:focus'); // 隠れたままでは再開しない
        expect(ui.controller.resume).not.toHaveBeenCalled();
        hide(false);
        emit('window:focus');
        expect(ui.controller.pause).toHaveBeenCalledTimes(1);
        expect(ui.controller.resume).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['持ち時間なし（時計が進んでいない）', game({ seat: null })],
        ['CPU どうし', game({ cpu: [true, true] })]
    ])('%sでは blur で止まらない。そのあと隠れたら止まる', (title, board) => {
        const { ui, emit, hide } = setup();
        ui.controller.game = board;
        emit('window:blur');
        expect(ui.controller.pause).not.toHaveBeenCalled();
        hide(true);
        expect(ui.controller.pause).toHaveBeenCalledTimes(1);
        hide(false);
        expect(ui.controller.resume).toHaveBeenCalledTimes(1);
    });

    it('窓が開いていれば、閉じたときに1回だけ再開する', () => {
        const { ui, page, emit, hide } = setup();
        const closers = [];
        hide(true);
        page.dialog = { addEventListener: (type, handler) => closers.push(handler) };
        hide(false);
        emit('window:focus');
        expect(ui.controller.resume).not.toHaveBeenCalled();
        expect(closers).toHaveLength(1);
        page.dialog = null;
        closers[0]();
        expect(ui.controller.resume).toHaveBeenCalledTimes(1);
    });

    it('オンラインの対局（pause・resume が何もしない）は止まらない', () => {
        // オンラインのコントローラーは game を持たない
        const running = { isOnline: true, clockMoving: true, pause() {}, resume() {} };
        const { emit } = setup({ controller: running });
        emit('window:blur');
        emit('window:focus');
        expect(running.clockMoving).toBe(true);
    });
});
