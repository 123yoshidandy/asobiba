/**
 * カロムの画面
 * - 盤は Canvas。自分の打つ側が下（オンラインの席1は盤を回す）
 * - 盤を引っ張って離すと、引いた向きと反対へ打つ。打ち駒の位置は、下のつまみで選ぶ
 * - どの1打も、ビューの出来事（打つ前の盤・打ち方）から同じ物理でなぞって見せる
 */
import BaseUI, { $, escapeHtml } from './base-ui.js';
import { shotText, eventText, COLOR_NAMES } from './game.js';
import { normalizeLevel } from './cpu-player.js';
import { local } from './game-controller.js';
import { createSim, stepSim, isMoving, strikerAt, freePos, direction, aimAt, STEP, MAX_STEPS, AIM_SPAN } from './physics.js';
import { makeLayout, drawScene } from './render.js';
import { titleArt, helpPicture } from './art.js';
import { music } from './music.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const PULL_FULL = 700;
const MIN_PULL = 0.07;
const MAX_STEPS_PER_FRAME = 24;
const PAUSE_MS = 450;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round4 = (v) => Math.round(v * 10000) / 10000 || 0;

export default class UI extends BaseUI {
    constructor() {
        super({
            title: 'カロム',
            local,
            keys: [['mode', 'mode'], ['level', 'level']],
            normalize: (s) => ({ mode: s?.mode === 'two' ? 'two' : 'cpu', level: normalizeLevel(s?.level) }),
            players: (s, me) => s.mode === 'two' ? [{ name: 'プレイヤー1' }, { name: 'プレイヤー2' }] : [{ name: me }, { name: 'CPU', isCPU: true }],
            options: () => ({}),
            eventText,
            lobby: {
                cpuStepDelayMs: 800, minPlayers: 2, maxPlayers: 2,
                settings: [{ key: 'level', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] }]
            }
        });
        this.canvas = $('sheet');
        this.ctx = this.canvas.getContext('2d');
        $('title-art').innerHTML = titleArt();
        $('help-pic').innerHTML = helpPicture();
        new ResizeObserver(() => this.resize()).observe($('stage'));
        const sheet = this.canvas;
        sheet.addEventListener('pointerdown', e => this.onPointerDown(e));
        sheet.addEventListener('pointermove', e => this.onPointerMove(e));
        sheet.addEventListener('pointerup', e => this.onPointerUp(e));
        for (const type of ['pointercancel', 'lostpointercapture']) {
            sheet.addEventListener(type, e => {
                if (!this.drag || e.pointerId !== this.dragId) return;
                this.drag = null;
                this.pull = null;
                this.draw();
            });
        }
        $('position').addEventListener('input', e => {
            this.pos = round4(this.sliderSign * Number(e.target.value) / 100);
            this.hint = null;
            this.draw();
        });
        $('skip').addEventListener('click', () => this.skip());
    }

    resetBoard() {
        this.queue = [];
        this.sim = null;
        this.event = null;
        this.pos = 0;
        $('position').value = '0';
        this.drag = null;
        this.pull = null;
        this.hint = null;
        this.sent = false;
        cancelAnimationFrame(this.frame);
    }

    // タイトルへ戻ったら、動いている途中の駒も止める
    showTitle() {
        this.resetBoard();
        super.showTitle();
    }

    // 2人で1台の上側の人は、盤を回さないので、つまみの左右を画面の向きに合わせて逆にする
    get sliderSign() {
        return this.view?.seat === 1 && !this.controller?.isOnline ? -1 : 1;
    }

    syncSlider() {
        $('position').value = String(Math.round(this.pos * this.sliderSign * 100) || 0);
    }

    // 最後の1打をなぞり終わるまで、結果の窓は開かない
    showResult() {
        if (!this.busy) super.showResult();
    }

    get busy() {
        return !!this.event;
    }

    get myTurn() {
        return super.myTurn && !this.busy && !this.sent;
    }

    render(fresh) {
        this.queue.push(...fresh.filter(e => e.type === 'flick'));
        // 返事を待っていなければ、出来事のない更新（つなぎ直しで送った操作が失われたときなど）でも押せるように戻す
        if (fresh.length || !this.controller?.awaitingResponse) this.sent = false;
        // たまりすぎたら、今の盤まで飛ばす
        if (this.queue.length > 3) this.queue = this.queue.slice(-1);
        this.next();
        this.renderStatus();
        this.resize();
    }

    finishGame() {
        if (!this.busy) super.finishGame();
    }

    next() {
        if (this.event || !this.queue.length) return;
        const e = this.queue.shift();
        this.event = e;
        this.hint = null;
        this.sim = createSim(e.before, e.shot, e.seat);
        this.acc = 0;
        this.last = performance.now();
        music.play('place');
        this.frame = requestAnimationFrame(t => this.loop(t));
    }

    loop(now) {
        const dt = Math.min(100, Math.max(0, now - this.last));
        this.last = now;
        this.acc += dt / 1000;
        for (let n = 0; this.sim && this.acc >= STEP && n < MAX_STEPS_PER_FRAME; n++) {
            this.advance();
            this.acc -= STEP;
        }
        if (this.acc > STEP * MAX_STEPS_PER_FRAME) this.acc = 0;
        this.draw();
        if (this.sim) this.frame = requestAnimationFrame(t => this.loop(t));
    }

    advance() {
        const sim = this.sim;
        const sunk = sim.sunk.length;
        stepSim(sim);
        if (sim.sunk.length > sunk) music.play('gain');
        else if (sim.impact > 250 && sim.step % 6 === 0) music.play('select');
        if (!isMoving(sim) || sim.step >= MAX_STEPS) this.endShot();
    }

    skip() {
        cancelAnimationFrame(this.frame);
        while (this.sim) this.advance();
        this.draw();
    }

    endShot() {
        const e = this.event;
        this.sim = null;
        const text = shotText(e);
        if (text) this.toast(text);
        if (e.foul) music.play('error');
        this.draw();
        this.after(PAUSE_MS, () => {
            this.event = null;
            this.next();
            if (!this.busy) this.refresh([]);
        });
    }

    renderStatus() {
        const v = this.view;
        const rows = v.players.map(p => `<tr class="team${!v.over && v.current === p.id ? ' active' : ''}"><th scope="row"><span class="chip ${p.color}"></span><span class="nm">${escapeHtml(this.nameOf(p.id))}</span></th><td>${COLOR_NAMES[p.color]} ${p.left}</td><td>${v.queenBy === p.id ? '赤' : v.pending === p.id ? '赤？' : ''}${p.due ? ` 貸し${p.due}` : ''}</td></tr>`).join('');
        $('scoreboard').innerHTML = `<table class="board"><tbody>${rows}</tbody></table>`;
        let text = `${this.nameOf(v.current ?? 0)}の番です`;
        if (this.busy) text = `${this.nameOf(this.event.seat)}の1打`;
        else if (v.over) text = this.resultTitle();
        else if (v.current === v.seat) text = `${this.nameOf(v.seat)}（${COLOR_NAMES[v.players[v.seat].color]}）の番：盤を引っ張って離す`;
        $('status').textContent = text;
        this.syncSlider();
        $('position').disabled = !this.myTurn;
        $('skip').style.visibility = this.busy ? 'visible' : 'hidden';
        $('hint').disabled = !this.myTurn;
    }

    showHint(command) {
        this.pos = command.pos;
        this.hint = command;
        this.syncSlider();
        this.toast(`ヒント：点線の向きへ、強さ ${Math.round(command.power * 100)}`);
        this.draw();
    }

    resize() {
        if (!this.view || $('screen-game').hidden) return;
        const r = $('stage').getBoundingClientRect();
        const w = Math.max(50, Math.floor(r.width));
        const h = Math.max(50, Math.floor(r.height));
        const dpr = window.devicePixelRatio || 1;
        if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
            this.canvas.width = Math.round(w * dpr);
            this.canvas.height = Math.round(h * dpr);
        }
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.layout = makeLayout(w, h, Boolean(this.controller?.isOnline) && this.view.seat === 1);
        this.draw();
    }

    // 打つ位置（駒と重なる所はずらす）
    get placed() {
        return freePos(this.view.coins, this.view.seat, this.pos);
    }

    draw() {
        const v = this.view;
        if (!this.layout || !v) return;
        let scene;
        if (this.sim) scene = { coins: this.sim.coins.filter(c => c.id && !c.gone), striker: this.sim.striker.gone ? null : this.sim.striker };
        else if (this.event) scene = { coins: this.event.after ?? v.coins, striker: null };
        else {
            scene = { coins: v.coins, striker: null };
            if (this.myTurn) {
                const pos = this.placed;
                scene.striker = strikerAt(v.seat, pos);
                const shot = this.pull ?? this.hint;
                if (shot) scene.aim = { ...direction(v.seat, shot.aim), power: shot.power };
                if (this.pull) scene.pull = this.pull;
            }
        }
        drawScene(this.ctx, this.layout, scene);
        const power = this.pull?.power ?? this.hint?.power ?? 0;
        $('power-fill').style.width = `${Math.round(power * 100)}%`;
        $('power-text').textContent = String(Math.round(power * 100));
    }

    pointOf(e) {
        const r = this.canvas.getBoundingClientRect();
        return this.layout.world(e.clientX - r.left, e.clientY - r.top);
    }

    onPointerDown(e) {
        // 引いている間の2本目の指は数えない
        if (!this.myTurn || !this.layout || this.drag) return;
        e.preventDefault?.();
        this.canvas.setPointerCapture?.(e.pointerId);
        this.drag = this.pointOf(e);
        this.dragId = e.pointerId;
    }

    // 引いた分の反対向き。後ろへは打てない
    pullOf(now) {
        const dx = this.drag.x - now.x;
        const dy = this.drag.y - now.y;
        const len = Math.sqrt(dx * dx + dy * dy);
        const power = clamp(len / PULL_FULL, 0, 1);
        if (power < MIN_PULL) return null;
        const seat = this.view.seat;
        const pos = this.placed;
        const from = strikerAt(seat, pos);
        let aim = aimAt(seat, pos, from.x + dx, from.y + dy);
        if (aim === null) {
            const forward = seat === 0 ? -dy : dy;
            if (forward <= -len * 0.3) return null;
            const side = seat === 0 ? dx : -dx;
            aim = side > 0 ? 1 : -1;
        }
        return { aim: clamp(aim, -1, 1), power: round4(power), from, to: { x: from.x - dx, y: from.y - dy } };
    }

    onPointerMove(e) {
        if (!this.drag || e.pointerId !== this.dragId || !this.myTurn) return;
        this.pull = this.pullOf(this.pointOf(e));
        this.draw();
    }

    onPointerUp(e) {
        if (!this.drag || e.pointerId !== this.dragId) return;
        const pull = this.myTurn ? this.pullOf(this.pointOf(e)) : null;
        this.drag = null;
        this.pull = null;
        if (!pull) return this.draw();
        const command = { type: 'flick', pos: this.placed, aim: pull.aim, power: pull.power };
        this.sent = true;
        this.hint = null;
        this.controller.send(command);
    }

    resultBoard() {
        return `<table class="board"><tbody>${this.view.players.map(p => `<tr><th scope="row"><span class="chip ${p.color}"></span><span class="nm">${escapeHtml(this.nameOf(p.id))}</span></th><td>残り ${p.left}</td></tr>`).join('')}</tbody></table>`;
    }

    resultDetail() {
        return this.view.queenBy === null ? '' : `赤は${this.nameOf(this.view.queenBy)}が取りました`;
    }
}
