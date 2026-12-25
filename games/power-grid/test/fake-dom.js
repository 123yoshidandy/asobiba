import { vi } from 'vitest';

// 地図の描画と ui.js の読み込みに要る分だけの、小さな DOM
export class FakeElement {
    constructor(tag = 'div') {
        Object.assign(this, { tag, attrs: {}, children: [], textContent: '', style: {}, classList: { add() {}, remove() {}, toggle() {} } });
    }

    setAttribute(name, value) { this.attrs[name] = String(value); }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = [...nodes]; }
    addEventListener() {}
    getBoundingClientRect() { return { left: 0, top: 0, width: 360, height: 360 }; }

    // 自分より下のすべての要素
    all() { return this.children.flatMap(child => [child, ...child.all()]); }
}

export function stubDom() {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} });
    vi.stubGlobal('document', {
        getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {},
        createElement: (tag) => new FakeElement(tag), createElementNS: (_, tag) => new FakeElement(tag),
        documentElement: new FakeElement('html'), body: new FakeElement('body'), hidden: false
    });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
    vi.stubGlobal('MutationObserver', class { observe() {} });
    vi.stubGlobal('ResizeObserver', class { observe() {} });
}
