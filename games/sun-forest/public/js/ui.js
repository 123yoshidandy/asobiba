/**
 * フォトシンセシスの画面
 * - 盤（SVG）。自分の木を押すと「育てる・切る・種をまく」、空きのマスを押して種の行き先を選ぶ
 * - 下の段で仕入れと、番を終える。影のマスは暗く、日は盤の外の丸
 */
import BaseUI, { $, escapeHtml } from './base-ui.js';
import { eventText, MIN_PLAYERS, MAX_PLAYERS, ROUNDS, GROW_COST, COLLECT_COST, SIZE_NAMES } from './game.js';
import { normalizeLevel } from './cpu-player.js';
import { local } from './game-controller.js';
import { boardSvg, titleArt, SEAT_COLORS, SEAT_MARKS } from './art.js';
import { leafOf } from './board.js';
import { music } from './music.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const CONFIRM_GUARD_MS = 450; // 確かめに替わった直後の、指やマウスの押し直しは受け付けない（キーボードと読み上げは通す）
const DELAY = 650;

export default class UI extends BaseUI {
    constructor() {
        super({
            title: 'フォトシンセシス',
            local,
            keys: [['count', 'count', Number], ['level', 'level']],
            normalize: (s) => ({ count: [2, 3, 4].includes(Number(s?.count)) ? Number(s.count) : 2, level: normalizeLevel(s?.level) }),
            players: (s, me) => [{ name: me }, ...Array.from({ length: s.count - 1 }, (_, i) => ({ name: `CPU${i + 1}`, isCPU: true }))],
            options: () => ({}),
            eventText,
            lobby: {
                cpuStepDelayMs: DELAY, minPlayers: MIN_PLAYERS, maxPlayers: MAX_PLAYERS,
                settings: [{ key: 'level', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] }]
            }
        });
        $('title-art').innerHTML = titleArt();
        $('forest').addEventListener('click', (e) => {
            const cell = e.target.dataset?.cell;
            if (cell !== undefined) this.tap(Number(cell));
        });
        $('cell-actions').addEventListener('click', (e) => {
            const b = e.target.closest('button[data-act]');
            if (!b) return;
            if (b.dataset.act === 'seed') {
                this.pending = null;
                this.seeding = !this.seeding;
                this.draw();
            } else this.send({ type: b.dataset.act, cell: this.selected });
        });
        $('shop').addEventListener('click', (e) => {
            const b = e.target.closest('button[data-size]');
            if (b) this.confirmed({ type: 'buy', size: Number(b.dataset.size) }, e.detail);
        });
        $('pass').addEventListener('click', (e) => {
            // できる手が残っていなければ、確かめずに終える
            if (this.myTurn && !this.view.actions.some(a => a.type !== 'pass')) this.send({ type: 'pass' });
            else this.confirmed({ type: 'pass' }, e.detail);
        });
    }

    // 最初の配置・仕入れ・番を終える：1回目は下見、同じものをもう一度押すと決まる
    confirmed(command, detail = 0) {
        if (!this.myTurn) return;
        const key = `${command.type}:${command.cell ?? command.size ?? ''}`;
        if (this.pending?.key === key) {
            if (detail > 0 && performance.now() < this.guardUntil) return;
            return this.send(command);
        }
        this.guardUntil = performance.now() + CONFIRM_GUARD_MS;
        this.pending = { key, ...command };
        this.seeding = false;
        this.hint = [];
        music.play('select');
        this.draw();
    }

    resetBoard() {
        this.pending = null;
        this.selected = -1;
        this.seeding = false;
        this.hint = [];
        this.sent = false;
    }

    get myTurn() {
        return super.myTurn && !this.sent;
    }

    send(command) {
        if (!this.myTurn) return;
        this.sent = true;
        this.pending = null;
        this.selected = -1;
        this.seeding = false;
        this.hint = [];
        this.controller.send(command);
    }

    actions(type) {
        return this.myTurn ? this.view.actions.filter(a => a.type === type) : [];
    }

    tap(cell) {
        if (!this.myTurn) return;
        this.hint = [];
        if (this.view.phase === 'setup') {
            if (this.actions('place').some(a => a.cell === cell)) this.confirmed({ type: 'place', cell });
            return;
        }
        if (this.seeding && this.actions('seed').some(a => a.from === this.selected && a.to === cell)) {
            this.send({ type: 'seed', from: this.selected, to: cell });
            return;
        }
        this.seeding = false;
        this.pending = null;
        this.selected = cell;
        this.draw();
    }

    targets() {
        const v = this.view;
        if (!this.myTurn) return [];
        if (v.phase === 'setup') return this.actions('place').map(a => a.cell);
        return this.seeding ? this.actions('seed').filter(a => a.from === this.selected).map(a => a.to) : [];
    }

    render(fresh) {
        // 返事を待っていなければ、出来事のない更新（つなぎ直しで送った操作が失われたときなど）でも押せるように戻す
        if (fresh.length || !this.controller?.awaitingResponse) this.sent = false;
        // 手が進んだら、下見は消す
        if (fresh.length) this.pending = null;
        for (const e of fresh) {
            if (e.type === 'collect') music.play('gain');
            else if (e.type === 'shine') {
                music.play('turn');
                const me = this.view.seat;
                if (me !== null) this.announce(`日が移りました：光 +${e.light[me]}`);
            } else if (e.type !== 'over') music.play('place');
        }
        this.draw();
    }

    draw() {
        const v = this.view;
        const pending = this.myTurn ? this.pending : null;
        const preview = pending?.type === 'place' ? { cell: pending.cell, seat: v.seat } : null;
        $('forest').innerHTML = boardSvg(v.trees, v.sun, { targets: this.targets(), selected: this.selected, hint: this.hint, preview });
        $('scoreboard').innerHTML = v.players.map(p => `<div class="who${!v.over && v.current === p.id ? ' active' : ''}" style="--c:${SEAT_COLORS[p.id]}">
            <span class="nm"><i>${SEAT_MARKS[p.id]}</i>${escapeHtml(this.nameOf(p.id))}</span><span>光<b>${p.light}</b> 点<b>${p.points}</b></span></div>`).join('');
        const me = v.players[v.seat ?? v.current ?? 0];
        const top = v.tokens.map((t, i) => (t === null ? '' : `${'・'.repeat(i + 1)}${t}`)).filter(Boolean).join(' ');
        let text = v.over ? this.resultTitle() : `${this.nameOf(v.current)}の番です`;
        if (!v.over && v.current === v.seat) text = v.phase === 'setup' ? '白い枠の外周に、木を置きます' : this.seeding ? '種をまくマスを押します' : '自分の木を押すか、仕入れます';
        if (pending) text = { place: '同じマスをもう一度押すと置きます', buy: 'もう一度押すと仕入れます', pass: 'もう一度押すと番を終えます' }[pending.type];
        $('status').textContent = `${text}（${v.over ? ROUNDS : v.round + 1}/${ROUNDS}）`;
        $('tokens').textContent = `切ると：${top}`;
        const tree = v.trees[this.selected];
        const can = (type) => this.actions(type).some(a => (type === 'seed' ? a.from : a.cell) === this.selected);
        const buttons = [];
        const spent = this.myTurn && v.used.includes(this.selected);
        if (tree && tree.seat === v.seat && this.myTurn && !spent) {
            if (tree.size < 3) buttons.push(`<button type="button" class="btn primary" data-act="grow"${can('grow') ? '' : ' disabled'}>育てる（光${GROW_COST[tree.size]}）</button>`);
            else buttons.push(`<button type="button" class="btn primary" data-act="collect"${can('collect') ? '' : ' disabled'}>切る（光${COLLECT_COST}）</button>`);
            if (tree.size > 0) buttons.push(`<button type="button" class="btn secondary" data-act="seed" aria-pressed="${this.seeding}"${can('seed') ? '' : ' disabled'}>${this.seeding ? 'やめる' : '種（光1）'}</button>`);
        }
        $('cell-actions').innerHTML = buttons.join('') || `<span class="note">${spent ? 'このマスは、この番にもう使いました' : this.selected >= 0 ? `土 ${'・'.repeat(leafOf(this.selected))}` : ''}</span>`;
        $('shop').innerHTML = SIZE_NAMES.map((name, size) => `<button type="button" class="buy${pending?.type === 'buy' && pending.size === size ? ' pending' : ''}" data-size="${size}"${this.actions('buy').some(a => a.size === size) ? '' : ' disabled'}>
            <b>${name}</b><small>${pending?.type === 'buy' && pending.size === size ? 'もう一度押す' : me.prices[size] === null ? '品切れ' : `光${me.prices[size]}で仕入れ`}</small><small>手元 ${me.avail[size]}</small></button>`).join('');
        $('pass').disabled = !this.actions('pass').length;
        $('pass').textContent = pending?.type === 'pass' ? 'もう一度押して終える' : '番を終える';
        $('pass').classList.toggle('pending', pending?.type === 'pass');
        $('controls').style.visibility = v.seat === null || v.over ? 'hidden' : '';
    }

    showHint(command) {
        const text = { pass: '番を終える', buy: `${SIZE_NAMES[command.size]}を仕入れる`, grow: '光る木を育てる', collect: '光る木を切る', seed: '光る木から、光るマスへ種をまく', place: '光るマスに置く' }[command.type];
        this.hint = [command.cell, command.from, command.to].filter(c => c !== undefined);
        if (command.cell !== undefined || command.from !== undefined) this.selected = command.cell ?? command.from;
        this.toast(`ヒント：${text}`);
        this.draw();
    }

    resultBoard() {
        const v = this.view;
        return `<ul class="ranks">${v.players.map(p => `<li><span class="nm">${SEAT_MARKS[p.id]} ${escapeHtml(this.nameOf(p.id))}</span><span><b>${v.scores[p.id]}点</b>（木 ${p.points}＋光 ${v.scores[p.id] - p.points}）</span></li>`).join('')}</ul>`;
    }
}
