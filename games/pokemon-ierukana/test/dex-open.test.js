import { describe, it, expect, vi } from 'vitest';

const get = vi.fn();
vi.mock('../public/js/shared-dex.js', async (original) => ({ ...await original(), createDexApi: () => ({ get }) }));
vi.mock('../public/js/dex-config.js', () => ({ GAME: 'pokemon-ierukana', getDexApiUrl: () => 'https://example.invalid' }));
vi.mock('../public/js/music.js', () => ({ music: { play() {} } }));
vi.mock('../public/js/pwa.mjs', () => ({ preventZoom() {}, registerServiceWorker() {} }));
vi.mock('../public/js/help-pictures.js', () => ({ renderHelpPictures() {} }));
vi.mock('../public/js/netplay/user-stats.js', () => ({ currentUser: () => 'あお', login: () => 'あお', recordResult() {} }));

// main.js が使う分だけの、画面の代わり
function fakeElement() {
    const classes = new Set();
    const handlers = {};
    const children = new Map();
    return {
        handlers, dataset: {}, value: '', hidden: false, textContent: '', open: false,
        classList: {
            add: (...names) => names.forEach(n => classes.add(n)),
            remove: (...names) => names.forEach(n => classes.delete(n)),
            toggle: (name, on = !classes.has(name)) => (on ? classes.add(name) : classes.delete(name)),
            contains: name => classes.has(name)
        },
        set className(value) { classes.clear(); value.split(' ').forEach(n => classes.add(n)); },
        addEventListener(type, handler) { handlers[type] = handler; },
        append() {}, appendChild() {}, setAttribute() {}, focus() {}, select() {}, showModal() {}, close() {}, scrollIntoView() {},
        querySelector(selector) { if (!children.has(selector)) children.set(selector, fakeElement()); return children.get(selector); },
        querySelectorAll: () => [],
        closest: () => null
    };
}

const elements = new Map();
const byId = id => { if (!elements.has(id)) elements.set(id, fakeElement()); return elements.get(id); };
vi.stubGlobal('document', { getElementById: byId, createElement: fakeElement, createDocumentFragment: fakeElement, querySelectorAll: () => [], addEventListener() {}, hidden: false });
vi.stubGlobal('window', {});
vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
await import('../public/js/main.js');

describe('共有図鑑を開く途中で窓を閉じたとき', () => {
    const view = { createdAt: 1, updatedAt: 1, entries: [] };
    const submit = () => byId('dex-open-form').handlers.submit({ preventDefault() {} });

    it('あとから返事が届いても、共有図鑑に切り替わらない', async () => {
        for (const close of [() => byId('close-dex').handlers.click(), () => byId('dex-modal').handlers.click({ target: byId('dex-modal') })]) {
            let reply;
            get.mockImplementationOnce(() => new Promise(resolve => { reply = resolve; }));
            submit();
            close();
            reply(view);
            await new Promise(resolve => setTimeout(resolve));
            expect(window.__app.shared).toBeNull();
        }
    });

    it('閉じなければ、返事が届いたら開く', async () => {
        get.mockResolvedValue(view);
        submit();
        await new Promise(resolve => setTimeout(resolve));
        expect(window.__app.shared).not.toBeNull();
        byId('home').handlers.click();
    });
});
