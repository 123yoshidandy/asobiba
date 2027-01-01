// 編成の画面の、戦術ルールの欄
import { describe, it, expect, vi } from 'vitest';

const body = {};
vi.stubGlobal('document', { addEventListener() {}, querySelectorAll: () => [], getElementById: (id) => (id === 'sheet-body' ? body : null) });
vi.stubGlobal('window', { addEventListener() {} });
vi.stubGlobal('MutationObserver', class { observe() {} });
vi.mock('../public/js/music.js', () => ({ music: { play() {} } }));
const { default: UI } = await import('../public/js/ui.js');
const { defaultTeam } = await import('../public/js/team.js');

// ルールを入れて欄を開く。rows() は、行ごとの { cond, act, dead }
function open(rules) {
    let html = '';
    const team = defaultTeam();
    const ui = { team, edit: { slot: 0, ...team[0], rules }, renderSlot: UI.prototype.renderSlot, openSheet: (sheet) => { html = sheet.html; } };
    ui.renderSlot();
    const chosen = (row, field) => row.match(new RegExp(`data-field="${field}"[^>]*>(?:(?!</select>).)*?<option value="(\\w+)" selected>`))?.[1];
    return {
        ui,
        rows: () => html.split('<div class="rule-row">').slice(1).map(row => ({ cond: chosen(row, 'cond'), act: chosen(row, 'act'), dead: row.includes('この行は働きません') }))
    };
}
const change = (row, field, value) => body.onchange({ target: { closest: () => ({ dataset: { rule: String(row), field }, value }) } });

describe('戦術ルールの欄', () => {
    it('条件を「（なし）」にすると、その行だけが外れ、下の行は上に詰まる', () => {
        const { ui, rows } = open([{ cond: 'lowHp', act: 'heal' }, { cond: 'inRange', act: 'weakest' }, { cond: 'adjacent', act: 'kite' }]);
        change(0, 'cond', '');
        expect(ui.edit.rules).toEqual([{ cond: 'inRange', act: 'weakest' }, { cond: 'adjacent', act: 'kite' }]);
        expect(rows().map(r => [r.cond, r.act])).toEqual([['inRange', 'weakest'], ['adjacent', 'kite'], [undefined, undefined]]);
    });

    it('上の行で必ず決まる行にだけ、働かないことを出す', () => {
        const { rows } = open([{ cond: 'always', act: 'ko' }, { cond: 'always', act: 'heal' }, { cond: 'lowHp', act: 'kite' }]);
        expect(rows().map(r => r.dead)).toEqual([false, false, true]);
        change(1, 'act', 'weakness');
        expect(rows().map(r => r.dead)).toEqual([false, false, false]);
    });
});
