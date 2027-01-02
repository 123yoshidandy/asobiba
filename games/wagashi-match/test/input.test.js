import { describe, it, expect, vi, afterEach } from 'vitest';
import UI from '../public/js/ui.js';

vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));

// 画面の作り（DOM）は使わず、本物の bind() で付いた受け口に出来事を送る
function node() {
    const listeners = {};
    return {
        listeners, open: false, hidden: false,
        addEventListener: (type, fn) => (listeners[type] ??= []).push(fn),
        emit: (type, event = {}) => (listeners[type] ?? []).forEach(fn => fn(event))
    };
}

function screen() {
    const window = node();
    const document = Object.assign(node(), { getElementById: () => node(), querySelectorAll: () => [] });
    vi.stubGlobal('window', window);
    vi.stubGlobal('document', document);
    const els = Object.fromEntries(['title', 'game', 'board', 'modeSeg', 'start', 'resume', 'daily', 'hint', 'menu', 'menuDialog', 'help', 'restart', 'newGame', 'finishNow', 'result', 'again'].map(name => [name, node()]));
    const ui = Object.create(UI.prototype);
    Object.assign(ui, { els, metrics: { size: 50 }, busy: false, drag: null });
    ui.bind();
    return { ui, els, window, document };
}

const down = (cell, pointerId, x, y) => ({ button: 0, pointerId, clientX: x, clientY: y, target: { closest: () => ({ dataset: { cell: String(cell) } }) } });

afterEach(() => vi.unstubAllGlobals());

describe('盤の指', () => {
    it('別の指の動きや離しは、なぞり・タップにしない', () => {
        const { ui, els } = screen();
        ui.trySwap = vi.fn();
        ui.onTap = vi.fn();
        ui.setSelected = () => {};
        els.board.emit('pointerdown', down(0, 1, 25, 25));
        els.board.emit('pointerdown', down(24, 2, 175, 175));
        els.board.emit('pointermove', { pointerId: 1, clientX: 26, clientY: 25 });
        els.board.emit('pointerup', { pointerId: 1 });
        expect(ui.trySwap).not.toHaveBeenCalled();
        expect(ui.onTap).not.toHaveBeenCalled();
        els.board.emit('pointerup', { pointerId: 2 });
        expect(ui.onTap).toHaveBeenCalledWith(24);
    });
});

describe('時間制限の時計', () => {
    it('画面が見えたまま操作がほかへ移ったら止め、戻ったら進める', () => {
        const { ui, window } = screen();
        Object.assign(ui, { session: { elapsed: 0, done: false, online: true }, race: null, game: { mode: 'time', over: false }, timerSince: null, timerArmed: false, covered: false });
        ui.startTimer();
        window.emit('blur');
        expect(ui.timerSince).toBeNull();
        window.emit('focus');
        expect(ui.timerSince).not.toBeNull();
    });
});
