/**
 * 盤の描き方と、押したときの操作（画面の流れは ui.js）
 * ほかの園・市場のタイル・囲いの形・自分の園、の順に描く
 * タイルか形を選び、光ったマスを押して、下のボタンで決める
 */

import { WOOD, WOOD_MAX } from './game.js';
import { CELLS, SHAPES, shapeCells, fenceCost, tileCells, posName, ANIMALS, FACILITIES } from './zoo.js';
import { tileHtml, cellHtml } from './art.js';

export const resultNote = '点の多い順（囲い・種類・売店・木かげ）';

const json = (command) => `data-cmd='${JSON.stringify(command)}'`;
const nameOf = (tile) => (tile.kind === 'animal' ? ANIMALS[tile.id].name : FACILITIES[tile.kind].name);

export const titleArt = () => [{ kind: 'animal', id: 0 }, { kind: 'animal', id: 1 }, { kind: 'animal', id: 2 }, { kind: 'shop' }].map(t => tileHtml(t, 'big')).join('');

export const info = (view) => `${view.round}/${view.rounds}番・`;

// 選んでいるタイル・形で押せるマスと、そこに作る命令
function targets({ view, can, sel }) {
    const list = new Map();
    if (!can) return list;
    const me = view.players[view.you];
    if (sel.slot !== undefined && view.market[sel.slot]) {
        tileCells(me.grid, view.market[sel.slot]).forEach(cell => list.set(cell, { command: { type: 'tile', slot: sel.slot, cell }, cells: [cell] }));
    } else if (sel.shape) {
        for (let cell = 0; cell < CELLS; cell++) {
            const cells = shapeCells(me.grid, sel.shape, cell);
            if (!cells) continue;
            const cost = fenceCost(me.grid, cells);
            if (cost <= me.fences) list.set(cell, { command: { type: 'fence', shape: sel.shape, cell }, cells, cost });
        }
    }
    return list;
}

const who = (ctx, p) => `<div class="who"><span class="ellipsis">${ctx.who(p.id)}</span><span>${p.score.total}点<i>・</i></span><span>柵${p.fences}</span></div>`;

export function renderTable(ctx) {
    const { view, can, sel, hint } = ctx;
    const me = view.you === null ? null : view.players[view.you];
    const others = view.players.filter(p => p !== me).map(p => `<div class="mini ${view.turn === p.id && view.phase !== 'end' ? 'active' : ''}">${who(ctx, p)}
        <div class="zoo">${p.grid.map((_, c) => cellHtml(p.grid, c)).join('')}</div></div>`).join('');
    const market = view.market.map((tile, slot) => `<button type="button" class="pick ${sel.slot === slot ? 'picked' : ''} ${hint?.slot === slot ? 'recommended' : ''}" data-tap="slot" data-slot="${slot}" aria-pressed="${sel.slot === slot}" ${can ? '' : 'disabled'}>${tileHtml(tile)}<span>${nameOf(tile)}</span></button>`).join('');
    if (!me) return `<div class="market">${market}</div><div class="others">${others}</div>`;
    const shapes = Object.entries(SHAPES).map(([key, s]) => `<button type="button" class="shape ${sel.shape === key ? 'picked' : ''} ${hint?.shape === key ? 'recommended' : ''}" data-tap="shape" data-shape="${key}" aria-pressed="${sel.shape === key}" ${can ? '' : 'disabled'}>${s.name}</button>`).join('');
    const list = targets(ctx);
    const chosen = list.get(sel.cell);
    const cells = me.grid.map((_, c) => {
        const target = list.get(c);
        const preview = chosen?.cells.includes(c) ? 'preview' : '';
        const marks = `${target ? 'pickable' : ''} ${preview} ${hint && hint.cell === c ? 'recommended' : ''}`;
        return cellHtml(me.grid, c, { tag: 'button', cls: marks, attrs: target ? `data-tap="cell" data-cell="${c}"` : 'disabled', note: target?.cost ?? '' });
    }).join('');
    return `<div class="others">${others}</div>
        <div class="market">${market}</div>
        <div class="shapes">${shapes}</div>
        <div class="mine ${view.turn === me.id && view.phase !== 'end' ? 'active' : ''}">${who(ctx, me)}<div class="zoo">${cells}</div></div>`;
}

export function renderActions(ctx) {
    const { view, sel, hint } = ctx;
    const me = view.players[view.you];
    const target = targets(ctx).get(sel.cell);
    const wood = `<button type="button" class="btn secondary ${hint?.type === 'wood' ? 'recommended' : ''}" ${json({ type: 'wood' })}>柵を集める +${Math.min(WOOD, WOOD_MAX - me.fences)}</button>`;
    return `${wood}<button type="button" class="btn primary" ${target ? json(target.command) : 'disabled'}>ここに決める</button>`;
}

export function onTap(el, { sel }) {
    const { tap } = el.dataset;
    if (tap === 'cell') sel.cell = Number(el.dataset.cell);
    else {
        delete sel.cell;
        delete sel.slot;
        delete sel.shape;
        if (tap === 'slot') sel.slot = Number(el.dataset.slot);
        else sel.shape = el.dataset.shape;
    }
    return null;
}

export function message(ctx) {
    const { view, can, sel, who: name } = ctx;
    if (view.phase === 'end') return `<b>${view.winners.map(name).join('・')}</b>の勝ち`;
    if (!can) return `<b>${name(view.turn)}</b>の番です`;
    if (sel.cell !== undefined) return `${posName(sel.cell)}でよければ「ここに決める」`;
    if (sel.slot !== undefined && !targets(ctx).size) return '置けるマスがありません（合う囲いが要ります）';
    if (sel.shape && !targets(ctx).size) return 'この囲いは作れません（空きか柵が足りません）';
    if (sel.slot !== undefined) return '置くマスを選んでください（動物は囲いの中）';
    if (sel.shape) return '左上のマスを選んでください（数字は要る柵）';
    return 'タイルを置く・囲いを作る・柵を集める';
}

export function hintText(command, view) {
    if (command.type === 'wood') return '柵を集める';
    if (command.type === 'fence') return `${posName(command.cell)}に${SHAPES[command.shape].name}の囲い`;
    return `${nameOf(view.market[command.slot])}を${posName(command.cell)}に置く`;
}

export function sound(before, view) {
    if (view.logCount === before.logCount) return null;
    if (view.last?.born) return 'gain';
    return view.last?.type === 'wood' ? 'draw' : 'place';
}

export function resultRows(view) {
    const order = [...view.players].sort((a, b) => b.total - a.total || a.id - b.id);
    return order.map(p => ({ seat: p.id, place: order.findIndex(q => q.total === p.total) + 1, detail: `${p.total}点（囲い${p.score.pens}・種類${p.score.variety}・施設${p.score.shop + p.score.tree}）` }));
}
