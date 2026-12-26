/**
 * ぐるり陣地の画面：指をすべらせた向きへ曲がる。盤は自分を中心に追いかけて描く
 */

import * as rules from './game.js';
import Shell, { $, artContext } from './shell.js';
import { drawBoard, drawMini, headX, headY, alphaOf, PLAYER_COLORS, EFFECT_SECONDS } from './render.js';
import { load } from './storage.js';
import { recordGame, bestText } from './stats.js';
import { music } from './music.js';
import { titleState } from './scene.js';

const SWIPE = 16;               // これだけ指が動いたら向きとみなす（画素）
const SEEN = 19;                // 画面の短い辺に見えるマスの数
const RANK_ROWS = 4;
const KEYS = { ArrowUp: 1, ArrowRight: 2, ArrowDown: 3, ArrowLeft: 4 };

const clock = (frames) => {
    const seconds = Math.ceil(frames / rules.FPS);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};
const pct = (area) => `${rules.percent(area).toFixed(1)}%`;

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.mode = rules.normalizeMode(load('settings')?.mode);
        this.counts = true;
        this.canvas = $('board');
        this.mini = $('mini');
        this.miniContext = this.mini.getContext('2d');
        this.miniImage = this.miniContext?.createImageData(rules.SIZE, rules.SIZE);
        this.miniAt = -1;
        this.view = { width: 1, height: 1, cell: 16, x: rules.SIZE / 2, y: rules.SIZE / 2 };
        this.ratio = 1;
        this.effects = [];
        this.swipe = null;
        this.bind();
        this.bindControls();
    }

    // ---------- 設定 ----------

    applyOptions() {
        document.querySelectorAll('.mode-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === this.mode)));
    }

    setMode(mode) {
        this.mode = rules.normalizeMode(mode);
        this.saveSettings({ mode: this.mode });
        this.applySettings();
    }

    newOptions() { return { mode: this.state ? this.state.mode : this.mode }; }

    modeLabel(state) { return `${rules.LEVEL_LABELS[state.level]}・${rules.MODE_LABELS[state.mode]}`; }

    recordResult(state) { return recordGame(this.stats, state.level, rules.outcomeOf(state)); }

    recordText() { return bestText(this.stats, this.state?.level ?? this.level, this.state?.mode ?? this.mode); }

    // ---------- 操作 ----------

    bindControls() {
        document.querySelectorAll('.mode-btn').forEach(b => b.addEventListener('click', () => this.setMode(b.dataset.mode)));

        const screen = $('screen-game');
        screen.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || this.swipe || e.target.closest('button, a')) return;
            e.preventDefault();
            try { screen.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
            this.swipe = { id: e.pointerId, x: e.clientX, y: e.clientY };
        });
        // 指を離さずに続けて曲がれるよう、向きを出すたびに起点を今の指の位置へ移す
        screen.addEventListener('pointermove', (e) => {
            const s = this.swipe;
            if (!s || e.pointerId !== s.id) return;
            const dx = e.clientX - s.x;
            const dy = e.clientY - s.y;
            if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
            this.turn(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 2 : 4) : (dy > 0 ? 3 : 1));
            s.x = e.clientX;
            s.y = e.clientY;
        });
        const lift = (e) => { if (e.pointerId === this.swipe?.id) this.swipe = null; };
        screen.addEventListener('pointerup', lift);
        screen.addEventListener('pointercancel', lift);

        window.addEventListener('keydown', (e) => {
            const dir = KEYS[e.key];
            if (!dir || $('screen-game').hidden || document.querySelector('dialog[open]')) return;
            e.preventDefault();
            this.turn(dir);
        });
    }

    // 数えている間の向きも受ける（始まってすぐ効く）
    turn(dir) {
        if (!this.state || this.paused || $('screen-game').hidden || document.querySelector('dialog[open]')) return;
        rules.applyCommand(this.state, { type: 'turn', seat: 0, dir });
    }

    release() { this.swipe = null; }

    // ---------- 試合 ----------

    startGame() {
        super.startGame();
        this.startCount();
    }

    entered() {
        this.effects = [];
        this.miniAt = -1;
        const me = this.state.players[0];
        this.view.x = me.x;
        this.view.y = me.y;
    }

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
        if (this.state.frame % (rules.FPS * 2) === 0) this.persist();
    }

    onEvent(event) {
        const state = this.state;
        switch (event.type) {
            case 'capture': {
                const p = state.players[event.seat];
                const you = event.seat === 0;
                if (event.cells.length) {
                    this.effects.push({
                        cells: event.cells, x: p.x, y: p.y, start: performance.now(),
                        text: you ? `+${rules.percent(event.gain).toFixed(1)}%` : ''
                    });
                }
                if (you) music.play('capture');
                break;
            }
            case 'death': {
                if (event.seat === 0) {
                    const reason = rules.reasonText(event);
                    music.play('error');
                    this.addLog(reason);
                    this.toast(state.mode === 'timed' ? `${reason}（2秒で出直し）` : reason);
                } else if (event.by === 0 && state.players[0].alive) {
                    music.play('select');
                    this.addLog(`${rules.nameOf(event.seat)}を倒した`);
                    this.toast(`${rules.nameOf(event.seat)}を倒した！`);
                } else {
                    this.addLog(`${rules.nameOf(event.seat)}がやられた`);
                }
                break;
            }
            case 'spawn':
                if (event.seat === 0) this.toast('出直し');
                break;
            default:
        }
    }

    // 1歩の途中もなめらかに描くため、刻みが進まなかった画面でも描き直す
    frame(now) {
        const state = this.state;
        const before = state?.frame;
        const more = super.frame(now);
        if (this.state === state && state && !this.paused && this.countLeft === 0 && state.frame === before && more) this.render();
        return more;
    }

    // ---------- 表示 ----------

    resize() {
        if ($('screen-game').hidden) return;
        const rect = $('field').getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const width = Math.floor(rect.width);
        const height = Math.floor(rect.height);
        this.ratio = Math.min(window.devicePixelRatio || 1, 2);
        this.canvas.width = Math.floor(width * this.ratio);
        this.canvas.height = Math.floor(height * this.ratio);
        this.view.width = width;
        this.view.height = height;
        this.view.cell = Math.round(Math.max(14, Math.min(32, Math.min(width, height) / SEEN)));
        this.render();
    }

    render() {
        const state = this.state;
        const ctx = state && this.canvas.getContext('2d');
        if (!ctx) return;
        const alpha = alphaOf(state, this.countLeft > 0 ? 0 : (this.acc ?? 0) * rules.FPS);
        const me = state.players[0];
        if (me.alive) {
            this.view.x = headX(me, alpha);
            this.view.y = headY(me, alpha);
        }
        const now = performance.now();
        if (this.effects.length) this.effects = this.effects.filter(e => now - e.start < EFFECT_SECONDS * 1000);
        ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
        drawBoard(ctx, state, this.view, { alpha, effects: this.effects, now, motion: !this.reduceMotion.matches });
    }

    updateHud() {
        const state = this.state;
        const me = state?.players[0];
        if (!me) return;
        this.setText('score', me.alive ? `自分 ${pct(me.area)}` : 'やられた！');
        this.setText('status', state.mode === 'timed'
            ? `残り ${clock(rules.TIME_LIMIT - state.frame)}・倒した ${me.kills}`
            : `倒した ${me.kills}・最大 ${pct(me.best)}`);
        const at = Math.floor(state.frame / rules.MOVE_TICKS);
        if (at === this.miniAt) return;
        this.miniAt = at;
        this.showRanks();
        if (this.miniImage) drawMini(this.miniContext, this.miniImage, state);
    }

    // 上位3人と自分（上位にいれば4番目の人）
    showRanks() {
        const { players } = this.state;
        const order = [...players].sort((a, b) => b.area - a.area || a.seat - b.seat);
        const shown = order.slice(0, RANK_ROWS);
        if (!shown.includes(players[0])) shown[RANK_ROWS - 1] = players[0];
        shown.forEach((p, i) => {
            const row = $(`rank${i}`);
            this.setText(`rank${i}`, `${order.indexOf(p) + 1}位 ${rules.nameOf(p.seat)} ${pct(p.area)}`);
            row.parentElement.style.setProperty('--mark', PLAYER_COLORS[p.seat]);
            row.parentElement.classList.toggle('you', p.seat === 0);
        });
    }

    result(state) {
        const me = state.players[0];
        const rank = rules.rankOf(state, 0);
        const full = state.players.find(p => p.area === rules.CELLS);
        const rows = [['最大の広さ', pct(me.best)], ['倒した数', `${me.kills}`], ['時間', clock(state.frame)]];
        if (state.mode === 'timed') rows.unshift(['順位', `${rank}位`]);
        if (me.death) rows.push(['やられた理由', rules.reasonText(me.death)]);
        let title;
        if (full) title = full.seat === 0 ? '盤をすべて取った！' : `${rules.nameOf(full.seat)}が盤をすべて取った`;
        else if (state.mode === 'survive') title = 'やられました';
        else title = state.winner === 0 ? 'あなたの勝ち！' : state.winner === -1 && rank === 1 ? '引き分け' : `${rank}位`;
        return { title, main: state.mode === 'timed' ? pct(me.area) : pct(me.best), rows };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), 320, 180);
        if (!ctx) return;
        drawBoard(ctx, titleState(), { width: 320, height: 180, cell: 20, x: 31.5, y: 31 }, { labels: false, motion: false });
    }
}
