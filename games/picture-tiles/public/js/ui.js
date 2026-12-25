/** ぽんと絵そろえの画面。席（捨て牌）・場・手の牌・役の表を、ビューから描く */

import TableUI, { $, escapeHtml } from './table-ui.js';
import { music } from './music.js';
import { MIN_PLAYERS, MAX_PLAYERS, kindOf, isStar, tileName, PICTURES, groupOf } from './game.js';
import { renderHelpPictures } from './help-pictures.js';

// 9種類の絵（24×24）
const ART = [
    '<circle cx="12" cy="14" r="8" fill="#e0483c"/><path d="M12 7c0-3 2-5 5-5" stroke="#3c7d3a" stroke-width="2.4" fill="none"/>',
    '<circle cx="12" cy="13" r="9" fill="#f39a2b"/><path d="M12 4c2-3 5-3 6-1-2 2-4 2-6 1z" fill="#3c7d3a"/>',
    '<g fill="#7a55b8"><circle cx="8" cy="9" r="3.6"/><circle cx="15" cy="9" r="3.6"/><circle cx="5.5" cy="14" r="3.4"/><circle cx="12" cy="14" r="3.6"/><circle cx="18.5" cy="14" r="3.4"/><circle cx="9" cy="19" r="3.4"/><circle cx="15" cy="19" r="3.4"/></g><path d="M12 6V1" stroke="#3c7d3a" stroke-width="2"/>',
    '<path d="M2 16v-4l3-1 3-4h8l3 4 3 1v4z" fill="#3b82c4"/><circle cx="7" cy="17" r="2.8" fill="#23272b"/><circle cx="17" cy="17" r="2.8" fill="#23272b"/>',
    '<path d="M2 15h20l-3 6H5z" fill="#b25b32"/><path d="M11 2v12H4zM13 5l7 9h-7z" fill="#5a9bd4"/>',
    '<path d="M22 12c0-1.5-2-2-4-2h-4L9 3H7l2 7H5L3 8H2l1 4-1 4h1l2-2h4l-2 7h2l5-7h4c2 0 4-.5 4-2z" fill="#5a6b80"/>',
    '<path d="M3 3l5 4h8l5-4v10c0 5-4 8-9 8s-9-3-9-8z" fill="#c98b4b"/><circle cx="8.5" cy="12" r="1.6"/><circle cx="15.5" cy="12" r="1.6"/><path d="M10 16l2 1.6 2-1.6" stroke="#23272b" stroke-width="1.4" fill="none"/>',
    '<path d="M2 12c3-6 11-8 16-1l4-5v12l-4-5c-5 7-13 5-16-1z" fill="#2aa7a0"/><circle cx="7" cy="11" r="1.6" fill="#23272b"/>',
    '<path d="M4 12a8 8 0 0 1 16 0c0 6-4 9-8 9s-8-3-8-9z" fill="#f2c233"/><path d="M19 11l4 2-4 2z" fill="#e0483c"/><circle cx="15" cy="10" r="1.6" fill="#23272b"/><path d="M6 13c3 0 5 1 6 3-3 2-6 0-6-3z" fill="#d99a00"/>'
];

export function tileHtml(tile, { cls = '', tag = 'div' } = {}) {
    const k = kindOf(tile);
    return `<${tag} class="tile g${groupOf(k)} ${isStar(tile) ? 'star' : ''} ${cls}" data-tile="${tile}" ${tag === 'button' ? 'type="button"' : ''} aria-label="${tileName(tile)}">
        <svg viewBox="0 0 24 24" aria-hidden="true">${ART[k]}</svg><b>${PICTURES[k]}</b>${isStar(tile) ? '<i class="st">★</i>' : ''}</${tag}>`;
}

export default class UI extends TableUI {
    constructor() {
        super({
            title: 'ぽんと絵そろえ', min: MIN_PLAYERS, max: MAX_PLAYERS, defaultCount: 3,
            settings: [{ key: 'rounds', label: '局数', default: '3', options: [['1', '1局'], ['3', '3局'], ['5', '5局']] }]
        });
        $('#title-art').innerHTML = ['a', 'd', 'g', 'I'].map(t => tileHtml(t)).join('');
        renderHelpPictures($('#help'), tileHtml);
        const dialog = document.createElement('dialog');
        dialog.id = 'yaku';
        dialog.className = 'sheet';
        dialog.innerHTML = `<h2 tabindex="-1" autofocus>役の表</h2><div class="help-body">${$('#help .yaku').outerHTML}</div><div class="buttons"><button type="button" class="btn secondary close">閉じる</button></div>`;
        document.body.append(dialog);
        dialog.querySelector('.close').addEventListener('click', () => dialog.close());
        dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    }

    resetSelection() {
        this.sel = null;
    }

    canAct(view = this.view) {
        if (!view || view.you === null || view.phase === 'end') return false;
        if (view.phase === 'show') return !view.ready.includes(view.you);
        return view.turn === view.you;
    }

    who(seat) {
        return seat === this.view.you ? 'あなた' : escapeHtml(this.view.players[seat].name);
    }

    render() {
        const view = this.view;
        const mine = view.phase === 'discard' && this.canAct();
        if (!mine) this.sel = null;
        $('#mode-info').textContent = view.phase === 'end' ? '終了' : `${view.round}/${view.rounds}局・山 ${view.wall}`;
        const drawnAt = view.drawn ? view.hand.lastIndexOf(view.drawn) : -1;
        const hand = view.hand.map((tile, i) => tileHtml(tile, { tag: 'button', cls: `${mine ? 'playable' : ''} ${i === drawnAt ? 'drawn' : ''} ${i === this.sel ? 'picked' : ''}` })).join('');
        $('#board').innerHTML = `
            <div class="seats">${view.players.map(p => this.seatHtml(p)).join('')}</div>
            <div class="stage">${this.stageHtml()}</div>
            <div class="hand">${hand}</div>
            <div class="actions">${this.actionsHtml()}</div>`;
    }

    seatHtml(p) {
        const view = this.view;
        return `<div class="seat ${view.phase === 'discard' && view.turn === p.id ? 'active' : ''} ${p.id === view.you ? 'me' : ''}">
            <span class="s-name">${this.who(p.id)}</span>
            <div class="s-line"><b>${view.scores[p.id]}</b>点</div>
            <div class="river">${view.rivers[p.id].slice(-7).map(t => tileHtml(t, { cls: 'mini' })).join('')}</div></div>`;
    }

    stageHtml() {
        const view = this.view;
        const r = view.result;
        if (view.phase === 'show' || (view.phase === 'end' && r)) {
            if (r.winner === null) return '<p class="message">山がなくなりました。この局は<b>引き分け</b>です</p>';
            return `<p class="message"><b>${this.who(r.winner)}</b>の${r.from === null ? 'ツモ' : 'ロン'}！ <b>${r.points}点</b></p>
                <div class="won">${r.tiles.map(t => tileHtml(t)).join('')}</div>
                <p class="message">${r.yaku.map(y => `${y.name} ${y.points}`).join('　')}</p>`;
        }
        const last = view.last ? `<div class="lastdis">${tileHtml(view.last.tile)}</div><p class="message"><b>${this.who(view.last.seat)}</b>が捨てた牌</p>` : '';
        let text = '';
        if (view.phase === 'claim') text = this.canAct() ? 'この牌で<b>ロン</b>できます' : 'ほかの人の番を待っています';
        else text = this.canAct() ? (view.canTsumo ? '<b>そろいました！</b>' : '要らない牌を1枚捨てます') : `<b>${this.who(view.turn)}</b>の番`;
        return `${last}<p class="message">${text}</p>`;
    }

    actionsHtml() {
        const view = this.view;
        const table = '<button type="button" class="btn secondary" data-act="table">役の表</button>';
        if (view.phase === 'end') return this.endButtons() + table;
        if (!this.canAct()) return table;
        if (view.phase === 'show') return `<button type="button" class="btn primary" data-act="next">${view.round < view.rounds ? '次の局へ' : '結果へ'}</button>${table}`;
        if (view.phase === 'claim') return `<button type="button" class="btn primary" data-act="ron">ロン！</button><button type="button" class="btn secondary" data-act="pass">見送る</button>${table}`;
        return `${view.canTsumo ? '<button type="button" class="btn primary" data-act="tsumo">あがり！</button>' : ''}${this.sel !== null ? '<button type="button" class="btn primary" data-act="discard">捨てる</button>' : ''}${table}`;
    }

    onTap(event) {
        const target = event.target.closest('button');
        if (!target) return;
        const act = target.dataset.act;
        if (act === 'table') return $('#yaku').showModal();
        if (!this.canAct()) return;
        // 操作した直後の2回目の押しは、同じ場所に出た次のボタンに当たるので捨てる（キーボードは detail が 0）
        if (event.detail > 0 && performance.now() - this.sentAt < 400) return;
        if (act === 'discard') return this.discardSelected();
        if (act) return this.send({ type: act });
        if (!target.dataset.tile || this.view.phase !== 'discard') return;
        const index = [...target.parentElement.children].indexOf(target);
        if (this.sel === index) return this.discardSelected();
        music.play('select');
        this.sel = index;
        this.render();
    }

    discardSelected() {
        const tile = this.view.hand[this.sel];
        if (tile === undefined) return;
        this.sel = null;
        this.send({ type: 'discard', tile });
    }

    send(command) {
        this.sentAt = performance.now();
        this.controller.send(command);
    }

    applyHint(command) {
        if (command.type === 'discard') this.sel = this.view.hand.lastIndexOf(command.tile);
    }

    markHint(command) {
        const q = command.type === 'discard' ? [`.hand .tile:nth-child(${this.view.hand.lastIndexOf(command.tile) + 1})`, '[data-act="discard"]'] : [`[data-act="${command.type}"]`];
        q.forEach(s => $(`#board ${s}`)?.classList.add('recommended'));
    }

    resultTitle(view) {
        return view.winners.length > 1 ? '引き分け' : null;
    }

    resultData(view) {
        const rows = view.players.map(p => ({ seat: p.id, score: `${view.scores[p.id]}点`, value: view.scores[p.id], sub: `あがり ${view.history.filter(h => h.winner === p.id).length}回` }));
        return { note: `${view.rounds}局の点がいちばん多い人の勝ちです`, rows: rows.sort((a, b) => b.value - a.value) };
    }
}
