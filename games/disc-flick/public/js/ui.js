/**
 * クロキノールの画面
 * - 盤（#sheet の Canvas。render.js）。自分の打つ側が下（オンラインの席1は盤を回す。2人で1台のときは回さない）
 * - 自分の番：盤を指で引っ張って離すと、引いた向きと反対へ弾く。長く引くほど強い。引き始めに戻して離すとやめる
 *   打つ位置は、外の線の上の円盤をそのまま横へ動かすか、下のつまみで選ぶ
 * - どの1打も（自分の打ちも）、ビューの出来事（打つ前の盤・打ち方）から同じ物理でなぞって見せ、最後はサーバーの結果に合わせる。「早送り」で飛ばせる
 * - 出来事は順番に見せる（1打 → 回の得点 → …）。点の表は、見せ終わってから更新する
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import * as Motion from './motion/motion.js';
import { createSim, stepSim, isMoving, judge, startPoint, direction, aimAt, BOARD_R, DISC_R, POS_SPAN, STEP, MAX_STEPS } from './physics.js';
import { eventText, shotText, normalizeTarget, DEFAULT_TARGET } from './game.js';
import { normalizeLevel } from './cpu-player.js';
import { makeLayout, drawScene, TEAM_NAMES } from './render.js';
import { discIcon, titleArt } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'disc-flick.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const $ = (id) => document.getElementById(id);
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const MAX_STEPS_PER_FRAME = 24;
const PAUSE_AFTER_MS = 500;       // 円盤が止まってから、次へ進むまでの間
const BANNER_MS = 2600;           // 回の得点を出している時間
const RESULT_DELAY_MS = 900;
const SPECTATE_LAG = 2;           // 観戦で、見せていない打ちがこれだけたまったら、今の盤まで飛ばす
const PULL_FULL = 650;            // 引く長さ（盤の単位）が、これで強さ最大
const MIN_PULL = 0.08;            // これより弱い引きは、打たない
const PLACE_REACH = 220;          // 円盤からこの距離より外で、外の線の近くを押すと、位置を動かす

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round4 = (v) => Math.round(v * 10000) / 10000 || 0;

function loadSettings(key = SETTINGS_KEY) {
    const s = loadJson(key, null);
    return { mode: s?.mode === 'two' ? 'two' : 'cpu', level: normalizeLevel(s?.level), target: normalizeTarget(s?.target ?? DEFAULT_TARGET) };
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.pos = 0;                 // 打つ位置（−1〜1。弾く人から見て右が +）
        this.pull = null;             // 引っ張っている最中の { aim, power, from, to }
        this.hintShot = null;
        this.drag = null;             // { id, mode: 'pull'|'place', start }
        // 進行：idle・aim・hold（返事待ち）・replay・pause・banner
        this.phase = 'idle';
        this.sim = null;
        this.simEvent = null;
        this.display = null;          // 止まっているときに描く円盤（null ならビュー）
        this.marks = [];
        this.queue = [];
        this.lastSeq = 0;
        this.log = [];
        this.sawOther = false;
        this.resultShown = false;
        this.timers = new Set();
        this.acc = 0;
        this.running = false;
        this.layout = null;
        this.lastHitSound = 0;
        this.canvas = $('sheet');
        this.ctx = this.canvas.getContext('2d');
        this.online = new NetplayLobby({
            title: 'クロキノール',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [
                { key: 'target', label: '目標の点', options: [{ value: 50, label: '50点' }, { value: 100, label: '100点' }] },
                { key: 'level', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] }
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => this.showTitle()
        });
        this.bind();
        $('title-art').innerHTML = titleArt();
        renderHelpPictures($('help'));
        new ResizeObserver(() => this.resize()).observe($('stage'));
    }

    bind() {
        const pick = (id, key, parse = (v) => v) => $(id).addEventListener('click', e => {
            const b = e.target.closest('button[data-value]');
            if (!b) return;
            this.settings[key] = parse(b.dataset.value);
            saveJson(SETTINGS_KEY, this.settings);
            this.renderSettings();
        });
        pick('mode', 'mode');
        pick('level', 'level');
        pick('target', 'target', Number);
        guardStart($('start'), peekSavedGame, () => this.startNew());
        $('resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (!saved) {
                notifyBrokenSave();
                this.showTitle();
                return;
            }
            try {
                this.start(saved);
            } catch (error) {
                console.error(error);
                clearSavedGame();
                this.showTitle();
            }
        });
        $('home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('online-button').addEventListener('click', () => this.online.open());
        $('hint').addEventListener('click', () => this.showHint());
        $('open-log').addEventListener('click', () => {
            this.renderLog();
            $('log-dialog').showModal();
        });
        const help = $('help');
        $('open-help-title').addEventListener('click', () => help.showModal());
        $('open-help-game').addEventListener('click', () => {
            this.controller?.pause?.();
            help.showModal();
        });
        help.addEventListener('close', () => this.controller?.resume?.());
        document.querySelectorAll('dialog').forEach(d => {
            d.querySelector('.close')?.addEventListener('click', () => d.close());
            if (d.id !== 'result') d.addEventListener('click', e => { if (e.target === d) d.close(); });
        });
        $('look').addEventListener('click', () => $('result').close());
        $('result-open').addEventListener('click', () => this.showResult());
        $('again').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) this.online.rematch();
            else this.playAgain();
        });
        $('result-home').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) this.online.leave();
            else this.showTitle();
        });
        $('skip').addEventListener('click', () => this.skip());
        $('position').addEventListener('input', e => {
            if (this.phase !== 'aim') return;
            this.pos = round4(clamp(Number(e.target.value) / 100 * this.sideSign(), -1, 1));
            this.hintShot = null;
        });
        const sheet = this.canvas;
        sheet.addEventListener('pointerdown', e => this.onPointerDown(e));
        sheet.addEventListener('pointermove', e => this.onPointerMove(e));
        sheet.addEventListener('pointerup', e => this.onPointerUp(e));
        for (const type of ['pointercancel', 'lostpointercapture']) {
            sheet.addEventListener(type, e => { if (this.drag?.id === e.pointerId) this.cancelDrag(); });
        }
        document.addEventListener('contextmenu', e => e.preventDefault());
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.controller?.stop();
        this.controller = null;
        this.running = false;
        this.clearTimers();
        this.sim = null;
        this.queue = [];
        this.phase = 'idle';
        this.renderSettings();
        $('resume').hidden = !peekSavedGame();
        $('start').className = $('resume').hidden ? 'btn primary' : 'btn secondary';
        $('online-button').hidden = !this.online.available;
        $('screen-game').hidden = true;
        $('screen-title').hidden = false;
    }

    renderSettings() {
        for (const key of ['mode', 'level', 'target']) {
            document.querySelectorAll(`#${key} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(this.settings[key]))));
        }
        $('level').classList.toggle('off', this.settings.mode !== 'cpu');
    }

    startNew() {
        saveStartSettings(START_KEY, this.settings);
        clearSavedGame();
        const { mode, level, target } = this.settings;
        const players = mode === 'two'
            ? [{ name: 'プレイヤー1' }, { name: 'プレイヤー2' }]
            : [{ name: currentUser() || 'あなた' }, { name: 'CPU', isCPU: true }];
        this.start({ players, options: { target }, level });
    }

    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.startNew();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY) };
        try {
            this.startNew();
        } finally {
            this.settings = chosen;
        }
    }

    start(setup) {
        const controller = new LocalGameController(setup, {
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message)
        });
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.clearTimers();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        const view = controller.getView();
        this.view = view;
        this.resultShown = view.over;
        this.lastSeq = view.eventSeq;
        this.queue = [];
        this.log = [];
        this.sim = null;
        this.display = null;
        this.marks = [];
        this.pull = null;
        this.drag = null;
        this.hintShot = null;
        this.pos = 0;
        this.sawOther = false;
        this.phase = 'idle';
        $('callout').classList.remove('show');
        $('screen-title').hidden = true;
        $('screen-game').hidden = false;
        this.resize();
        this.startLoop();
        this.renderBoard();
        this.settled();
    }

    onControllerUpdate() {
        const view = this.controller?.getView();
        if (!view) return;
        this.view = view;
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = Math.max(this.lastSeq, view.eventSeq);
        this.collectLog(fresh);
        if (view.over && !this.resultShown) this.recordLocalResult(view);
        this.queue.push(...fresh);
        // つなぎ直しで打った操作が失われると、出来事が来ないまま待ち続けるので、打てる状態に戻す
        if (this.phase === 'hold' && !fresh.length && this.controller.isOnline && !this.controller.awaitingResponse) this.phase = 'idle';
        if (this.lagging(view)) this.catchUp();
        else this.pump();
    }

    // 観戦の人は打つ番がなく、再生が追いつかないことがある（終局のあとは、1打も待たせない）
    lagging(view) {
        if (view.seat !== null || !this.busy()) return false;
        const waiting = this.queue.filter(e => e.type === 'flick').length;
        return waiting >= (view.over ? 1 : SPECTATE_LAG);
    }

    catchUp() {
        this.clearTimers();
        this.queue = [];
        this.sim = null;
        this.phase = 'idle';
        $('callout').classList.remove('show');
        this.settled();
    }

    onControllerError(message) {
        music.play('error');
        this.toast(message);
        if (this.phase === 'hold') {
            this.phase = 'idle';
            this.settled();
        }
    }

    // ---- 見せる順番 ----

    busy() {
        return this.phase === 'replay' || this.phase === 'pause' || this.phase === 'banner';
    }

    pump() {
        if (!this.view || this.busy()) return;
        while (this.queue.length) {
            const e = this.queue.shift();
            if (e.type === 'flick') {
                this.startReplay(e);
                return;
            }
            if (e.type === 'round') {
                this.showRoundBanner(e);
                return;
            }
        }
        if (this.phase === 'hold') return;
        this.settled();
    }

    settled() {
        const v = this.view;
        if (!v) return;
        if (this.phase === 'aim' && this.myTurn) {
            this.refresh();
            return;
        }
        this.phase = 'idle';
        this.display = null;
        this.marks = [];
        this.renderBoard();
        if (v.over) {
            this.refresh();
            this.finishGame();
            return;
        }
        if (this.myTurn) {
            this.phase = 'aim';
            this.hintShot = null;
            this.pull = null;
            if (this.sawOther) music.play('turn');
        }
        this.sawOther = false;
        this.refresh();
    }

    // ---- 打つ ----

    get myTurn() {
        const v = this.view;
        return !!v && !v.over && v.current === v.seat;
    }

    shoot(aim, power) {
        if (this.phase !== 'aim' || !this.myTurn) return;
        this.phase = 'hold';
        this.pull = null;
        this.hintShot = null;
        this.controller.send({ type: 'flick', pos: this.pos, aim: round4(aim), power: round4(power) });
    }

    startReplay(e) {
        this.phase = 'replay';
        this.simEvent = e;
        this.sim = createSim(e.before, e.shot, e.seat, e.id);
        this.acc = 0;
        this.display = null;
        this.marks = [];
        this.pull = null;
        if (e.seat !== this.view.seat) this.sawOther = true;
        music.play('place');
        this.refresh();
    }

    advance() {
        const sim = this.sim;
        stepSim(sim);
        if (sim.impact > 100) {
            const now = performance.now();
            if (now - this.lastHitSound > 120) {
                this.lastHitSound = now;
                music.play(sim.impact > 900 ? 'capture' : 'select');
            }
        }
        if (!isMoving(sim) || sim.step >= MAX_STEPS) this.finishSim();
    }

    finishSim() {
        const e = this.simEvent;
        judge(this.sim);
        this.sim = null;
        this.display = e.after;
        this.phase = 'pause';
        const text = shotText(e);
        if (text) {
            this.toast(text);
            if (!e.valid) music.play('error');
            else if (e.holes.length) music.play('gain');
        }
        this.refresh();
        this.after(PAUSE_AFTER_MS, () => {
            this.phase = 'idle';
            this.pump();
        });
    }

    skip() {
        let guard = 0;
        while (this.sim && guard++ <= MAX_STEPS + 10) this.advance();
    }

    showRoundBanner(e) {
        this.phase = 'banner';
        this.display = e.discs;
        const seat = e.gain[0] > 0 ? 0 : e.gain[1] > 0 ? 1 : null;
        const score = `${e.points[0]}対${e.points[1]}`;
        this.announce(seat === null ? `第${e.round + 1}回 ${score}：得点なし` : `第${e.round + 1}回 ${score}：${this.nameOf(seat)}が${e.gain[seat]}点`);
        if (seat !== null) music.play(seat === this.view.seat ? 'gain' : 'pay');
        this.refresh();
        this.after(BANNER_MS, () => {
            this.phase = 'idle';
            this.display = null;
            this.pump();
        });
    }

    // ---- 入力 ----

    // 画面の左右と、弾く人から見た左右の関係（2人で1台のとき、上側の人は逆）
    sideSign() {
        const v = this.view;
        if (!v || v.seat === null || !this.layout) return 1;
        return (v.seat === 0) !== this.layout.flip ? 1 : -1;
    }

    pointOf(e) {
        const r = this.canvas.getBoundingClientRect();
        return this.layout.world(e.clientX - r.left, e.clientY - r.top);
    }

    onPointerDown(e) {
        // 引いている間の2本目の指は数えない
        if (this.phase !== 'aim' || !this.layout || this.drag) return;
        e.preventDefault?.();
        this.canvas.setPointerCapture?.(e.pointerId);
        const p = this.pointOf(e);
        const seat = this.view.seat;
        const disc = startPoint(seat, this.pos);
        const dx = p.x - disc.x;
        const dy = p.y - disc.y;
        const far = dx * dx + dy * dy > PLACE_REACH * PLACE_REACH;
        const r = Math.sqrt(p.x * p.x + p.y * p.y);
        const ownSide = (seat === 0 ? p.y : -p.y) > r * 0.6;
        const mode = far && ownSide && r > BOARD_R - 130 ? 'place' : 'pull';
        this.drag = { id: e.pointerId, mode, start: p };
        if (mode === 'place') this.place(p);
    }

    place(p) {
        this.pos = round4(clamp(p.x / (POS_SPAN * BOARD_R) * (this.view.seat === 0 ? 1 : -1), -1, 1));
        this.hintShot = null;
        this.refresh();
    }

    onPointerMove(e) {
        if (!this.drag || e.pointerId !== this.drag.id || this.phase !== 'aim') return;
        const p = this.pointOf(e);
        if (this.drag.mode === 'place') return this.place(p);
        this.pull = this.pullOf(this.drag.start, p);
        this.renderControls();
    }

    // 引いた分（start → now）の反対向きに打つ。引きが小さければ null
    pullOf(start, now) {
        const dx = start.x - now.x;
        const dy = start.y - now.y;
        const len = Math.sqrt(dx * dx + dy * dy);
        const power = clamp(len / PULL_FULL, 0, 1);
        if (power < MIN_PULL) return null;
        const seat = this.view.seat;
        const disc = startPoint(seat, this.pos);
        const aim = aimAt(seat, this.pos, disc.x + dx / len * 100, disc.y + dy / len * 100);
        return { aim, power: round4(power), from: { x: disc.x, y: disc.y }, to: { x: disc.x - dx, y: disc.y - dy } };
    }

    onPointerUp(e) {
        const drag = this.drag;
        if (drag && e.pointerId !== drag.id) return;
        this.drag = null;
        if (!drag || drag.mode !== 'pull' || this.phase !== 'aim') return;
        const pull = this.pullOf(drag.start, this.pointOf(e));
        this.pull = null;
        if (pull) this.shoot(pull.aim, pull.power);
        else this.refresh();
    }

    cancelDrag() {
        this.drag = null;
        this.pull = null;
        this.renderControls();
    }

    // ヒント：おすすめの位置と向きと強さを、点線で出す
    showHint() {
        if (this.phase !== 'aim' || !this.myTurn || this.controller?.isOnline) return;
        const command = this.controller.suggest();
        if (!command) return;
        this.pos = command.pos;
        this.hintShot = command;
        music.play('select');
        this.toast(`ヒント：点線の向きへ、強さ ${Math.round(command.power * 100)} で弾きます`);
        this.renderControls();
    }

    // ---- 描画 ----

    resize() {
        const r = $('stage').getBoundingClientRect();
        const w = Math.max(50, Math.floor(r.width));
        const h = Math.max(50, Math.floor(r.height));
        const dpr = window.devicePixelRatio || 1;
        this.canvas.width = Math.round(w * dpr);
        this.canvas.height = Math.round(h * dpr);
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.size = [w, h];
        this.layout = makeLayout(w, h, this.flipped());
        this.drawnKey = null;
        this.draw();
    }

    // オンラインで席1のときは、盤を回して自分の側を下にする
    flipped() {
        return Boolean(this.controller?.isOnline) && this.view?.seat === 1;
    }

    startLoop() {
        if (this.running) return;
        this.running = true;
        this.last = performance.now();
        requestAnimationFrame(t => this.loop(t));
    }

    loop(now) {
        if (!this.running) return;
        const dt = Math.min(100, now - this.last);
        this.last = now;
        if (this.sim) {
            this.acc += dt / 1000;
            let n = 0;
            while (this.sim && this.acc >= STEP && n < MAX_STEPS_PER_FRAME) {
                this.advance();
                this.acc -= STEP;
                n++;
            }
            if (this.acc > STEP * MAX_STEPS_PER_FRAME) this.acc = 0;
        }
        this.draw();
        requestAnimationFrame(t => this.loop(t));
    }

    scene() {
        const v = this.view;
        const sim = this.sim;
        const discs = sim ? sim.discs.filter(d => !d.gone) : this.display ?? v.discs;
        const aiming = this.phase === 'aim' && v.seat !== null;
        let shooter = null;
        let aim = null;
        if (aiming) {
            shooter = { seat: v.seat, ...startPoint(v.seat, this.pos) };
            const shot = this.pull ?? this.hintShot;
            if (shot) aim = { ...direction(v.seat, this.pos, shot.aim), power: shot.power };
        }
        return { discs: discs.map(d => ({ id: d.id, seat: d.seat, x: d.x, y: d.y })), shooter, aim, pull: aiming ? this.pull : null, arc: aiming ? v.seat : null, marks: this.marks };
    }

    draw() {
        if (!this.layout || !this.view || $('screen-game').hidden) return;
        const scene = this.scene();
        const key = JSON.stringify(scene);
        if (key !== this.drawnKey) drawScene(this.ctx, this.layout, scene);
        this.drawnKey = key;
    }

    nameOf(seat) {
        const v = this.view;
        if (seat === v.seat && this.controller?.humanSeats?.length !== 2) return currentUser() || 'あなた';
        return v.players[seat].name;
    }

    refresh() {
        this.renderStatus();
        this.renderControls();
    }

    // 点の表：残りの数・この回に盤で取っている点・合計
    boardHtml(v) {
        const rows = [0, 1].map(seat => {
            const p = v.players[seat];
            const active = !v.over && v.current === seat ? ' active' : '';
            return `<tr class="team${active}"><th scope="row">${discIcon(seat, 16)}<span class="nm">${escapeHtml(this.nameOf(seat))}</span></th><td>${v.over ? '' : p.discsLeft}</td><td>${v.over ? '' : v.boardPoints[seat]}</td><td class="total">${p.total}</td></tr>`;
        }).join('');
        return `<table class="board"><thead><tr><th>${v.over ? `${v.history.length}回` : `第${v.round + 1}回`}</th><th scope="col">残り</th><th scope="col">盤の点</th><th scope="col">計/${v.target}</th></tr></thead><tbody>${rows}</tbody></table>`;
    }

    renderBoard() {
        if (!this.view) return;
        $('scoreboard').innerHTML = this.boardHtml(this.view);
        // 見ている席が変わったら（2人で1台・オンライン）、向きを合わせ直す
        if (this.layout && this.size && this.layout.flip !== this.flipped()) this.layout = makeLayout(...this.size, this.flipped());
    }

    renderStatus() {
        const v = this.view;
        if (!v) return;
        let text;
        if (v.over) text = v.winner === null ? '引き分け' : `${this.nameOf(v.winner)}の勝ち`;
        else if (this.phase === 'replay') text = `${this.nameOf(this.simEvent.seat)}の1打`;
        else if (this.phase === 'banner') text = 'この回は終わりです';
        else if (this.phase === 'aim') {
            const must = v.discs.some(d => d.seat !== v.seat) ? '相手の円盤に当てます' : '15点の輪まで入れます';
            text = `${this.nameOf(v.seat)}の番（${TEAM_NAMES[v.seat]}）：引っ張って離す。${must}`;
        } else text = `${v.current === null ? '' : this.nameOf(v.current)}の番です`;
        $('status').textContent = text;
        $('result-open').hidden = !v.over;
    }

    renderControls() {
        const aiming = this.phase === 'aim';
        $('controls').style.visibility = this.view?.seat === null && this.phase !== 'replay' ? 'hidden' : '';
        const slider = $('position');
        slider.disabled = !aiming;
        slider.value = String(Math.round(this.pos * this.sideSign() * 100));
        $('skip').style.visibility = this.phase === 'replay' ? 'visible' : 'hidden';
        $('hint').disabled = !aiming;
        $('hint').hidden = Boolean(this.controller?.isOnline) || this.view?.over;
        const power = this.pull?.power ?? this.hintShot?.power ?? 0;
        $('power-fill').style.width = `${Math.round(power * 100)}%`;
        $('power-text').textContent = String(Math.round(power * 100));
    }

    // ---- 履歴・結果・知らせ ----

    collectLog(events) {
        for (const e of events) {
            const text = eventText(e, this.view.players.map((_, seat) => this.nameOf(seat)));
            if (text) this.log.push({ seq: e.seq, text });
        }
    }

    renderLog() {
        $('log').innerHTML = this.log.length
            ? this.log.map(l => `<li>${escapeHtml(l.text)}</li>`).reverse().join('')
            : '<li class="empty">まだ何も起きていません</li>';
    }

    // ローカルの CPU 戦の結果を、ログインしている人の記録に送る（オンラインはサーバーが記録する）
    recordLocalResult(v) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        if (this.recordedSeed === controller.game.options.seed) return;
        this.recordedSeed = controller.game.options.seed;
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.seed}`, outcome: outcomeFromWinners(v.winners, v.seat, v.players.length) });
    }

    finishGame() {
        if (this.resultShown) return;
        this.resultShown = true;
        const v = this.view;
        music.play(v.winner === null ? 'notify' : v.seat === null || v.winner === v.seat ? 'win' : 'lose');
        this.after(RESULT_DELAY_MS, () => this.showResult());
    }

    showResult() {
        const v = this.view;
        if (!v?.over || $('screen-game').hidden) return;
        $('result-title').textContent = v.winner === null ? '引き分け' : `${this.nameOf(v.winner)}の勝ち`;
        $('result-board').innerHTML = this.boardHtml(v);
        $('result-detail').textContent = `合計：${this.nameOf(0)} ${v.players[0].total} 対 ${this.nameOf(1)} ${v.players[1].total}`;
        $('again').hidden = v.seat === null;
        $('result').showModal();
    }

    announce(text) {
        const c = $('callout');
        c.textContent = text;
        c.className = 'callout';
        void c.offsetWidth;
        c.classList.add('show');
        clearTimeout(this.calloutTimer);
        this.calloutTimer = setTimeout(() => c.classList.remove('show'), 2400);
    }

    toast(message) {
        const t = $('toast');
        t.textContent = message;
        t.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
    }

    after(ms, fn) {
        const id = setTimeout(() => {
            this.timers.delete(id);
            fn();
        }, ms);
        this.timers.add(id);
        return id;
    }

    clearTimers() {
        this.timers.forEach(id => clearTimeout(id));
        this.timers.clear();
    }
}
