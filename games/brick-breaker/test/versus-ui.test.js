import { describe, it, expect, vi } from 'vitest';

// 画面のコードを動かすための、最小の代わり
const handlers = {};
const on = (name) => (type, handler) => { (handlers[`${name}:${type}`] ??= []).push(handler); };
const emit = (key, event = {}) => (handlers[key] ?? []).forEach(handler => handler(event));
const context = new Proxy({}, { get: (target, key) => target[key] ?? (() => ({ addColorStop() {}, width: 0 })), set: (target, key, value) => { target[key] = value; return true; } });
const elements = {};
const element = (id) => (elements[id] ??= {
    classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, querySelectorAll: () => [],
    hidden: id === 'screen-versus', open: false, style: {}, textContent: '',
    addEventListener: on(id), getContext: () => context, setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 360, height: 480 }),
    showModal() { this.open = true; }, close() { this.open = false; }
});
const openDialogs = () => Object.values(elements).filter(e => e.open);
let next = null;
globalThis.MutationObserver = class { observe() {} };
globalThis.window = { addEventListener: on('window'), devicePixelRatio: 1, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.document = {
    getElementById: element, documentElement: element('root'), head: element('head'), body: element('body'), createElement: () => element('made'),
    hidden: false, addEventListener: on('document'),
    querySelector: () => openDialogs()[0] ?? null,
    querySelectorAll: (selector) => (selector === 'dialog[open]' ? openDialogs() : [])
};
globalThis.requestAnimationFrame = (callback) => { next = callback; return 1; };
globalThis.cancelAnimationFrame = () => {};
const { music } = await import('../public/js/music.js');
vi.spyOn(music, 'play').mockImplementation(() => {});
const { setupVersus } = await import('../public/js/versus-ui.js');

const versus = setupVersus({ settings: { difficulty: 'normal' }, showTitle() {} });
let now = performance.now();
const advance = (frames) => { for (let i = 0; i < frames; i++) next(now += 1000 / 60); };
// CPU が打ち出す番にして、何フレームで球が動くかを見る
const starts = () => {
    versus.start('normal');
    now = performance.now();
};
let launches = 0;
music.play.mockImplementation((name) => { if (name === 'launch') launches++; });
const serve = () => {
    emit('versus-area:pointerdown', { pointerId: 1, clientX: 180, clientY: 400, preventDefault() {} });
    emit('versus-area:pointerup', { pointerId: 1 });
};

describe('2人で打ち合う：画面を離れたときの一時停止', () => {
    for (const [title, key] of [['ほかの画面に移る', 'window:blur'], ['裏に回る', 'document:visibilitychange']]) {
        it(`${title}と止まり、「再開」を押すまで動かず、押したあとは数えてから動く`, () => {
            starts();
            launches = 0;
            serve();
            expect(launches).toBe(1);
            advance(10);
            document.hidden = key.startsWith('document');
            emit(key);
            document.hidden = false;
            expect(element('versus-paused').open).toBe(true);
            const draws = [];
            context.arc = (x, y) => draws.push(`${x},${y}`);
            advance(1);
            const held = draws.at(-1);
            advance(300);
            expect(draws.at(-1)).toBe(held);
            emit('versus-resume:click');
            advance(100);           // 2秒の数えの間
            expect(draws.at(-1)).toBe(held);
            advance(40);
            expect(draws.at(-1)).not.toBe(held);
        });
    }
});
