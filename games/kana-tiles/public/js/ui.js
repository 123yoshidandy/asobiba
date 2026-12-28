/**
 * かな牌ならべの画面。上から、点・盤・手元の牌
 * 手元の牌を選んで盤のマスを押すと下書きで置き、「決定」で出す。画面はビューだけを見て描く
 */

import Shell, { $, escapeHtml } from './shell.js';
import { MAX_PLAYERS, MIN_PLAYERS } from './game.js';
import { SIZE, evaluate, premiumAt } from './rules.js';
import { TILE_POINTS } from './tiles.js';
import { CPU_OPTIONS } from './cpu-player.js';
import { resultSound } from './game-view.js';
import { music } from './music.js';
import { currentUser } from './netplay/user-stats.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#setup-rows'));

const ROWS = [
    { key: 'count', label: '人数', values: [2, 3, 4].map((n) => ({ value: n, label: `${n}人` })), default: 2 },
    { key: 'level', label: 'CPU', values: CPU_OPTIONS, default: 'normal' }
];
const PREMIUM = { T: '言3', D: '言2', t: '字3', d: '字2' };

const face = (tile) => `${tile}<small>${TILE_POINTS[tile]}</small>`;

export default class UI extends Shell {
    constructor() {
        super({
            id: 'kana-tiles',
            title: 'かな牌ならべ',
            rows: ROWS,
            Controller: LocalGameController,
            saves: { load: loadSavedGame, peek: peekSavedGame, clear: clearSavedGame },
            setup: (settings) => ({
                players: [{ name: currentUser() || 'あなた', isCPU: false },
                    ...Array.from({ length: settings.count - 1 }, (_, i) => ({ name: `CPU${i + 1}`, isCPU: true }))],
                options: {},
                level: settings.level
            }),
            lobby: {
                minPlayers: MIN_PLAYERS,
                maxPlayers: MAX_PLAYERS,
                cpuStepDelayMs: 900,
                settings: [{ key: 'cpuLevel', label: 'CPU の強さ', options: CPU_OPTIONS }]
            }
        });
        $('#title-art').innerHTML = ['こ', 'と', 'は'].map((ch) => `<span class="tile">${face(ch)}</span>`).join('');
        this.resetDraft();
    }

    // 下書き：pending は [{ at, index }]（index は手元の何枚目か）
    resetDraft() {
        this.pending = [];
        this.picked = null;      // 選んでいる手元の牌
        this.swap = null;        // 交換で返す牌（交換の操作中だけ Set）
        this.passing = false;    // パスの確認中
    }

    began() {
        this.resetDraft();
        this.seen = 0;
    }

    canAct() {
        const view = this.view;
        return !!view && view.phase === 'play' && view.you !== null && view.turn === view.you;
    }

    draftTiles() {
        return this.pending.map(({ at, index }) => ({ at, tile: this.view.rack[index] }));
    }

    tapped(el) {
        if (!this.canAct()) return;
        const { tap } = el.dataset;
        this.hint = null;
        if (tap !== 'pass') this.passing = false;
        if (tap === 'rack') this.tapRack(Number(el.dataset.index));
        else if (tap === 'cell') this.tapCell(Number(el.dataset.at));
        else if (tap === 'back') this.resetDraft();
        else if (tap === 'place') {
            this.controller.send({ type: 'place', tiles: this.draftTiles() });
            return;
        } else if (tap === 'swap') this.tapSwap();
        else if (tap === 'pass') {
            if (this.passing) {
                // 素早い二度押しは、確かめたことにしない
                if (performance.now() - this.passingAt < 400) return;
                this.resetDraft();
                this.controller.send({ type: 'pass' });
                return;
            }
            this.resetDraft();
            this.passing = true;
            this.passingAt = performance.now();
        }
        this.render();
    }

    tapRack(index) {
        if (this.swap) {
            if (this.swap.has(index)) this.swap.delete(index);
            else this.swap.add(index);
        } else if (this.pending.some((p) => p.index === index)) this.pending = this.pending.filter((p) => p.index !== index);
        else this.picked = this.picked === index ? null : index;
    }

    tapCell(at) {
        if (this.swap) return;
        const placed = this.pending.find((p) => p.at === at);
        if (placed) {
            this.pending = this.pending.filter((p) => p !== placed);
            this.picked = placed.index;
        } else if (this.picked !== null && !this.view.board[at]) {
            this.pending.push({ at, index: this.picked });
            this.picked = null;
        }
    }

    tapSwap() {
        if (!this.swap) {
            this.resetDraft();
            this.swap = new Set();
            return;
        }
        const tiles = [...this.swap].map((index) => this.view.rack[index]);
        if (!tiles.length) {
            this.swap = null;
            return;
        }
        this.resetDraft();
        this.controller.send({ type: 'exchange', tiles });
    }

    showHint() {
        if (!this.canAct() || this.controller.isOnline) return;
        const command = this.controller.hint();
        if (!command) return;
        music.play('select');
        this.resetDraft();
        if (command.type === 'place') {
            const used = new Set();
            this.pending = command.tiles.map(({ at, tile }) => {
                const index = this.view.rack.findIndex((t, i) => t === tile && !used.has(i));
                used.add(index);
                return { at, index };
            });
        } else if (command.type === 'exchange') {
            const used = new Set();
            this.swap = new Set(command.tiles.map((tile) => {
                const index = this.view.rack.findIndex((t, i) => t === tile && !used.has(i));
                used.add(index);
                return index;
            }));
        }
        this.hint = { at: this.view.logCount, command };
        this.render();
    }

    effects(before, view) {
        if (before === view || before.logCount === view.logCount) return;
        this.resetDraft();
        this.render();
        if (view.phase === 'end') music.play(resultSound(view), { delay: 0.2 });
        else if (view.last?.type === 'place') music.play('place');
        else music.play('select');
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    lastText() {
        const { last } = this.view;
        if (!last) return '中央のマスを通して言葉を置きます';
        const who = this.nameOf(last.seat);
        if (last.type === 'place') return `${who}：${last.words.map((w) => w.text).join('、')} ${last.points}点`;
        return last.type === 'pass' ? `${who}がパス` : `${who}が${last.count}枚を交換`;
    }

    // 下書きの判定と、案内の文
    guide() {
        const view = this.view;
        if (view.phase === 'end') return this.resultText(view).title;
        if (view.you === null) return '観戦しています';
        if (view.turn !== view.you) return `${this.nameOf(view.turn)}の番です`;
        if (this.passing) return 'もう一度「パス」で手番を終えます';
        if (this.swap) return `返す牌を選びます（山は${view.bag}枚）`;
        if (this.hint && this.hint.command.type === 'pass') return 'おすすめ：パス';
        if (this.pending.length) {
            const result = evaluate(view.board, view.rack, this.draftTiles());
            return result.error ?? `${result.words.map((w) => w.text).join('、')}：${result.points}点`;
        }
        return this.picked === null ? '手元の牌を選びます' : '置くマスを押します';
    }

    render() {
        const view = this.view;
        if (!view) return;
        if (view.turn !== view.you || view.phase !== 'play') this.resetDraft();
        $('#mode-info').textContent = view.phase === 'end' ? '終了' : `山 ${view.bag}枚`;
        const players = view.players.map((p) => `<li class="${view.phase === 'play' && view.turn === p.id ? 'turn' : ''}">`
            + `<b class="ellipsis">${escapeHtml(this.nameOf(p.id))}</b><em>${view.scores[p.id]}</em></li>`).join('');
        const fresh = new Set(view.last?.type === 'place' ? view.last.cells : []);
        const draft = new Map(this.pending.map((p) => [p.at, view.rack[p.index]]));
        const cells = Array.from({ length: SIZE * SIZE }, (_, at) => {
            const premium = premiumAt(at);
            const tile = view.board[at] ?? draft.get(at);
            const kind = draft.has(at) ? 'draft' : view.board[at] ? `set ${fresh.has(at) ? 'fresh' : ''}` : premium ? `p-${premium}` : '';
            const hinted = this.hint && draft.has(at) ? ' recommended' : '';
            const content = tile ? face(tile) : premium ? PREMIUM[premium] : '';
            return `<button type="button" class="cell ${kind}${hinted}" data-tap="cell" data-at="${at}" aria-label="${Math.floor(at / SIZE) + 1}行${(at % SIZE) + 1}列 ${tile ?? content}">${content}</button>`;
        }).join('');
        const rack = view.rack.map((tile, index) => {
            const used = this.pending.some((p) => p.index === index);
            const chosen = this.swap ? this.swap.has(index) : this.picked === index;
            return `<button type="button" class="tile ${used ? 'used' : ''} ${chosen ? 'chosen' : ''}" data-tap="rack" data-index="${index}">${face(tile)}</button>`;
        }).join('');
        const rest = view.hands ? view.players.filter((p) => p.id !== view.you).map((p) => `${p.name}の残り：${view.hands[p.id].join('') || 'なし'}`).join('　') : '';
        $('#table').innerHTML = `<ul class="scores">${players}</ul><div class="board">${cells}</div><div class="rack">${rack}</div>`;
        // 終局のあとは、最後の手の代わりに、ほかの人の残りの牌を出す
        $('#message').classList.toggle('ended', Boolean(rest));
        $('#message').innerHTML = `<div class="last">${escapeHtml(rest || this.lastText())}</div><div>${escapeHtml(this.guide())}</div>`;
        let actions;
        if (view.phase === 'end') actions = this.endActions();
        else if (view.you === null) actions = '<span class="act-label">観戦しています</span>';
        else {
            const off = this.canAct() ? '' : 'disabled';
            const legal = this.canAct() && this.pending.length && !evaluate(view.board, view.rack, this.draftTiles()).error;
            const swapLabel = this.swap ? (this.swap.size ? `${this.swap.size}枚交換` : 'やめる') : '交換';
            const hinted = (type) => (this.hint?.command.type === type ? ' recommended' : '');
            actions = `<button type="button" class="btn primary ${this.hint && legal ? 'recommended' : ''}" data-tap="place" ${legal ? '' : 'disabled'}>決定</button>`
                + `<button type="button" class="btn secondary" data-tap="back" ${off}>戻す</button>`
                + `<button type="button" class="btn secondary${hinted('exchange')}" data-tap="swap" ${off}>${swapLabel}</button>`
                + `<button type="button" class="btn secondary${hinted('pass')}" data-tap="pass" ${off}>パス</button>`;
        }
        $('#actions').innerHTML = actions;
        $('#hint').hidden = Boolean(this.controller.isOnline);
        $('#hint').disabled = !this.canAct();
    }

    outcome(view) {
        if (!view.winners.includes(view.you)) return 'loss';
        return view.winners.length > 1 ? 'draw' : 'win';
    }

    resultText(view) {
        const names = view.winners.map((seat) => this.nameOf(seat)).join('・');
        return {
            title: view.winners.includes(view.you) && view.winners.length === 1 ? 'あなたの勝ち！' : `${names}の勝ち`,
            note: view.players.map((p) => `${this.nameOf(p.id)} ${view.scores[p.id]}点`).join(' / ')
        };
    }
}
