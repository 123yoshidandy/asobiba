import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { recordResult } from '../client/user-stats.js';

// 使う分だけの DOM と localStorage のまね
const memory = new Map();
globalThis.localStorage = {
    getItem: (key) => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => memory.set(key, String(value)),
    removeItem: (key) => memory.delete(key),
    key: (i) => [...memory.keys()][i] ?? null,
    get length() { return memory.size; }
};

class Element {
    constructor(tag, { id = '', data = {}, text = '' } = {}) {
        Object.assign(this, { tagName: tag.toUpperCase(), id, dataset: data, textContent: text, className: '', style: {},
            children: [], parentElement: null, hidden: false, open: false, attributes: {}, listeners: {} });
        this.classList = { contains: (name) => this.className.split(' ').includes(name) };
    }
    appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
    remove() { this.parentElement.children = this.parentElement.children.filter(c => c !== this); }
    getAttribute(name) { return this.attributes[name] ?? null; }
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
    click() { if (!this.disabled) this.listeners.click?.forEach(fn => fn()); }
    all() { return this.children.flatMap(c => [c, ...c.all()]); }
    matches(selector) {
        const [, tag, mark, name] = selector.trim().match(/^([a-z]*)([#.]?)([\w-]*)$/);
        if (tag && this.tagName !== tag.toUpperCase()) return false;
        return mark === '#' ? this.id === name : mark === '.' ? this.classList.contains(name) : true;
    }
    querySelectorAll(selector) { return this.all().filter(e => selector.split(',').some(s => e.matches(s))); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}

const LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 欄のボタンを押すと、ゲームと同じように印を付け替えて設定を保存する
function segment(id, values, picked, onPick = () => {}) {
    const field = new Element('div', { id });
    for (const value of values) {
        const button = field.appendChild(new Element('button', { data: { value }, text: LABELS[value] ?? value }));
        button.attributes['aria-checked'] = String(value === picked);
        button.addEventListener('click', () => {
            field.children.forEach(b => { b.attributes['aria-checked'] = String(b === button); });
            onPick(value);
        });
    }
    return field;
}

let body, dialog, count;

function page({ level = 'normal', mode = 'cpu', dialogId = 'result', fieldId = 'cpu-level' } = {}) {
    body = new Element('body');
    body.appendChild(segment('mode', ['cpu', 'two'], mode));
    body.appendChild(segment(fieldId, ['easy', 'normal', 'strong'], level,
        (value) => memory.set('demo.settings', JSON.stringify({ level: value }))));
    dialog = body.appendChild(new Element('dialog', { id: dialogId }));
    globalThis.document = Object.assign(body, { createElement: (tag) => new Element(tag) });
}

// 対局が1つ終わって、結果の窓が少し後で開く
function finish(outcome, { id = `demo-${++count}`, game = 'demo' } = {}) {
    dialog.open = false;
    dialog.listeners.close?.splice(0).forEach(fn => fn());
    recordResult({ game, id, outcome });
    vi.advanceTimersByTime(400);
    dialog.open = true;
    vi.advanceTimersByTime(400);
    return dialog.querySelector('.netplay-level-suggest')?.children[0] ?? null;
}

beforeEach(() => { vi.useFakeTimers(); memory.clear(); count = 0; page(); });
afterEach(() => { vi.useRealTimers(); delete globalThis.document; });

describe('CPU の強さの勧め', () => {
    it('ログインしていなくても、3回続けて負けたら弱くするボタンを出し、押すと欄と控えが変わる', () => {
        memory.set('demo.settings.start', JSON.stringify({ level: 'normal', color: 1 }));
        expect(finish('loss')).toBeNull();
        expect(finish('loss')).toBeNull();
        const button = finish('loss');
        expect(button.textContent).toBe('CPU を弱くする');
        button.click();
        expect(button.textContent).toBe('次の対局から「やさしい」にします');
        expect(button.disabled).toBe(true);
        expect(JSON.parse(memory.get('demo.settings.start'))).toEqual({ level: 'easy', color: 1 });
    });

    it('3回続けて勝ったら強くするボタンを出す。押さなければ、次はもう3回続いてから', () => {
        finish('win');
        finish('win');
        expect(finish('win').textContent).toBe('CPU を強くする');
        expect(finish('win')).toBeNull();
        expect(finish('win')).toBeNull();
        expect(finish('win')).not.toBeNull();
    });

    it('引き分け・強さの変更で続きは切れ、同じ対局は1回だけ数える', () => {
        finish('loss');
        finish('loss');
        finish('draw');
        finish('loss');
        finish('loss', { id: 'same' });
        expect(finish('loss', { id: 'same' })).toBeNull();
        page({ level: 'strong' });
        expect(finish('loss')).toBeNull();
    });

    it('協力ゲームでは出さない', () => {
        for (let i = 0; i < 4; i++) expect(finish('loss', { game: 'hanabi' })).toBeNull();
    });

    it.each([
        ['いちばん弱い', { level: 'easy' }, 'loss'],
        ['いちばん強い', { level: 'strong' }, 'win'],
        ['2人で1台', { mode: 'two' }, 'loss'],
        ['窓が標準の形でない', { dialogId: 'end' }, 'loss'],
        ['欄が標準の形でない', { fieldId: 'difficulty' }, 'loss']
    ])('%sときは、画面を変えない', (_, options, outcome) => {
        page(options);
        for (let i = 0; i < 4; i++) expect(finish(outcome)).toBeNull();
        expect(dialog.children).toHaveLength(0);
    });
});
