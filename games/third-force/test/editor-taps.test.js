// 素早い2回目のタップが、せり上がった次の兵器・条件や、開いたばかりのシートに当たらないこと
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createEditor } from '../public/js/editor.js';
import { normalizeTactic } from '../public/js/rules.js';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function open() {
    const nodes = new Map();
    const element = () => {
        const on = {};
        return {
            innerHTML: '', textContent: '', scrollTop: 0, open: false, on,
            addEventListener: (type, fn) => { on[type] = fn; },
            showModal() { this.open = true; }, close() { this.open = false; on.close?.(); },
            click(dataset = {}, id = '') { on.click({ detail: 1, target: { closest: () => ({ dataset, id, disabled: false }) } }); }
        };
    };
    const $ = (id) => nodes.get(id) ?? nodes.set(id, element()).get(id);
    vi.stubGlobal('document', { getElementById: $, querySelector: () => $('tabs'), querySelectorAll: () => [] });
    const editor = createEditor({ onChange() {} });
    editor.open(normalizeTactic({ name: 'ためし', rules: [{ on: true, when: [{ k: 'always' }], act: { k: 'save' }, wait: 0 }], arms: {}, formations: [] }));
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    return { editor, now, body: $('editor-body'), sheet: $('line-body') };
}

describe('二度押し', () => {
    it('兵器を外した直後の2回目は、次の兵器を外さず、編成も変えない', () => {
        const { editor, now, body } = open();
        body.click({}, 'add-formation');
        body.click({ form: '0', add: 'member' });
        body.click({ form: '0', member: '0', remove: 'member' });
        now.mockReturnValue(1200);
        body.click({ form: '0', member: '0', remove: 'member' });
        expect(editor.draft.formations[0]).toHaveLength(2);
        body.click({ form: '0', add: 'member' });
        expect(editor.draft.formations[0]).toHaveLength(2);
        now.mockReturnValue(1600);
        body.click({ form: '0', member: '0', remove: 'member' });
        expect(editor.draft.formations[0]).toHaveLength(1);
    });

    it('行を開いた直後の2回目は、シートのボタンに当たらない', () => {
        const { editor, now, body, sheet } = open();
        body.click({ line: '0' });
        now.mockReturnValue(1200);
        sheet.click({ arg: 'wait', value: '1' });
        expect(editor.draft.rules[0].wait).toBe(0);
        now.mockReturnValue(1600);
        sheet.click({ arg: 'wait', value: '1' });
        expect(editor.draft.rules[0].wait).toBe(1);
    });

    it('条件を外した直後の2回目は、次の条件を外さない', () => {
        const { editor, now, body, sheet } = open();
        body.click({ line: '0' });
        now.mockReturnValue(1600);
        sheet.click({ slot: 'c1' });
        sheet.click({ sheet: 'done' });
        sheet.click({ removeCond: '0' });
        now.mockReturnValue(1800);
        sheet.click({ removeCond: '0' });
        expect(editor.draft.rules[0].when).toHaveLength(1);
    });
});
