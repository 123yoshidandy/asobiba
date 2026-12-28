import { describe, it, expect, vi, beforeAll } from 'vitest';

// music.js は読み込んだ時点で画面に触れる
vi.mock('../public/js/music.js', () => ({ music: {} }));

let marked = null; // 印を調べている間だけ配列
const el = () => ({ hidden: false, disabled: false });
let UI;
beforeAll(async () => {
    vi.stubGlobal('MutationObserver', class { observe() {} });
    vi.stubGlobal('window', { addEventListener: () => {} });
    vi.stubGlobal('document', {
        getElementById: () => null, querySelector: el, addEventListener: () => {}, documentElement: { classList: { add() {}, toggle() {} } },
        querySelectorAll: (selector) => (!marked || selector === '.recommended' ? [] : [{ classList: { add: () => marked.push(selector) } }])
    });
    UI = (await import('../public/js/ui.js')).default;
});

// おすすめの手を画面に出したとき、光った所
function spots(command, chainTarget = null, researchCard = command.card) {
    const ui = Object.create(UI.prototype);
    Object.assign(ui, { controller: { isOnline: false, game: { commands: [] } }, hint: { at: 0, command }, chainTarget, researchCard, myTurn: () => true });
    marked = [];
    ui.markHint();
    return marked;
}

describe('ヒントの印', () => {
    it('研究のおすすめは、札と窓のボタンが光る。別の札を選んでいる間は、札だけ', () => {
        expect(spots({ type: 'researchBuild', card: 7 })).toEqual(['#research-cards [data-card="7"]', '#research-buttons [data-act="r-build"]']);
        expect(spots({ type: 'researchFile', card: 7 }, null, 9)).toEqual(['#research-cards [data-card="7"]']);
        expect(spots({ type: 'researchSkip' })).toEqual(['#research-buttons [data-act="r-skip"]']);
    });

    it('連鎖のおすすめは、ギズモ・相手のエネルギー・決めるボタンが光る', () => {
        expect(spots({ type: 'use', gizmo: 5 })).toEqual(['#actions [data-act="chain"][data-gizmo="5"]']);
        expect(spots({ type: 'use', gizmo: 5, slot: 2 })).toEqual(['#actions [data-act="chain"][data-gizmo="5"]', '[data-pick="2"]']);
        expect(spots({ type: 'use', gizmo: 5, level: 1 }, { kind: 'deck', level: 1 })).toEqual(['#actions [data-act="confirm"]']);
    });
});
