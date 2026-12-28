import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { createDuel, chooseDuel, placerOf } from '../public/js/duel.js';

// 対戦の画面が使う分だけの小さな DOM
class FakeElement {
    constructor() {
        Object.assign(this, { children: [], dataset: {}, attrs: {}, listeners: {}, hidden: false, disabled: false, open: false, text: '', className: '' });
        const classes = new Set();
        this.classList = { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)), contains: (name) => classes.has(name) };
        const props = {};
        this.style = { setProperty: (name, value) => { props[name] = value; }, props };
    }
    get childElementCount() { return this.children.length; }
    get textContent() { return this.text; }
    set textContent(value) { this.text = String(value); this.children = []; }
    set innerHTML(html) {
        this.children = [...html.matchAll(/<(i|button)\b[^>]*>/g)].map(([tag]) => {
            const child = new FakeElement();
            const cell = tag.match(/data-cell="(\d+)"/);
            if (cell) child.dataset.cell = cell[1];
            return child;
        });
    }
    append(...nodes) { this.children.push(...nodes); }
    setAttribute(name, value) { this.attrs[name] = value; }
    addEventListener(type, listener) { (this.listeners[type] ??= []).push(listener); }
    fire(type, event = {}) { for (const listener of this.listeners[type] ?? []) listener({ target: this, ...event }); }
    closest() { return this; }
    showModal() { this.open = true; }
    close() { this.open = false; }
}

let DuelView;
let elements;
let view;
let ui;
const $ = (id) => (elements[id] ??= new FakeElement());
const pad = () => ['up', 'left', 'right', 'down'].map(dir => $(`pad-${dir}`));
const values = () => [2, 4].map(v => $(`value-${v}`));

// 画面の部品は読み込むときに document を使う（音の準備）ので、先に置いてから読み込む
beforeAll(async () => {
    vi.stubGlobal('document', { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, body: {} });
    vi.stubGlobal('MutationObserver', class { observe() {} });
    ({ default: DuelView } = await import('../public/js/duel-ui.js'));
});
beforeEach(() => {
    elements = {};
    pad().forEach((button, i) => { button.dataset.duelDir = ['up', 'left', 'right', 'down'][i]; });
    values().forEach((button, i) => { button.dataset.value = String([2, 4][i]); });
    vi.stubGlobal('document', {
        getElementById: $,
        createElement: () => new FakeElement(),
        querySelector: () => (Object.values(elements).find(el => el.open) ?? null),
        querySelectorAll: (selector) => (selector.startsWith('#duel-dpad') ? pad() : values())
    });
    vi.stubGlobal('ResizeObserver', class { observe() {} });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
    ui = { settings: { foe: 'human' }, closeDialogs: () => { $('duel-result').open = false; }, showDuel: () => { $('screen-duel').hidden = false; }, toast() {} };
    view = new DuelView(ui);
});
afterEach(() => {
    view.stop();
    vi.unstubAllGlobals();
});

const press = (i) => $('duel-cells').fire('click', { target: $('duel-cells').children[i] });
const move = (dir) => $(`pad-${dir}`).fire('click');
// 盤に出ているタイルを [マスの番号, 数] にする
const shown = () => $('duel-tiles').children.map(el => [
    Number(el.style.props['--y']) * 4 + Number(el.style.props['--x']), Number(el.children[0].textContent)
]);
const expected = () => view.game.board.flatMap((value, i) => (value ? [[i, value]] : []));

describe('置く側と動かす側の対戦の画面', () => {
    it('始めは16マスがすべて押せて、タイルはない', () => {
        view.open(createDuel({ seed: 2 }), 'human');
        expect($('duel-cells').children).toHaveLength(16);
        expect($('duel-bg').children).toHaveLength(16);
        expect($('duel-cells').children.filter(c => !c.disabled)).toHaveLength(16);
        expect(shown()).toEqual([]);
        expect($('duel-status').textContent).toContain('1人目の番');
        expect($('duel-values').hidden).toBe(false);
        expect($('duel-dpad').hidden).toBe(true);
    });

    it('押したマスに選んだ数が置かれ、2枚置くと向きのボタンに替わる', () => {
        view.open(createDuel({ seed: 2 }), 'human');
        press(6);
        $('duel-values').fire('click', { target: $('value-4') });
        press(13);
        expect(shown()).toEqual([[6, 2], [13, 4]]);
        expect($('duel-values').hidden).toBe(true);
        expect($('duel-dpad').hidden).toBe(false);
        expect($('duel-cells').children.every(c => c.disabled)).toBe(true);
    });

    it('埋まったマスを押しても局面は変わらない', () => {
        view.open(createDuel({ seed: 2 }), 'human');
        press(0);
        press(0);
        expect(view.game.commands).toHaveLength(1);
        expect($('duel-cells').children[0].disabled).toBe(true);
    });

    it('盤を左へなぞると、タイルが左の列に寄る', () => {
        view.open(createDuel({ seed: 2 }), 'human');
        press(3);
        press(6);
        $('duel-stage').fire('pointerdown', { pointerId: 1, clientX: 200, clientY: 100 });
        $('duel-stage').fire('pointermove', { pointerId: 1, clientX: 120, clientY: 105 });
        expect(shown()).toEqual([[0, 2], [4, 2]]);
        expect(shown()).toEqual(expected());
    });

    it('CPU の番は人が押せず、少し待つと CPU が置く。待ったは自分の手の前まで戻す', () => {
        vi.useFakeTimers();
        view.open(createDuel({ seed: 2 }), 'normal'); // 1回目は自分（席0）が置く
        press(0);
        press(1);
        expect($('duel-status').textContent).toContain('CPUの番');
        press(5);
        expect(view.game.commands).toHaveLength(2);
        vi.advanceTimersByTime(500);
        expect(view.game.commands).toHaveLength(3);
        expect(shown()).toEqual(expected());
        $('duel-undo').fire('click');
        expect(view.game.commands).toHaveLength(1);
        expect(shown()).toEqual([[0, 2]]);
        view.stop();
        vi.useRealTimers();
    });

    it('役を入れ替えて2回遊び切ると、両方の点を出した結果が開く', () => {
        view.open(createDuel({ seed: 3 }), 'human');
        let steps = 0;
        while (!view.game.over && steps++ < 1500) view.play(chooseDuel(view.game, 'easy'));
        expect(view.game.over).toBe(true);
        expect($('duel-result').open).toBe(true);
        expect($('duel-result-list').children).toHaveLength(4);
        expect(shown()).toEqual(expected());
        expect($('duel-status').textContent).toBe('対戦は終わりです');
        expect($('duel-cells').children.every(c => c.disabled)).toBe(true);
    });

    it('終わったあとに待ったして打ち直しても、CPU との成績は1回だけ数える', () => {
        vi.useFakeTimers();
        const store = new Map();
        vi.stubGlobal('localStorage', { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)), removeItem: (key) => store.delete(key) });
        view.open(createDuel({ seed: 3 }), 'easy');
        const playOut = () => {
            let steps = 0;
            while (!view.game.over && steps++ < 1500) view.apply(chooseDuel(view.game, 'easy'));
        };
        playOut();
        view.undo();
        expect(view.game.over).toBe(false);
        playOut();
        expect(view.game.over).toBe(true);
        expect(view.recordText('easy')).toContain('と 1回');
        view.stop();
        vi.useRealTimers();
    });

    it('オンラインは自分の番だけ送り、待った・ヒント・新しい対戦を隠す', () => {
        const sent = [];
        const game = createDuel({ seed: 2 });
        const seat = placerOf(game);
        view.showOnline({ ...game, seat, names: ['あお', 'あか'] }, (command) => sent.push(command));
        press(9);
        expect(sent).toEqual([{ type: 'place', i: 9, value: 2 }]);
        expect(shown()).toEqual([]);
        expect(['duel-undo', 'duel-hint', 'duel-new'].every(id => $(id).hidden)).toBe(true);
        expect($(`duel-name-${seat}`).textContent).toContain('（あなた）');

        view.showOnline({ ...game, seat: 1 - seat, names: ['あお', 'あか'] }, (command) => sent.push(command));
        press(9);
        expect(sent).toHaveLength(1);
    });
});
