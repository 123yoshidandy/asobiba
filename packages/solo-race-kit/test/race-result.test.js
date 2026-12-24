import { describe, it, expect } from 'vitest';
import { showRaceResult, RaceHud } from '../src/solo-race-screen.js';

// 窓とボタンだけを持つ、小さな画面の代わり
class Node {
    constructor(tag) {
        Object.assign(this, { tag, children: [], listeners: {}, className: '', open: false, hidden: false });
        this.classList = { toggle() {}, add() {} };
    }
    append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
    prepend(node) { this.append(node); }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this); }
    setAttribute() {}
    focus() {}
    addEventListener(type, run) { (this.listeners[type] ??= []).push(run); }
    fire(type) { for (const run of this.listeners[type] ?? []) run({}); }
    showModal() { this.open = true; }
    close() {
        if (!this.open) return;
        this.open = false;
        queueMicrotask(() => this.fire('close')); // 閉じた知らせは、あとから届く
    }
    all() { return [this, ...this.children.flatMap(node => node.all())]; }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const viewOf = phase => ({
    phase, seat: 0, players: [{ name: 'A', measure: 1 }, { name: 'B', measure: 2 }], ranking: [{ seat: 0, rank: 1 }, { seat: 1, rank: 2 }]
});

function open() {
    const doc = { body: new Node('body'), head: new Node('head'), createElement: tag => new Node(tag), getElementById: () => null };
    doc.querySelector = selector => {
        const [tag, name] = selector.split('.');
        return doc.body.all().find(node => node.tag === tag && node.className.split(' ').includes(name)) ?? null;
    };
    const chosen = [];
    const hud = new RaceHud(doc.body, { format: String, doc });
    const dialog = showRaceResult({ view: viewOf('end'), format: String, onAgain: () => chosen.push('again'), onHome: () => chosen.push('home'), doc });
    return {
        hud, dialog, chosen,
        reopen: () => doc.querySelector('button.solo-race-reopen'),
        press: text => dialog.all().find(node => node.textContent === text).fire('click')
    };
}

describe('順位の窓', () => {
    it('選ばずに閉じると「結果」のボタンが出て、何度でも開き直せる', async () => {
        const { hud, dialog, reopen } = open();
        dialog.close();
        await settle();
        hud.render({ view: viewOf('end'), countdownMs: 0, remainingMs: 0 });
        reopen().fire('click');
        expect(dialog.open).toBe(true);
        expect(reopen()).toBe(null);
        dialog.close();
        await settle();
        expect(reopen()).not.toBe(null);
    });

    it.each([['もう一度', 'again'], ['ホーム', 'home']])('「%s」を選んだときは、ボタンを出さない', async (text, name) => {
        const { chosen, reopen, press } = open();
        press(text);
        await settle();
        expect(chosen).toEqual([name]);
        expect(reopen()).toBe(null);
    });

    it('部屋を出たとき・次の対戦が始まったときは、ボタンを片づける', async () => {
        const left = open();
        left.dialog.close();
        await settle();
        left.hud.show(false);
        expect(left.reopen()).toBe(null);

        const next = open();
        next.dialog.close();
        await settle();
        next.hud.render({ view: viewOf('playing'), countdownMs: 3000, remainingMs: 90000 });
        expect(next.reopen()).toBe(null);
    });

    it('部屋を出たあとに窓が閉じても、ボタンは出ない', async () => {
        const { hud, dialog, reopen } = open();
        hud.show(false);
        dialog.close();
        await settle();
        expect(reopen()).toBe(null);
    });
});
