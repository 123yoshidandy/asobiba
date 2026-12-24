/**
 * オンライン対戦の画面（ロビーは netplay-lobby.js。1人で遊ぶ画面とは別の #screen-online を使う）
 */

import * as rules from './game.js';
import { $, fitCanvas, boardContext } from './shell.js';
import { drawRange, SEAT_MARKS } from './render.js';
import { fieldOf } from './versus.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { cpuLevelSetting } from './cpu-levels.js';
import { getServerUrl } from './online-config.js';
import { music } from './music.js';

const { W, H, CENTER, TOTAL, ARROWS } = rules;
const FLY_MS = 400;         // 矢が飛ぶ長さ
const HOLD_MS = 1300;       // 当たった所を見せ終わるまで

// 同じ的に残して見せる回のまとまり（3本ずつ。勝ちの1本は回ごと）
const groupOf = (round) => (round < TOTAL ? Math.floor(round / ARROWS) : round);

export default class Online {
    constructor(ui) {
        this.ui = ui;
        this.controller = null;
        this.view = null;
        this.anim = null;
        this.drag = null;
        this.seen = 0;
        this.raf = 0;
        this.scale = 1;
        this.note = '';
        this.lobby = new NetplayLobby({
            title: 'アーチェリー',
            game: 'archery',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1500,
            minPlayers: 2,
            maxPlayers: 4,
            settings: [cpuLevelSetting({ label: '難しさ・CPU' })],
            onStart: (controller) => this.begin(controller),
            onUpdate: () => this.update(),
            onPending: () => this.render(),
            onError: (message) => this.error(message),
            onLobby: (lobby) => { if (lobby.status === 'lobby') $('online-result').close(); },
            onExit: () => ui.showTitle()
        });
        $('online-button').addEventListener('click', () => this.lobby.open());
        $('online-home').addEventListener('click', () => this.lobby.confirmLeave());
        $('open-help-online').addEventListener('click', () => { this.cancel(); ui.openDialog($('help')); });
        $('online-again').addEventListener('click', () => { $('online-result').close(); this.lobby.rematch(); });
        $('online-leave').addEventListener('click', () => { $('online-result').close(); this.lobby.leave(); });
        $('online-result').addEventListener('cancel', (e) => e.preventDefault());
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.cancel(); });
        this.bindField();
    }

    bindField() {
        const field = $('online-field');
        $('screen-online').addEventListener('contextmenu', (e) => e.preventDefault());
        field.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || this.drag || !this.canShoot()) return;
            e.preventDefault();
            try { field.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
            this.drag = { id: e.pointerId, px: e.clientX, py: e.clientY, x: CENTER.x, y: CENTER.y, start: performance.now() };
            this.note = '';
            this.startLoop();
        });
        field.addEventListener('pointermove', (e) => {
            const d = this.drag;
            if (d?.id !== e.pointerId) return;
            d.x = Math.max(0, Math.min(W, d.x + (e.clientX - d.px) / this.scale));
            d.y = Math.max(0, Math.min(H, d.y + (e.clientY - d.py) / this.scale));
            d.px = e.clientX;
            d.py = e.clientY;
        });
        field.addEventListener('pointerup', (e) => { if (this.drag?.id === e.pointerId) this.release(); });
        field.addEventListener('pointercancel', (e) => { if (this.drag?.id === e.pointerId) this.cancel(); });
    }

    canShoot() {
        const view = this.view;
        return Boolean(view) && !view.over && view.you !== null && view.turn === view.you
            && !this.anim && !this.controller.awaitingResponse;
    }

    ticks() {
        return Math.floor((performance.now() - this.drag.start) * rules.FPS / 1000);
    }

    cancel() {
        if (!this.drag) return;
        this.drag = null;
        this.render();
    }

    release() {
        const { x, y } = this.drag;
        const t = this.ticks();
        this.drag = null;
        if (y <= H - 40 && this.canShoot()) {
            if (t < rules.MIN_DRAW) this.ui.toast('少し引いてから放します');
            else if (this.controller.send({ type: 'shoot', x: Math.round(x), y: Math.round(y), t, n: this.view.arrows.length })) music.play('draw');
        }
        this.render();
    }

    // タイトルに戻るときの片づけ
    stop() {
        if (this.raf) cancelAnimationFrame(this.raf);
        this.raf = 0;
        this.anim = null;
        this.drag = null;
        this.controller = null;
        this.view = null;
    }

    begin(controller) {
        const ui = this.ui;
        ui.stopLoop();
        ui.state = null;        // 1人で遊ぶ側の一時停止・保存は、動かさない
        ui.closeDialogs();
        this.stop();
        this.controller = controller;
        this.view = controller.getView();
        this.seen = this.view.arrows.length;
        this.note = '';
        ui.showScreen('online');
        this.resize();
        if (this.view.over) this.showResult();
    }

    update() {
        if (!this.controller) return;
        const view = this.controller.getView();
        this.view = view;
        this.note = '';
        if (view.turn !== view.you) this.drag = null;
        if (view.arrows.length > this.seen) {
            const reduce = this.ui.reduceMotion.matches;
            this.anim = { arrow: view.arrows.at(-1), start: performance.now() - (reduce ? FLY_MS : 0), told: false };
            this.startLoop();
        }
        this.seen = view.arrows.length;
        this.render();
        if (view.over && !this.anim) this.showResult();
    }

    error(message) {
        this.note = message;
        this.render();
    }

    startLoop() {
        if (this.raf) return;
        const frame = () => {
            this.raf = 0;
            const a = this.anim;
            if (a) {
                const passed = performance.now() - a.start;
                if (passed >= FLY_MS && !a.told) {
                    a.told = true;
                    music.play(a.arrow.score >= 9 ? 'gain' : 'place');
                    this.ui.toast(`${this.nameOf(a.arrow.seat)}：${a.arrow.score}点`);
                }
                if (passed >= HOLD_MS) this.anim = null;
            }
            this.render();
            if (this.anim || this.drag) this.raf = requestAnimationFrame(frame);
            else if (this.view?.over) this.showResult();
        };
        this.raf = requestAnimationFrame(frame);
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    resize() {
        if ($('screen-online').hidden) return;
        this.scale = fitCanvas($('online-board'), $('online-field'), W, H);
        this.render();
    }

    render() {
        const view = this.view;
        if (!view) return;
        this.renderHud();
        const ctx = boardContext($('online-board'), W);
        if (!ctx) return;
        const a = this.anim;
        const round = a ? a.arrow.round : view.round;
        const flying = a && performance.now() - a.start < FLY_MS;
        const arrows = view.arrows
            .filter(s => groupOf(s.round) === groupOf(round) && !(a && (s.round > round || (flying && s === a.arrow))))
            .map(s => ({ x: s.x, y: s.y, who: s.seat }));
        const distance = rules.distanceOf(round);
        const picture = { distance, wind: a ? a.arrow.wind : view.wind, arrows };
        if (this.drag) {
            const field = fieldOf(view.level, view.round, view.wind, view.phases);
            const { x, y } = this.drag;
            const sway = rules.swayAt(field, this.ticks());
            picture.sight = { x: x + sway.x, y: y + sway.y };
            picture.cancel = true;
            const guide = rules.RULES[view.level].guide;
            if (guide) {
                const drift = guide === 'all' ? rules.driftOf(field) : { x: 0, y: 0 };
                picture.guide = { x: x + drift.x, y: y + drift.y + distance.drop };
            }
        } else if (this.canShoot()) picture.note = '指を置いてずらし、放して射る';
        drawRange(ctx, picture);
    }

    renderHud() {
        const view = this.view;
        const round = view.round;
        $('online-round').textContent = view.over ? '試合終了'
            : round >= TOTAL ? '勝ちの1本' : `${rules.distanceOf(round).meters}m・${round % ARROWS + 1}本目`;
        $('online-status').textContent = this.note || (view.over ? '' : view.you === null ? `観戦中・${this.nameOf(view.turn)}の番`
            : view.turn === view.you ? 'あなたの番' : `${this.nameOf(view.turn)}の番`);
        // 矢が当たるまで、その矢の点は足さない
        const a = this.anim;
        const pending = a && performance.now() - a.start < FLY_MS && a.arrow.round < TOTAL ? a.arrow : null;
        $('online-players').replaceChildren(...view.players.map((p, seat) => {
            const li = document.createElement('li');
            li.className = seat === view.turn ? 'turn' : '';
            const name = document.createElement('span');
            name.textContent = `${SEAT_MARKS[seat]} ${this.nameOf(seat)}`;
            const total = document.createElement('b');
            total.textContent = String(p.total - (pending?.seat === seat ? pending.score : 0));
            li.append(name, total);
            return li;
        }));
    }

    showResult() {
        const view = this.view;
        const dialog = $('online-result');
        if (dialog.open) return;
        const won = view.winners.includes(view.you);
        const draw = view.winners.length > 1;
        $('online-result-title').textContent = draw ? (won ? '引き分け（あなたも1位）' : '引き分け')
            : won ? 'あなたの勝ち！' : `${this.nameOf(view.winners[0])}の勝ち`;
        const order = view.players.map((p, seat) => seat)
            .sort((a, b) => view.winners.includes(b) - view.winners.includes(a) || view.players[b].total - view.players[a].total);
        $('online-result-list').replaceChildren(...order.flatMap((seat) => {
            const dt = document.createElement('dt');
            const dd = document.createElement('dd');
            dt.textContent = `${SEAT_MARKS[seat]} ${this.nameOf(seat)}`;
            dd.textContent = `${view.players[seat].total}点`;
            return [dt, dd];
        }));
        if (view.you !== null) music.play(won ? 'win' : 'lose');
        this.ui.openDialog(dialog);
    }
}
