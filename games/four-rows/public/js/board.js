/**
 * 盤の描き方と、押したときの操作（画面の流れは ui.js）
 * 席・サイコロ・記録用紙・付けられる数のボタン、の順に描く
 */

import { ROW_NAMES, ROW_MARKS, LAST, MAX_PENALTY, numberAt, posOf, lastPos } from './game.js';
import { die } from './art.js';

export const resultNote = '合計点の多い順（失敗は1つ−5点）';

const json = (command) => `data-cmd='${JSON.stringify(command)}'`;
const markCommand = (m) => ({ type: 'mark', row: m.row, num: m.num });
const same = (hint, m) => hint?.type === 'mark' && hint.row === m.row && hint.num === m.num;

export const titleArt = () => `${die(3)}${die(5, 'd0')}${die(2, 'd1')}${die(6, 'd2')}${die(4, 'd3')}`;

export const info = (view) => (view.phase === 'white' ? '白の和・' : view.phase === 'color' ? '色の和・' : '');

const lookingSeat = ({ view, sel }) => sel.look ?? view.you ?? view.turn;

function seatHtml(ctx, p) {
    const { view, who } = ctx;
    const active = view.phase !== 'end' && view.turn === p.id ? 'active' : '';
    const looking = lookingSeat(ctx) === p.id ? 'looking' : '';
    return `<button type="button" class="seat ${active} ${looking}" data-tap="look" data-seat="${p.id}" aria-label="${who(p.id)}の用紙を見る。${p.score}点、失敗${p.penalty}"><span class="nm">${who(p.id)}</span><b>${p.score}点</b><small>失敗${p.penalty}/${MAX_PENALTY}</small></button>`;
}

function diceHtml({ view }) {
    if (!view.dice) return '<div class="dice"></div>';
    const white = view.dice.white.map(v => `<span class="die-wrap" role="img" aria-label="白 ${v}">${die(v)}白</span>`).join('');
    const colors = view.dice.colors.map((v, row) => `<span class="die-wrap ${view.locked[row] ? 'gone' : ''}" role="img" aria-label="${ROW_NAMES[row]} ${v}${view.locked[row] ? '（閉じた）' : ''}">${die(v, `d${row}`)}${ROW_MARKS[row]}${ROW_NAMES[row]}</span>`).join('');
    return `<div class="dice">${white}${colors}</div>`;
}

export function rowHtml(row, marks, { legal = [], hint = null, locked = false } = {}) {
    const cells = Array.from({ length: LAST + 1 }, (_, pos) => {
        const num = numberAt(row, pos);
        if (marks.includes(pos)) return `<span class="cell done" role="img" aria-label="${ROW_NAMES[row]}${num} ×">×</span>`;
        const move = legal.find(m => m.row === row && posOf(row, m.num) === pos);
        if (move) return `<button type="button" class="cell ${same(hint, move) ? 'recommended' : ''}" ${json(markCommand(move))} aria-label="${ROW_NAMES[row]}の${num}に付ける">${num}</button>`;
        return `<span class="cell ${pos < lastPos(marks) ? 'skip' : ''}">${num}</span>`;
    }).join('');
    const lockLabel = locked ? '閉じた列' : '開いている列';
    return `<div class="row4 r${row}"><span class="tag">${ROW_MARKS[row]}<br>${ROW_NAMES[row]}</span>${cells}<span class="lock" role="img" aria-label="${lockLabel}">${marks.includes(LAST) ? '×' : locked ? '閉' : '鍵'}</span></div>`;
}

export function renderTable(ctx) {
    const { view, who, can, hint } = ctx;
    const seat = lookingSeat(ctx);
    const p = view.players[seat];
    const legal = can && seat === view.you ? view.moves : [];
    const rows = p.rows.map((marks, row) => rowHtml(row, marks, { legal, hint, locked: view.locked[row] })).join('');
    const choices = can ? view.moves.map(m => `<button type="button" class="choice r${m.row} ${same(hint, m) ? 'recommended' : ''}" ${json(markCommand(m))} aria-label="${ROW_NAMES[m.row]}の${m.num}に付ける">${ROW_MARKS[m.row]}${ROW_NAMES[m.row]} ${m.num}</button>`).join('') : '';
    return `<div class="folk">${view.players.map(q => seatHtml(ctx, q)).join('')}</div>
        ${diceHtml(ctx)}
        <div class="sheet-title">${who(seat)}の用紙（失敗 ${p.penalty}）</div>
        <div class="rows">${rows}</div>
        <div class="choices">${choices}</div>`;
}

export function renderActions({ view, hint }) {
    const mark = (type) => (hint?.type === type ? 'recommended' : '');
    if (view.phase === 'roll') return `<button type="button" class="btn primary ${mark('roll')}" ${json({ type: 'roll' })}>サイコロを振る</button>`;
    return `<button type="button" class="btn secondary ${mark('pass')}" ${json({ type: 'pass' })}>付けない</button>`;
}

export function onTap(el, ctx) {
    if (el.dataset.tap === 'look') ctx.sel.look = Number(el.dataset.seat);
    return null;
}

export function message({ view, can, who }) {
    if (view.phase === 'end') {
        const reason = view.locked.filter(Boolean).length >= 2 ? '2列が閉じて終了' : `失敗${MAX_PENALTY}回が出て終了`;
        return `<b>${view.winners.map(who).join('・')}</b>の勝ち（${reason}）`;
    }
    if (!can) {
        if (view.phase === 'white') return view.mine ? `${ROW_NAMES[view.mine.row]}の${view.mine.num}に決めた。ほかの人を待っています` : 'ほかの人が選んでいます';
        return `<b>${who(view.turn)}</b>の番です`;
    }
    if (view.phase === 'roll') return 'サイコロを振ってください';
    if (view.phase === 'white') {
        const sum = view.dice.white[0] + view.dice.white[1];
        return view.moves?.length === 0 ? `白の和 ${sum} を付けられる所はありません。「付けない」を押してください` : `白の和 ${sum} を付ける色を選びます`;
    }
    return '白1個＋色1個の和を付けられます';
}

export function hintText(command) {
    if (command.type === 'mark') return `${ROW_NAMES[command.row]}の${command.num}に付ける`;
    return command.type === 'roll' ? 'サイコロを振る' : '付けない';
}

export function sound(before, view) {
    if (view.turns !== before.turns) return 'dice';
    return view.last && view.last.seq !== before.last?.seq && view.last.marks.length ? 'place' : null;
}

export function resultRows(view) {
    const order = [...view.players].sort((a, b) => b.score - a.score || a.id - b.id);
    return order.map(p => ({ seat: p.id, place: order.findIndex(q => q.score === p.score) + 1, detail: `${p.score}点（失敗${p.penalty}）` }));
}
