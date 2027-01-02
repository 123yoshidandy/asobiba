/**
 * 手がかりの家の画面：上に家ごとの表、下に手がかりの一覧
 * 色だけで区別しない：屋根の色も文字で書き、× は消した印、○ は丸い枠、ほかで決まったものは薄く、まちがいは破線と「！」
 */

import { injectStyle, el, observeSize } from '../common/dom.js';
import { CATEGORIES, clueText } from './logic.js';
import * as Motion from '../../motion/motion.js';

const CSS = `
.hc01 { display: flex; flex-direction: column; align-items: stretch; gap: 6px; width: 100%; height: 100%; max-width: 440px; margin: 0 auto; overflow: hidden; }
.hc01-table { flex: none; display: grid; grid-template-columns: 30px repeat(var(--houses), minmax(0, 1fr)); gap: 3px; }
.hc01-head { font-size: 11px; font-weight: 800; text-align: center; color: var(--ink-soft); line-height: 1.2; }
.hc01-label { display: flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 800; white-space: nowrap; letter-spacing: -.08em; }
.hc01-box { display: grid; grid-template-columns: repeat(var(--across), minmax(0, 1fr)); gap: 1px; padding: 1px; border-radius: 8px; background: var(--line); }
.hc01-box button { position: relative; box-sizing: border-box; width: 100%; height: var(--chip); min-width: 0; min-height: 0; margin: 0; padding: 0; border: 1px solid var(--ink-faint); border-radius: 6px; background: var(--cell-bg); color: var(--ink); font: 700 12px/1 inherit; white-space: nowrap; overflow: hidden; touch-action: manipulation; box-shadow: none; }
.hc01-box button.out { color: var(--ink-faint); background: transparent; }
.hc01-box button.out::after { content: '×'; position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 22px; font-weight: 400; color: var(--ink-soft); }
.hc01-box button.used { opacity: .35; }
.hc01-box button.on { border: 3px solid var(--accent-strong); border-radius: 999px; background: var(--accent-soft); font-weight: 800; }
.hc01-box button.bad { border: 2px dashed var(--error); color: var(--error); }
.hc01-box button.recommended { border: 3px solid var(--hint); background: var(--hint-fill); }
.hc01-clues { flex: 1 1 0; min-height: 60px; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; margin: 0; padding: 0; list-style: none; }
.hc01-clues button { display: flex; gap: 6px; width: 100%; min-height: 30px; margin: 0; padding: 4px 6px; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; background: transparent; color: var(--ink); font: 500 13px/1.45 inherit; text-align: left; box-shadow: none; touch-action: pan-y; }
.hc01-clues b { flex: none; min-width: 1.4em; }
.hc01-clues button.done span { text-decoration: line-through; color: var(--ink-faint); }
.hc01-clues button.bad { color: var(--error); }
.hc01-clues button.recommended { background: var(--hint-fill); outline: 3px solid var(--hint); outline-offset: -3px; }
/* 横持ちは高さが足りないので、表と手がかりを左右に並べる */
@media (orientation: landscape) and (max-height: 500px) {
    .hc01 { flex-direction: row; max-width: 720px; }
    .hc01-table { flex: 1 1 0; min-width: 0; align-self: flex-start; }
    .hc01-clues { flex: 1 1 0; min-width: 0; }
}
/* 高さ 340px 以下の横持ち：札が細いので、表の幅を広げて札を高くし、表を縦に送る（家の番号の見出しは残す） */
@media (orientation: landscape) and (max-height: 340px) {
    .hc01-table { flex: 1.7 1 0; align-self: stretch; align-content: start; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; }
    .hc01-table > .hc01-head, .hc01-table > span:first-child { position: sticky; top: 0; z-index: 1; background: var(--paper); }
    .hc01-box button { touch-action: pan-y; scroll-margin-top: 20px; }
}
.hc01-mini { display: flex; flex-direction: column; align-items: center; gap: 3px; width: 100%; font-size: 11px; }
.hc01-mini table { border-collapse: collapse; }
.hc01-mini td { min-width: 40px; height: 18px; padding: 0 2px; border: 1px solid var(--ink-faint); text-align: center; font-weight: 800; }
.hc01-mini td.bad { border: 2px dashed var(--error); color: var(--error); }
.hc01-mini p { margin: 0; line-height: 1.35; }
`;

export function render(container, puzzle, initial, { onInput = () => {}, readOnly = false } = {}) {
    injectStyle('house-clues', CSS);
    const { houses, cats, clues } = puzzle;
    let state = initial;
    let decoration = {};
    let wasSolved = false;
    const at = (cat, v, h) => (cat * houses + v) * houses + h;
    const root = el('div', { class: readOnly ? 'hc01-mini' : 'hc01' });
    container.replaceChildren(root);

    if (readOnly) return mini(root, puzzle, initial);

    const table = el('div', { class: 'hc01-table', role: 'group', 'aria-label': `${houses}軒の家の表` });
    table.style.setProperty('--houses', String(houses));
    table.style.setProperty('--across', String(houses === 3 ? 3 : 2));
    table.append(el('span'), ...Array.from({ length: houses }, (_, h) => el('span', { class: 'hc01-head' }, [h === 0 ? '左の1' : h === houses - 1 ? `右の${h + 1}` : String(h + 1)])));
    const buttons = [];
    for (let cat = 0; cat < cats; cat++) {
        table.append(el('span', { class: 'hc01-label' }, [CATEGORIES[cat].label]));
        for (let h = 0; h < houses; h++) {
            const box = el('div', { class: 'hc01-box' });
            for (let v = 0; v < houses; v++) {
                const button = el('button', { type: 'button' }, [CATEGORIES[cat].values[v]]);
                // 空き → × → ○ → 空き
                button.addEventListener('click', () => {
                    if (!decoration.solved) onInput({ type: 'set', index: at(cat, v, h), value: (state.marks[at(cat, v, h)] + 1) % 3 });
                });
                buttons[at(cat, v, h)] = button;
                box.append(button);
            }
            table.append(box);
        }
    }
    const list = el('ol', { class: 'hc01-clues', 'aria-label': '手がかり' });
    const items = clues.map((clue, i) => {
        const button = el('button', { type: 'button', 'aria-pressed': 'false' }, [el('b', {}, [`${i + 1}.`]), el('span', {}, [clueText(clue)])]);
        // 使った手がかりの印（画面の中だけ）
        button.addEventListener('click', () => button.setAttribute('aria-pressed', String(button.classList.toggle('done'))));
        list.append(el('li', {}, [button]));
        return button;
    });
    root.append(table, list);

    const stopObserving = observeSize(container, ({ height }) => {
        const rows = cats * (houses === 3 ? 1 : 2);
        // 横持ち（左右に並べる）のときは、表が高さをすべて使える
        const wide = window.matchMedia('(orientation: landscape) and (max-height: 500px)').matches;
        // 低い横持ちは表を縦に送るので、高さに合わせて縮めない
        const short = window.matchMedia('(orientation: landscape) and (max-height: 340px)').matches;
        const chip = short ? 30 : Math.floor(Math.min(36, Math.max(wide ? 22 : 26, (height * (wide ? 1 : 0.62) - 20 - cats * 5) / rows)));
        root.style.setProperty('--chip', `${chip}px`);
    });

    const paint = () => {
        const errors = new Set(decoration.errors ?? []);
        const lit = new Set(decoration.highlight ?? []);
        for (let cat = 0; cat < cats; cat++) {
            for (let v = 0; v < houses; v++) {
                for (let h = 0; h < houses; h++) {
                    const i = at(cat, v, h);
                    const mark = state.marks[i];
                    const taken = mark === 0 && Array.from({ length: houses }, (_, k) => k).some(k => state.marks[at(cat, v, k)] === 2 || state.marks[at(cat, k, h)] === 2);
                    const button = buttons[i];
                    const was = button.classList.contains('recommended');
                    button.className = [mark === 1 ? 'out' : mark === 2 ? 'on' : taken ? 'used' : '', errors.has(i) ? 'bad' : '', lit.has(i) ? 'recommended' : ''].join(' ').trim();
                    if (!was && lit.has(i)) button.scrollIntoView({ block: 'nearest' });
                    button.textContent = `${errors.has(i) ? '！' : ''}${CATEGORIES[cat].values[v]}`;
                    button.setAttribute('aria-label', `左から${h + 1}軒目、${CATEGORIES[cat].label}の${CATEGORIES[cat].values[v]}：${mark === 2 ? '○' : mark === 1 ? '×' : taken ? 'ほかで決まった' : '空き'}`);
                }
            }
        }
        items.forEach((button, i) => {
            const was = button.classList.contains('recommended');
            button.classList.toggle('bad', errors.has(1000 + i));
            button.classList.toggle('recommended', lit.has(1000 + i));
            if (!was && lit.has(1000 + i)) button.scrollIntoView({ block: 'nearest' });
        });
        const solvedNow = Boolean(decoration.solved);
        if (solvedNow && !wasSolved) Motion.pulse(table, { duration: 380, scale: 1.03 });
        wasSolved = solvedNow;
    };

    paint();
    return {
        update(next, options = {}) {
            state = next;
            decoration = options;
            paint();
        },
        destroy() {
            stopObserving();
            root.remove();
        }
    };
}

// 遊び方の図：決めた家のものだけの小さな表と、手がかり
function mini(root, puzzle, initial) {
    const { houses, cats, clues } = puzzle;
    const paint = (state, errors = []) => {
        const table = el('table');
        for (let cat = 0; cat < cats; cat++) {
            const row = el('tr');
            for (let h = 0; h < houses; h++) {
                const on = Array.from({ length: houses }, (_, v) => v).filter(v => state.marks[(cat * houses + v) * houses + h] === 2);
                const bad = on.some(v => errors.includes((cat * houses + v) * houses + h));
                row.append(el('td', bad ? { class: 'bad' } : {}, [`${bad ? '！' : ''}${on.map(v => CATEGORIES[cat].values[v]).join(' ') || '？'}`]));
            }
            table.append(row);
        }
        root.replaceChildren(table, ...clues.map(clue => el('p', {}, [clueText(clue)])));
    };
    paint(initial);
    return {
        update(next, options = {}) { paint(next, options.errors ?? []); },
        destroy() { root.remove(); }
    };
}
