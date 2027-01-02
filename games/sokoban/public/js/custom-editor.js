/**
 * 「面を作る」の窓：保存した面の一覧・面を作る・遊ぶ。共通の画面（main.js）の外で完結するので、公式の面の記録や続きには触れない
 */

import sokoban from './puzzles/sokoban/index.js';
import { el, injectStyle } from './puzzles/common/dom.js';
import { music } from './music.js';
import { MIN_SIZE, MAX_SIZE, MAX_STAGES, encodeStage, decodeStage, checkStage, loadStages, saveStages, putStage } from './custom-stage.js';

const CSS = `
#custom-dialog .row2 { display: flex; gap: 8px; align-items: center; justify-content: center; flex-wrap: wrap; }
#custom-dialog .row2 button { min-height: 36px; padding: 4px 12px; font-size: 14px; }
#custom-dialog .items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
#custom-dialog .items li { display: flex; flex-direction: column; gap: 4px; border-bottom: 1px solid var(--line); padding-bottom: 8px; }
#custom-dialog .items .row2 { justify-content: flex-start; gap: 6px; }
#custom-dialog .items .row2 button { padding: 4px 10px; }
#custom-dialog input { flex: 1; min-width: 0; min-height: 36px; padding: 4px 8px; border: 1.5px solid var(--line); border-radius: 8px; font: inherit; font-size: 16px; }
#custom-dialog .msg { margin: 0; min-height: 1.4em; font-size: 14px; text-align: center; color: var(--accent-strong); }
#custom-dialog .edit-grid { display: grid; gap: 1px; margin: 0 auto; width: 100%; max-width: 340px; touch-action: none; }
#custom-dialog .edit-grid div { aspect-ratio: 1; display: flex; align-items: center; justify-content: center; background: #efe3c8; font-size: 13px; font-weight: 700; user-select: none; -webkit-user-select: none; cursor: pointer; }
#custom-dialog .edit-grid .wall { background: #5d6572; }
#custom-dialog .edit-grid .goal::before { content: '◎'; color: #b5651d; font-size: 18px; }
#custom-dialog .edit-grid .box::before { content: '荷'; color: #fff; background: #a56d30; border-radius: 3px; padding: 1px 3px; }
#custom-dialog .edit-grid .box.goal::before { content: '荷✓'; background: #3d6b25; }
#custom-dialog .edit-grid .me::before { content: '人'; color: #fff; background: #2f6f7e; border-radius: 50%; padding: 1px 4px; }
#custom-dialog .edit-grid .me.goal::before { content: '人◎'; }
#custom-dialog .tools button[aria-pressed="true"] { background: var(--accent); color: #fff; }
#custom-dialog .tools button { padding: 4px 8px; min-width: 52px; }
#custom-dialog .play-board { height: min(56dvh, 460px); }
`;

const TOOLS = [['#', '壁'], [' ', '床'], ['.', '置き場'], ['$', '荷物'], ['@', '自分']];

let dialog = null;
let body = null;
let view = null; // 遊んでいる盤

const button = (text, onClick, className = 'secondary') => {
    const node = el('button', { type: 'button', class: className, text });
    node.addEventListener('click', (event) => { music.play('select'); onClick(node, event); });
    return node;
};

function show(title, ...nodes) {
    view?.destroy();
    view = null;
    dialog.querySelector('h2').textContent = title;
    body.replaceChildren(...nodes);
}

// ---------- 一覧 ----------

function showList(message = '') {
    const list = loadStages();
    const note = el('p', { class: 'msg', 'aria-live': 'polite', text: message });
    const input = el('input', { type: 'text', placeholder: 'もらった文字を貼る', 'aria-label': '面の文字', autocomplete: 'off' });
    const load = button('読み込む', () => {
        const rows = decodeStage(input.value);
        if (!rows) { note.textContent = '面の文字ではありません'; return; }
        const checked = checkStage(rows);
        if (!checked.ok) { note.textContent = checked.message; return; }
        const added = putStage(loadStages(), encodeStage(rows));
        if (!added.ok) { note.textContent = added.message; return; }
        if (!saveStages(added.list)) { note.textContent = '端末に保存できませんでした'; return; }
        showList(`面${added.list.length}に保存しました`);
    });
    const items = list.map((item, i) => {
        const rows = decodeStage(item.code);
        const best = item.best ? `最少 ${item.best[0]}手・押し${item.best[1]}` : 'まだ解いていません';
        const share = button('文字', async () => {
            try {
                await navigator.clipboard.writeText(item.code);
                note.textContent = `面${i + 1}の文字をコピーしました`;
            } catch {
                input.value = item.code; // コピーできないときは、欄に出して選んでもらう
                input.select();
                note.textContent = '下の欄の文字をコピーしてください';
            }
        });
        let armed = false;
        let guardUntil = 0; // 確かめに替わった直後の、指やマウスの押し直しは受け付けない（キーボードと読み上げは通す）
        const remove = button('消す', (node, event) => {
            if (!armed) { armed = true; guardUntil = performance.now() + 450; node.textContent = 'もう一度で消す'; return; }
            if (event.detail > 0 && performance.now() < guardUntil) return;
            const removed = saveStages(loadStages().filter(other => other.code !== item.code));
            showList(removed ? `面${i + 1}を消しました` : '端末に保存できませんでした');
        });
        return el('li', {}, [
            el('span', { text: `面${i + 1}（${rows[0].length}×${rows.length}）　${best}` }),
            el('div', { class: 'row2' }, [button('遊ぶ', () => showPlay(item.code), 'primary'), button('直す', () => showEditor(rows, i, item.code)), share, remove])
        ]);
    });
    show('面を作る',
        el('div', { class: 'row2' }, [button('新しく作る', () => showEditor(blank(7, 7), null), 'primary')]),
        note,
        el('ul', { class: 'items' }, items),
        el('div', { class: 'row2' }, [input, load]),
        el('p', { class: 'msg', text: `保存は${MAX_STAGES}面まで（${list.length}面）` }));
}

// ---------- 作る ----------

// まわりを壁にした部屋
const blank = (width, height) => Array.from({ length: height }, (_, r) => (r === 0 || r === height - 1 ? '#'.repeat(width) : `#${' '.repeat(width - 2)}#`));

// original は、直す面の文字（新しい面なら null）。番号は、別のタブで面が消えるとずれるので、題にだけ使う
function showEditor(initial, index, original = null) {
    let cells = initial.map(row => [...row]);
    let tool = '#';
    let painting = null; // なぞっている間に書く文字
    const note = el('p', { class: 'msg', 'aria-live': 'polite' });
    const grid = el('div', { class: 'edit-grid' });
    const goalOf = (ch) => ch === '.' || ch === '*' || ch === '+';
    const draw = () => {
        grid.style.gridTemplateColumns = `repeat(${cells[0].length}, 1fr)`;
        grid.replaceChildren(...cells.flatMap((row, r) => row.map((ch, c) => {
            const classes = [ch === '#' ? 'wall' : '', goalOf(ch) ? 'goal' : '', ch === '$' || ch === '*' ? 'box' : '', ch === '@' || ch === '+' ? 'me' : ''];
            return el('div', { class: classes.filter(Boolean).join(' '), 'data-r': r, 'data-c': c });
        })));
        widthText.textContent = `幅 ${cells[0].length}`;
        heightText.textContent = `高さ ${cells.length}`;
    };
    // 置き場は下の床の印なので、荷物や自分と重ねられる
    const put = (r, c, ch) => {
        const old = cells[r][c];
        if (ch === '$') cells[r][c] = goalOf(old) ? '*' : '$';
        else if (ch === '@') {
            cells = cells.map(row => row.map(x => (x === '@' ? ' ' : x === '+' ? '.' : x)));
            cells[r][c] = goalOf(old) ? '+' : '@';
        } else if (ch === '.') cells[r][c] = old === '$' || old === '*' ? '*' : old === '@' || old === '+' ? '+' : '.';
        else cells[r][c] = ch;
        draw();
    };
    const cellAtPoint = (event) => {
        const node = document.elementFromPoint(event.clientX, event.clientY);
        return node && grid.contains(node) && node.dataset.r !== undefined ? node : null;
    };
    let last = '';
    const paintAt = (event) => {
        const node = cellAtPoint(event);
        if (!node) return;
        const key = `${node.dataset.r},${node.dataset.c}`;
        if (key === last) return;
        last = key;
        put(Number(node.dataset.r), Number(node.dataset.c), painting);
    };
    grid.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        try { grid.setPointerCapture(event.pointerId); } catch { /* 取れなくても描ける */ }
        painting = tool;
        last = '';
        paintAt(event);
    });
    grid.addEventListener('pointermove', (event) => { if (painting !== null && (painting === '#' || painting === ' ')) paintAt(event); });
    grid.addEventListener('pointerup', () => { painting = null; });
    grid.addEventListener('pointercancel', () => { painting = null; });

    const widthText = el('span');
    const heightText = el('span');
    const resize = (dw, dh) => {
        const width = Math.min(MAX_SIZE, Math.max(MIN_SIZE, cells[0].length + dw));
        const height = Math.min(MAX_SIZE, Math.max(MIN_SIZE, cells.length + dh));
        cells = Array.from({ length: height }, (_, r) => Array.from({ length: width }, (_, c) => cells[r]?.[c] ?? '#'));
        draw();
    };
    const toolButtons = TOOLS.map(([ch, label]) => {
        const node = button(label, () => {
            tool = ch;
            toolButtons.forEach(other => other.setAttribute('aria-pressed', String(other === node)));
        });
        node.setAttribute('aria-pressed', String(ch === tool));
        return node;
    });
    const save = button('確かめて保存', () => {
        const rows = cells.map(row => row.join(''));
        const checked = checkStage(rows);
        if (!checked.ok) { note.textContent = checked.message; return; }
        const code = encodeStage(rows);
        const saved = putStage(loadStages(), code, original);
        if (!saved.ok) { note.textContent = saved.message; return; }
        if (!saveStages(saved.list)) { note.textContent = '端末に保存できませんでした'; return; }
        showList(`解けることを確かめて、面${saved.list.findIndex(item => item.code === code) + 1}に保存しました`);
    }, 'primary');
    show(index === null ? '新しい面' : `面${index + 1}を直す`,
        el('div', { class: 'row2 tools' }, toolButtons),
        grid,
        el('div', { class: 'row2' }, [button('−', () => resize(-1, 0)), widthText, button('＋', () => resize(1, 0)), button('−', () => resize(0, -1)), heightText, button('＋', () => resize(0, 1))]),
        note,
        el('div', { class: 'row2' }, [save, button('やめる', () => showList())]));
    draw();
}

// ---------- 遊ぶ ----------

function showPlay(code) {
    const list = loadStages();
    const index = list.findIndex(item => item.code === code);
    const puzzle = { stage: index + 1, total: list.length, rows: decodeStage(code) };
    let state = sokoban.initialState(puzzle);
    let solved = false;
    const history = [];
    const note = el('p', { class: 'msg', 'aria-live': 'polite' });
    const holder = el('div', { class: 'play-board' });
    const apply = (next, decoration = {}) => {
        state = next;
        solved = sokoban.check(puzzle, state).solved;
        view.update(state, { ...decoration, solved });
        if (!solved) return;
        const values = sokoban.records.measure(puzzle, state);
        const stored = loadStages();
        const item = stored.find(other => other.code === code);
        const improved = item && (!item.best || values[0] < item.best[0]);
        if (item) {
            item.best = item.best ? item.best.map((v, i) => Math.min(v, values[i])) : values;
            saveStages(stored);
        }
        note.textContent = improved ? 'クリア！ 手数の記録を更新しました' : 'クリア！';
        music.play('win');
    };
    const onInput = (input) => {
        if (solved) return;
        const next = sokoban.applyInput(puzzle, state, input);
        if (next === state) return;
        history.push(state);
        note.textContent = '';
        music.play('place');
        apply(next);
    };
    show(`面${index + 1}`,
        holder,
        note,
        el('div', { class: 'row2' }, [
            button('待った', () => { if (!solved && history.length) { note.textContent = ''; apply(history.pop()); } }),
            button('最初から', () => { history.length = 0; note.textContent = ''; apply(sokoban.initialState(puzzle)); }),
            button('ヒント', () => {
                const hint = solved ? null : sokoban.hint(puzzle, state);
                if (!hint) return;
                note.textContent = hint.message;
                view.update(state, { highlight: hint.cells });
            }),
            button('一覧へ', () => showList())
        ]));
    view = sokoban.render(holder, puzzle, state, { onInput });
}

// ---------- 入口 ----------

function open() {
    if (!dialog) {
        injectStyle('sokoban-custom', CSS);
        dialog = el('dialog', { id: 'custom-dialog', class: 'dialog' });
        dialog.innerHTML = '<div class="dialog-body" tabindex="-1" autofocus><div class="dialog-head"><h2></h2><button type="button" class="icon-button close" aria-label="閉じる"><svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div><div class="custom-body"></div></div>';
        body = dialog.querySelector('.custom-body');
        body.style.cssText = 'display:flex;flex-direction:column;gap:10px';
        dialog.querySelector('.close').addEventListener('click', () => dialog.close());
        dialog.addEventListener('close', () => { view?.destroy(); view = null; });
        document.body.append(dialog);
    }
    showList();
    dialog.showModal();
}

document.getElementById('open-custom')?.addEventListener('click', open);
