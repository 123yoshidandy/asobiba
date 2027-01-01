// 2つの窓が、同じ保存先の下書き・続きから・総当たりの顔ぶれを読み書きする
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { KEYS, store, createRulesetStore, createDraftKeeper, createOwnSlot, draftRecord, loadRulesets, MAX_SAVED } from '../public/js/storage.js';
import { createLeagueScreen } from '../public/js/league-screen.js';
import { emptyTactic, normalizeTactic } from '../public/js/rules.js';

const data = new Map();
beforeEach(() => {
    data.clear();
    vi.stubGlobal('localStorage', { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) });
});
afterEach(() => vi.unstubAllGlobals());

const named = (name) => normalizeTactic({ ...emptyTactic(name), rules: [{ on: true, when: [{ k: 'always' }], act: { k: 'save' }, wait: 0 }] });
const draftOf = (name, id = null) => draftRecord({ id, draft: named(name) });
const names = () => loadRulesets().map((r) => r.tactic.name);
const tab = () => {
    const shelf = createRulesetStore();
    return { shelf, drafts: createDraftKeeper({ shelf, builtins: () => [] }) };
};

describe('下書き（2つの窓）', () => {
    it('消すのは、この窓が書いた下書きだけ', () => {
        const a = tab(), b = tab();
        a.drafts.write(draftOf('Aの'));
        b.drafts.write(draftOf('Bの'));
        a.drafts.drop();
        expect(store.load(KEYS.draft).draft.name).toBe('Bの');
        b.drafts.drop();
        expect(store.load(KEYS.draft)).toBeNull();
    });

    it('直したまま閉じた窓の下書きは、ほかの窓が書き換える前に一覧に入る', () => {
        const a = tab(), b = tab();
        b.drafts.write(draftOf('Bの'));
        a.drafts.write(draftOf('Aの'));
        a.drafts.close(draftOf('Aの'), () => { throw new Error('下書きに残せるので、一覧には入れない'); });
        expect(store.load(KEYS.draft).closed).toBe(true);
        b.drafts.write(draftOf('Bの続き'));
        expect(names()).toEqual(['Aの']);
        expect(store.load(KEYS.draft).draft.name).toBe('Bの続き');
        b.drafts.write(draftOf('Bの続き2'));
        expect(names()).toEqual(['Aの']);
    });

    it('閉じる窓の下書きが、ほかの窓のものに替わっていたら、直しを一覧に入れる', () => {
        const a = tab(), b = tab();
        a.drafts.write(draftOf('Aの'));
        b.drafts.write(draftOf('Bの'));
        a.drafts.close(draftOf('Aの'), () => a.shelf.add(named('Aの')));
        expect(names()).toEqual(['Aの']);
        expect(store.load(KEYS.draft).draft.name).toBe('Bの');
    });

    it('直し始めたあとで一覧が変わっていたら、両方残す。直していない下書きは入れない', () => {
        const a = tab(), b = tab();
        const { id } = a.shelf.add(named('もと'));
        const old = named('もと');
        a.drafts.write(draftRecord({ id, draft: named('Aの直し'), base: old }));
        a.drafts.close(draftRecord({ id, draft: named('Aの直し'), base: old }), () => {});
        b.shelf.put(id, named('Bの直し'), old);
        b.drafts.write(draftOf('つぎ'));
        expect(names()).toEqual(['Aの直し', 'Bの直し（別）']);
        store.save(KEYS.draft, { ...draftRecord({ id, draft: old, base: old }), closed: true });
        tab().drafts.write(draftOf('つぎ2'));
        expect(names()).toEqual(['Aの直し', 'Bの直し（別）']);
    });

    it('一覧がいっぱいなら、閉じた窓の下書きを書き換えない', () => {
        const a = tab(), b = tab();
        for (let i = 0; i < MAX_SAVED; i++) a.shelf.add(named(`戦術${i}`));
        a.drafts.write(draftOf('Aの'));
        a.drafts.close(draftOf('Aの'), () => {});
        expect(b.drafts.write(draftOf('Bの')).status).toBe('full');
        expect(store.load(KEYS.draft).draft.name).toBe('Aの');
    });
});

describe('続きから（2つの窓）', () => {
    it('ほかの窓の対戦の続きは、こちらの対戦が終わっても消さない', () => {
        const a = createOwnSlot(KEYS.save), b = createOwnSlot(KEYS.save);
        store.save(KEYS.save, { tick: 1 });
        a.claim();
        store.save(KEYS.save, { tick: 2 });
        b.claim();
        a.remove();
        expect(store.load(KEYS.save)).toEqual({ tick: 2 });
        b.remove();
        expect(store.load(KEYS.save)).toBeNull();
    });
});

describe('総当たりの顔ぶれ（2つの窓）', () => {
    const screen = () => {
        const nodes = new Map();
        const $ = (id) => {
            if (!nodes.has(id)) {
                const listeners = {};
                nodes.set(id, {
                    addEventListener: (type, fn) => { listeners[type] = fn; }, querySelectorAll: () => [], classList: { toggle() {} },
                    click: (ref) => listeners.click({ target: { closest: () => ({ dataset: { ref } }) } })
                });
            }
            return nodes.get(id);
        };
        vi.stubGlobal('document', { getElementById: $ });
        const league = createLeagueScreen({ rulesets: () => [], watch: () => {}, edit: () => {}, sound: () => {} });
        league.show();
        return (ref) => { vi.stubGlobal('document', { getElementById: $ }); $('league-list').click(ref); };
    };

    it('ほかの窓で足した・外したものを、戻さない', () => {
        store.save(KEYS.league, ['b:sample']);
        const a = screen(), b = screen();
        a('b:offense');
        b('b:sample');
        a('b:defense');
        expect(store.load(KEYS.league)).toEqual(['b:offense', 'b:defense']);
    });
});
