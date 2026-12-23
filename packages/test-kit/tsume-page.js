/**
 * 詰め問題の画面（public/js/tsume-ui.js）を、DOM の代わりの部品の上で動かすための道具
 *
 * 画面は「id で部品を引き、innerHTML を書き、クリックを聞く」だけなので、その分だけをまねる
 * 応手と答えの再生のタイマーは、ここで預かって手で進める（画面を離れたあとに残っていないかも確かめられる）
 */

class Element {
    constructor(id) {
        this.id = id;
        this.listeners = {};
        this.hidden = false;
        this.disabled = false;
        this.open = false;
        this.innerHTML = '';
        this.textContent = '';
        this.className = '';
        this.classList = { toggle: () => {}, add: () => {}, remove: () => {} };
    }

    addEventListener(type, listener) {
        (this.listeners[type] ??= []).push(listener);
    }

    emit(type, event = {}) {
        for (const listener of this.listeners[type] ?? []) listener(event);
    }

    showModal() {
        this.open = true;
    }

    close() {
        if (!this.open) return;
        this.open = false;
        this.emit('close');
    }
}

export function createTsumePage() {
    const elements = new Map();
    const element = (selector) => {
        if (!elements.has(selector)) elements.set(selector, new Element(selector.slice(1)));
        return elements.get(selector);
    };
    const store = new Map();
    const timers = new Map();
    let seq = 0;

    globalThis.document = {
        querySelector: element,
        querySelectorAll: () => [...elements.values()].filter(el => el.open),
        addEventListener: () => {}
    };
    globalThis.localStorage = {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: key => store.delete(key)
    };
    globalThis.setTimeout = (fn) => {
        timers.set(++seq, fn);
        return seq;
    };
    globalThis.clearTimeout = (id) => { timers.delete(id); };

    // 部品を押す。data を渡すと、その data-* を持つ中の部品を押したことにする
    const click = (selector, data = null) => {
        const el = element(selector);
        if (el.disabled) return;
        const target = data && { dataset: data, closest: () => target };
        el.emit('click', { target: target ?? { closest: () => null } });
    };

    // いちばん先に予約したタイマーを1つ進める
    const tick = () => {
        const [id, fn] = timers.entries().next().value ?? [];
        if (!fn) return false;
        timers.delete(id);
        fn();
        return true;
    };

    return { element, click, tick, store, pending: () => timers.size };
}
