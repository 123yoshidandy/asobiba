// 戦術のエディタ。画面の代わりを渡し、ボタンを押したことにして戦術が変わることを確かめる
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createEditor, UNDO_MS } from '../public/js/editor.js';
import { MAX_RULES, MONEY_MAX, normalizeTactic } from '../public/js/rules.js';

function element() {
    const listeners = {};
    return {
        innerHTML: '', textContent: '', scrollTop: 0, open: false,
        addEventListener: (type, fn) => { listeners[type] = fn; },
        showModal() { this.open = true; },
        close() { this.open = false; listeners.close?.(); },
        emit: (type, target) => listeners[type]({ target: { closest: () => target } }),
        click(dataset = {}, id = '') { this.emit('click', { dataset, id, disabled: false }); }
    };
}

const tactic = () => normalizeTactic({
    name: 'ためし',
    rules: [{ on: true, when: [{ k: 'always' }], act: { k: 'save' }, wait: 0 }],
    arms: {}, formations: []
});

describe('戦術のエディタ', () => {
    let nodes;
    let editor;
    let changes;
    const $ = id => nodes.get(id) ?? nodes.set(id, element()).get(id);

    beforeEach(() => {
        nodes = new Map();
        changes = 0;
        vi.stubGlobal('document', { getElementById: $, querySelector: () => $('tabs'), querySelectorAll: () => [] });
        editor = createEditor({ onChange: () => changes++ });
        editor.open(tactic());
    });
    afterEach(() => vi.unstubAllGlobals());

    const body = () => $('editor-body');
    const sheet = () => $('line-body');

    it('行は「いつでも」の受け皿の上に足し、数は範囲に収める', () => {
        body().click({}, 'add-line');
        expect(editor.draft.rules).toHaveLength(2);
        expect(editor.draft.rules[1].act).toEqual({ k: 'save' });
        expect($('line-sheet').open).toBe(true);
        sheet().click({ slot: 'c0' });
        sheet().click({ arg: 'kind', value: '"money"' });
        sheet().click({ arg: 'n', delta: String(MONEY_MAX * 2) });
        expect(editor.draft.rules[0].when[0].n).toBe(MONEY_MAX);
        sheet().click({ arg: 'n', delta: String(-MONEY_MAX * 2) });
        expect(editor.draft.rules[0].when[0].n).toBe(0);
        expect(changes).toBeGreaterThan(0);
        expect(editor.normalized().rules).toHaveLength(2);
    });

    it('行の複製・削除ができ、行の数は上限まで', () => {
        body().click({ line: '0' });
        for (let i = 1; i < MAX_RULES; i++) sheet().click({ op: 'copy' });
        expect(editor.draft.rules).toHaveLength(MAX_RULES);
        sheet().click({ op: 'delete' });
        expect(editor.draft.rules).toHaveLength(MAX_RULES - 1);
    });

    it('兵器の動きと編成を変えて、保存する形にできる', () => {
        body().click({}, 'add-formation');
        body().click({ form: '0', member: '0', dy: '-1000' });
        expect(editor.draft.formations[0][0].y).toBe(0);
        body().click({ form: '0', add: 'member' });
        expect(editor.draft.formations[0]).toHaveLength(3);
        body().click({ arm: 'bomber', flag: 'empty' });
        const saved = editor.normalized();
        expect(normalizeTactic(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    });

    it('体力・攻撃を振ると、倒す発数の変化を出す', () => {
        const tab = { ...tactic(), boost: { missile: { attack: 3 }, infantry: { attack: 3, speed: 1 } } };
        editor.open(tab, { tab: 'arms' });
        expect(body().innerHTML).toContain('戦車を 4発→3発');
        expect(body().innerHTML).toContain('発数は変わりません');
        expect(body().innerHTML.match(/hit-note/g)).toHaveLength(2);
    });

    it('兵器の強化は合計6点まで振れて、全部戻せる', () => {
        const up = (boost, stat) => body().click({ boost, stat, delta: '1' });
        for (let i = 0; i < 4; i++) up('tank', 'life');
        for (let i = 0; i < 3; i++) up('rocket', 'range');
        up('infantry', 'speed');
        expect(editor.normalized().boost).toEqual({ tank: { life: 3 }, rocket: { range: 3 } });
        body().click({}, 'boost-reset');
        expect('boost' in editor.normalized()).toBe(false);
    });

    it('開いた戦術の元は変えず、名前とヒントの直しを反映する', () => {
        const source = tactic();
        editor.open(source);
        editor.rename('べつの名前');
        const fixed = { ...source, rules: [{ on: true, when: [{ k: 'chance', n: 20 }], act: { k: 'save' }, wait: 0 }, ...source.rules] };
        editor.applyHint({ tactic: fixed, line: 0 });
        expect(source.rules).toHaveLength(1);
        expect(editor.draft.name).toBe('べつの名前');
        expect(editor.draft.rules).toHaveLength(2);
        expect(body().innerHTML).toContain('recommended');
        expect(body().innerHTML).toContain('hint-undo');
        body().click({}, 'hint-undo');
        expect(editor.draft.rules).toHaveLength(1);
        expect(body().innerHTML).not.toContain('hint-undo');
    });

    it('行の並びを変えたら、ヒントの印は別の行に残さない', () => {
        const rule = (n) => ({ on: true, when: [{ k: 'chance', n }], act: { k: 'save' }, wait: 0 });
        editor.applyHint({ tactic: { ...tactic(), rules: [rule(20), rule(30)] }, line: 0 });
        expect(body().innerHTML).toContain('rule-row recommended');
        body().click({ line: '0' });
        sheet().click({ op: 'down' });
        expect(body().innerHTML).not.toContain('recommended');
    });

    it('条件を足して、何も選ばずに戻ったら、足さなかったことにする', () => {
        const count = () => editor.draft.rules[0].when.length;
        body().click({ line: '0' });
        sheet().click({ slot: 'c1' });
        sheet().click({ sheet: 'back' });
        expect(count()).toBe(1);
        sheet().click({ slot: 'c1' });
        $('line-sheet').close();
        expect(count()).toBe(1);
        expect(changes).toBe(0);
        body().click({ line: '0' });
        sheet().click({ slot: 'c1' });
        sheet().click({ sheet: 'done' });
        expect(count()).toBe(2);
        sheet().click({ removeCond: '1' });
        sheet().click({ slot: 'c1' });
        sheet().click({ arg: 'n', delta: '5' });
        sheet().click({ sheet: 'back' });
        expect(editor.draft.rules[0].when[1]).toEqual({ k: 'chance', n: 25 });
    });

    it('編成の中身を変えるヒントは、編成のタブを開いて印を付ける', () => {
        const formed = normalizeTactic({ ...tactic(), formations: [[{ type: 'tank', y: 40 }], [{ type: 'tank', y: 60 }]] });
        editor.open(formed);
        editor.applyHint({ tactic: { ...formed, formations: [formed.formations[0], [{ type: 'infantry', y: 60 }]] }, line: 0 });
        expect(body().innerHTML.match(/formation recommended/g)).toHaveLength(1);
        body().click({}, 'hint-undo');
        expect(body().innerHTML).not.toContain('recommended');
    });

    it('続けて入れたヒントの直しは、1つずつ戻すことも、全部戻すこともできる', () => {
        const rule = (n) => ({ on: true, when: [{ k: 'chance', n }], act: { k: 'save' }, wait: 0 });
        const one = { ...tactic(), rules: [rule(20)] };
        const two = { ...tactic(), rules: [rule(30)] };
        const apply = () => { editor.applyHint({ tactic: one, line: 0 }); editor.applyHint({ tactic: two, line: 0 }); };
        apply();
        expect(body().innerHTML).toContain('2か所入れました');
        body().click({}, 'hint-undo');
        expect(editor.draft.rules).toEqual(one.rules);
        expect(body().innerHTML).toContain('元に戻す');
        body().click({}, 'hint-undo');
        expect(editor.draft.rules).toEqual(tactic().rules);
        expect(body().innerHTML).not.toContain('hint-undo');
        apply();
        body().click({}, 'hint-undo-all');
        expect(editor.draft.rules).toEqual(tactic().rules);
        expect(body().innerHTML).not.toContain('hint-undo');
    });

    it('ヒントのあとで手を加えたら、「元に戻す」は出さない', () => {
        editor.applyHint({ tactic: { ...tactic(), rules: [] }, arm: 'tank' });
        expect(body().innerHTML).toContain('arm-card recommended');
        body().click({ arm: 'tank', key: 'advance', value: '"home"' });
        expect(body().innerHTML).not.toContain('hint-undo');
    });
});

describe('消した直後の「元に戻す」', () => {
    let nodes;
    let editor;
    const $ = id => nodes.get(id) ?? nodes.set(id, element()).get(id);

    beforeEach(() => {
        vi.useFakeTimers();
        nodes = new Map();
        vi.stubGlobal('document', { getElementById: $, querySelector: () => $('tabs'), querySelectorAll: () => [] });
        editor = createEditor({ onChange: () => {} });
        editor.open(tactic());
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    const remove = () => {
        $('editor-body').click({ line: '0' });
        $('line-body').click({ op: 'delete' });
    };

    it('消した行は、知らせの「元に戻す」で戻る', () => {
        remove();
        expect(editor.draft.rules).toHaveLength(0);
        expect($('editor-body').innerHTML).toContain('id="delete-undo"');
        $('editor-body').click({}, 'delete-undo');
        expect(editor.draft.rules).toHaveLength(1);
        expect($('editor-body').innerHTML).not.toContain('id="delete-undo"');
    });

    it('数秒たつか、別の直しをすると、知らせは消える', () => {
        remove();
        vi.advanceTimersByTime(UNDO_MS);
        expect($('editor-body').innerHTML).not.toContain('id="delete-undo"');
        editor.open(tactic());
        remove();
        editor.rename('べつ');
        expect($('editor-body').innerHTML).not.toContain('id="delete-undo"');
    });
});
