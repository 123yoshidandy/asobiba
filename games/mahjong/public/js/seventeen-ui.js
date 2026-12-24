/**
 * 17歩の画面。ui.js の対局画面の中（#seventeen）に、選ぶ画面と捨てる画面を描く
 * ビューだけを見て描く。操作は ui.send() で送る
 */

import { tileHtml, kindTileHtml } from './art.js';
import { kindOf } from './tiles.js';
import { handWaits, valueOf, HAND_SIZE, DISCARD_LIMIT, MANGAN_BASE } from './seventeen.js';
import { music } from './music.js';

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export default class SeventeenUI {
    constructor(ui, el) {
        this.ui = ui;
        this.el = el;
        this.reset();
        el.addEventListener('click', event => {
            const button = event.target.closest('button[data-s17]');
            if (button) this.onClick(button.dataset.s17, Number(button.dataset.id));
        });
    }

    reset() {
        this.picked = [];      // 選んでいる13枚
        this.selected = null;  // 捨てる牌（1回目のタップ）
        this.hint = null;
        this.hand = 0;
    }

    onClick(act, id) {
        const view = this.ui.view;
        const o = view?.options;
        if (act === 'result') {
            this.ui.boardView = false;
            return this.ui.render();
        }
        if (act === 'again') return void (this.ui.controller?.isOnline ? this.ui.online.rematch() : this.ui.playAgain());
        if (act === 'hint') return this.showHint();
        if (!o) return;
        if (o.type === 'select') {
            if (act === 'pool' || act === 'unpick') {
                if (this.picked.includes(id)) this.picked = this.picked.filter(t => t !== id);
                else if (this.picked.length < HAND_SIZE) this.picked.push(id);
                else return this.ui.toast('13枚選んでいます。どれかを外してから選んでください');
                music.play('select');
                this.hint = null;
                return this.ui.render();
            }
            if (act === 'clear') {
                this.picked = [];
                return this.ui.render();
            }
            if (act === 'decide') this.ui.send({ type: 'select', tiles: [...this.picked] });
            return;
        }
        if (o.type === 'discard' && act === 'pool') {
            if (this.selected === id) {
                this.selected = null;
                this.ui.send({ type: 'discard', tile: id });
                return;
            }
            this.selected = id;
            music.play('select');
            this.ui.render();
        }
    }

    showHint() {
        const command = this.ui.controller?.isOnline ? null : this.ui.controller?.suggest();
        if (!command) return;
        if (command.type === 'select') this.picked = [...command.tiles];
        if (command.type === 'discard') this.selected = command.tile;
        this.hint = command.type;
        music.play('select');
        this.ui.render();
    }

    render(view, fresh) {
        if (this.hand !== view.handNo) {
            this.picked = [];
            this.selected = null;
            this.hint = null;
            this.hand = view.handNo;
        }
        const type = view.options?.type;
        if (type !== 'discard') this.selected = null;
        const me = view.you === null ? null : view.players[view.you];
        let html = this.infoHtml(view);
        if (view.phase === 'select') html += me && type === 'select' ? this.selectHtml(view, me) : this.waitingHtml(view, me);
        else html += this.tableHtml(view, me);
        this.el.innerHTML = html;
        this.playSound(view, fresh);
        this.renderResult(view);
    }

    infoHtml(view) {
        const scores = view.players.map(p => `<span class="s17-score${view.turn === p.id ? ' active' : ''}">${p.id === view.dealer ? '親 ' : ''}${escapeHtml(p.name)} <b>${p.score.toLocaleString()}</b></span>`).join('');
        return `<div class="s17-info"><span>${view.roundName}（全${view.totalHands}局）</span><span class="s17-dora">ドラ表示 ${tileHtml(view.doraIndicators[0], { size: 'sm' })}</span></div>`
            + `<div class="s17-info">${scores}</div>`;
    }

    // 待ちの一覧。満貫に届くかは、一発と裏ドラを数えない打点で分ける
    waitsHtml(waits, furiten = false) {
        return `<span class="s17-waits">待ち${waits.map(w => `<span class="wait">${kindTileHtml(w.kind, { size: 'xs' })}<small class="${w.mangan ? '' : 'no-yaku'}">${w.mangan ? '満貫' : '裏次第'}</small></span>`).join('')}`
            + `${furiten ? '<span class="furiten">フリテン</span>' : ''}</span>`;
    }

    previewWaits(view, me, tiles) {
        const ctx = { seatWind: me.seatWind, roundWind: view.handNo > 4 ? 28 : 27, dealer: me.id === view.dealer, doraIndicators: view.doraIndicators };
        return handWaits(tiles).map(kind => ({ kind, mangan: (valueOf(tiles, kind, ctx)?.base ?? 0) >= MANGAN_BASE }));
    }

    buttonTile(act, id, cls = '', size = 'md') {
        return `<button type="button" class="s17-tile ${cls}" data-s17="${act}" data-id="${id}">${tileHtml(id, { size })}</button>`;
    }

    selectHtml(view, me) {
        const picked = [...this.picked].sort((a, b) => a - b);
        const slots = Array.from({ length: HAND_SIZE }, (_, i) => (picked[i] === undefined
            ? '<span class="s17-slot"></span>' : this.buttonTile('unpick', picked[i]))).join('');
        const waits = picked.length === HAND_SIZE ? this.previewWaits(view, me, picked) : [];
        let status;
        if (picked.length < HAND_SIZE) status = `34枚から13枚を選んで、テンパイを作ります（あと${HAND_SIZE - picked.length}枚）`;
        else if (!waits.length) status = 'テンパイしていないので決められません。牌を入れ替えてください';
        else status = this.waitsHtml(waits);
        const pool = me.pool.map(id => this.buttonTile('pool', id, this.picked.includes(id) ? 'picked' : '', 'lg')).join('');
        const hint = this.ui.controller?.isOnline ? '' : '<button type="button" class="act" data-s17="hint">ヒント</button>';
        return `<div class="s17-hand">${slots}</div><div class="s17-status" role="status">${status}</div>`
            + `<div class="s17-pool s17-pick">${pool}</div>`
            + `<div class="s17-buttons">${hint}<button type="button" class="act skip" data-s17="clear">全部はずす</button>`
            + `<button type="button" class="act win" data-s17="decide"${waits.length ? '' : ' disabled'}>これで決める</button></div>`;
    }

    // 選び終わって相手を待つ人と、観戦者
    waitingHtml(view, me) {
        const ready = view.players.map(p => `<li>${escapeHtml(p.name)}：${p.ready ? '決めた' : '選んでいます'}</li>`).join('');
        const hand = me?.hand
            ? `<div class="s17-hand">${me.hand.map(id => tileHtml(id, { size: 'md' })).join('')}</div>`
            + (view.me ? `<div class="s17-status">${this.waitsHtml(view.me.waits)}</div>` : '') : '';
        return `${hand}<ul class="s17-ready">${ready}</ul>`;
    }

    pondHtml(view, p) {
        const tiles = p.discards.map((id, i) => tileHtml(id, { size: 'sm', cls: i === p.discards.length - 1 ? 'last' : '' })).join('');
        return `<div class="s17-pond"><div class="s17-name">${escapeHtml(p.name)}の捨て牌 ${p.discards.length}/${DISCARD_LIMIT}</div><div class="s17-discards">${tiles}</div></div>`;
    }

    tableHtml(view, me) {
        const order = me ? [view.players[1 - me.id], me] : view.players;
        let html = `<div class="s17-ponds">${order.map(p => this.pondHtml(view, p)).join('')}</div>`;
        if (view.phase === 'end') {
            const again = this.ui.controller?.lobby?.spectator ? '' : '<button type="button" class="act" data-s17="again">もう一度</button>';
            return `${html}<div class="s17-buttons"><button type="button" class="act skip" data-s17="result">結果</button>${again}</div>`;
        }
        if (!me?.hand) return html;
        const myTurn = view.options?.type === 'discard';
        html += `<div class="s17-hand">${me.hand.map(id => tileHtml(id, { size: 'md' })).join('')}</div>`;
        if (view.me) html += `<div class="s17-status">${this.waitsHtml(view.me.waits, view.me.furiten)}</div>`;
        const waits = new Set((view.me?.waits ?? []).map(w => w.kind));
        const pool = me.pool.map(id => this.buttonTile('pool', id, [this.selected === id ? 'selected' : '', waits.has(kindOf(id)) ? 'mine-wait' : ''].join(' '))).join('');
        const hint = myTurn && !this.ui.controller?.isOnline ? '<button type="button" class="act" data-s17="hint">ヒント</button>' : '';
        const prompt = myTurn ? 'あなたの番：捨てる牌を2回タップ（色の付いた牌は自分の待ち。捨てるとフリテン）' : view.phase === 'discard' ? '相手の番です' : '';
        return `${html}<div class="s17-status">${prompt}</div><div class="s17-pool${myTurn ? ' my-turn' : ''}">${pool}</div><div class="s17-buttons">${hint}</div>`;
    }

    playSound(view, fresh) {
        if (!fresh.length) return;
        if (fresh.some(e => e.type === 'end')) return music.play(view.final?.find(f => f.seat === view.you)?.rank === 1 ? 'win' : 'lose');
        if (fresh.some(e => e.type === 'result')) {
            const delta = view.result?.deltas?.[view.you] ?? 0;
            return music.play(delta > 0 ? 'gain' : delta < 0 ? 'pay' : 'notify');
        }
        if (fresh.some(e => e.type === 'discard')) music.play('place');
    }

    renderResult(view) {
        const overlay = document.getElementById('overlay-result');
        const body = document.getElementById('result-body');
        const buttons = document.getElementById('result-buttons');
        delete body.dataset.key;
        if (view.phase === 'end') {
            overlay.hidden = Boolean(this.ui.boardView);
            const rows = view.final.map(f => `<tr><td class="rank">${f.rank}位</td><td>${escapeHtml(view.players[f.seat].name)}</td><td class="num">${f.score.toLocaleString()}</td></tr>`).join('');
            body.innerHTML = `${view.result ? this.resultHtml(view) : ''}<div class="result-title"><span class="big">終局</span></div><table class="score-table">${rows}</table>`;
            buttons.innerHTML = '<button class="btn primary" data-act="again">もう一度</button><button class="btn secondary" data-act="look">盤を見る</button><button class="btn secondary" data-act="home">ホーム</button>';
            return;
        }
        const waiting = this.ui.controller.isOnline && view.options?.type !== 'next';
        if (view.phase !== 'result' || (view.options?.type !== 'next' && !waiting)) {
            overlay.hidden = true;
            return;
        }
        overlay.hidden = false;
        body.innerHTML = this.resultHtml(view);
        const names = view.waiting.map(seat => escapeHtml(view.players[seat].name)).join('・');
        buttons.innerHTML = waiting
            ? `<button class="btn primary" disabled>${names ? `${names}を待っています` : '次の局へ進みます'}</button>`
            : '<button class="btn primary" data-act="next">次へ</button>';
    }

    resultHtml(view) {
        const r = view.result;
        const name = (seat) => escapeHtml(view.players[seat].name);
        let html = '';
        if (r.win) {
            const w = r.win;
            const yaku = w.yaku.map(y => `<li><span>${escapeHtml(y.name)}</span><span class="han">${w.yakuman ? '役満' : `${y.han}翻`}</span></li>`).join('');
            html += `<div class="result-title"><span class="big">ロン</span><span class="who">${name(w.seat)}</span><span class="muted">${name(w.from)}から</span></div>`
                + `<ul class="yaku-list">${yaku}</ul><div class="points"><span class="limit">${w.limit}</span>${w.yakuman ? '' : `${w.fu}符${w.han}翻 `}${w.points.toLocaleString()}点</div>`;
        } else {
            html += '<div class="result-title"><span class="big">流局</span></div>';
        }
        html += `<div class="tenpai-hands">${r.hands.map((hand, seat) => `<div class="row"><span class="name">${name(seat)}</span>${hand.map(id => tileHtml(id, { size: 'sm' })).join('')}`
            + `${r.win?.seat === seat ? tileHtml(r.win.tile, { size: 'sm', cls: 'win-tile' }) : ''}</div>`).join('')}</div>`;
        html += `<div class="result-dora">ドラ${r.doraIndicators.map(id => tileHtml(id, { size: 'sm' })).join('')}<span class="gap"></span>裏ドラ${r.uraIndicators.map(id => tileHtml(id, { size: 'sm' })).join('')}</div>`;
        return html;
    }
}
