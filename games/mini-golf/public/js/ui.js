/**
 * ミニゴルフの画面
 * - コース（#board）は SVG。縦持ちの画面では、90度回して描く（長い辺を縦に使う）。球は art.js が描く
 * - 打つ：盤をドラッグして引き、離すと反対の向きに打つ。引く長さが強さ（矢印と、下の強さのゲージで見せる）
 * - 打った結果は、ロジック（またはサーバー）が最後まで計算した軌道（出来事 shot の path）を、60Hz で再生して見せる
 *   再生が終わるまで、人の欄・スコア・次の操作は変えない（CPU も、再生が終わってから打つ）
 * - 人の欄（#status）に、ボールの色と形・名前・このホールの打数・合計を出す
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import * as Motion from './motion/motion.js';
import { HOLES, HOLE_COUNT, holesOf, normalizeHoles, windArrow, windPower } from './courses.js';
import { eventText, diffText, strokeName, MIN_POWER, MAX_STROKES } from './game.js';
import { normalizeLevel } from './cpu-player.js';
import { normalizeAngle, normalizePower } from './physics.js';
import * as art from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'mini-golf';
const SETTINGS_KEY = 'mini-golf.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const PULL_FULL_PX = 140;         // これだけ引くと強さ 100%
const PULL_MIN_PX = 16;           // これより短い引き方は、打たない
const FRAME_MS = 1000 / 60;       // 軌道の記録の間隔（物理の2刻み）
const SETTLE_MS = 350;            // 軌道の再生が終わってから、結果を見せるまでの間
const SPECTATE_LAG = 2; // 観戦で、見せていない打球がこれだけたまったら、今の盤まで飛ばす
const $ = (id) => document.getElementById(id);
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const s = loadJson(key, null);
        return { count: [1, 2, 3, 4].includes(s?.count) ? s.count : 2, level: normalizeLevel(s?.level), holes: normalizeHoles(s?.holes) };
    } catch {
        return { count: 2, level: 'normal', holes: 9 };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;          // コントローラーの最新のビュー
        this.shown = null;         // 画面に出している内容 { view, hole, balls }（再生中は、再生が終わるまで前のまま）
        this.queue = [];           // 再生する打球の出来事
        this.playing = null;       // 再生中の打球
        this.hint = null;          // ヒント { seq, angle, power }
        this.drag = null;          // 引いている最中 { pointerId, startX, startY }
        this.rotate = false;       // 縦持ちの画面で、コースを回して描くか
        this.drawn = null;         // 描いているコース { hole, rotate }
        this.resultShown = false;
        this.resultTimer = null;
        this.lastSeq = 0;          // 受け取った最後の出来事の番号
        this.log = [];             // 履歴の行（ビューの出来事から作る）
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。1人でも、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'ミニゴルフ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            minPlayers: 2,
            maxPlayers: 4,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] },
                { key: 'holes', label: 'コース', options: [{ value: 9, label: '9ホール' }, { value: 18, label: '18ホール' }] }
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => this.showTitle()
        });
        this.bind();
        this.drawStaticArt();
        // 動き：CSS の動きの長さに倍率を掛け、「視差効果を減らす」なら動かさない
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
        // 盤の形（縦長か横長か）が変わったら、コースの向きを決め直す
        if (typeof ResizeObserver === 'function') new ResizeObserver(() => this.fitBoard()).observe($('board-wrap'));
        window.addEventListener('resize', () => this.fitBoard());
    }

    drawStaticArt() {
        const def = HOLES[2];
        $('title-art').innerHTML = art.courseSvg(def, {
            px: 200, id: 'title',
            balls: [{ color: 0, x: 22, y: 50, current: true }, { color: 1, x: 40, y: 38 }],
            aim: { x: 22, y: 50, angle: -0.35, power: 0.6, hint: false }
        });
        renderHelpPictures($('help'));
    }

    bind() {
        // 設定
        $('players').addEventListener('click', e => {
            const b = e.target.closest('button[data-count]');
            if (!b) return;
            this.settings.count = Number(b.dataset.count);
            saveSettings(this.settings);
            this.renderSettings();
        });
        $('level').addEventListener('click', e => {
            const b = e.target.closest('button[data-level]');
            if (!b) return;
            this.settings.level = b.dataset.level;
            saveSettings(this.settings);
            this.renderSettings();
        });
        $('course').addEventListener('click', e => {
            const b = e.target.closest('button[data-holes]');
            if (!b) return;
            this.settings.holes = normalizeHoles(b.dataset.holes);
            saveSettings(this.settings);
            this.renderSettings();
        });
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
                // 前の版で保存した、いまは再現できない記録：捨てて、タイトルに戻る
                console.error(error);
                clearSavedGame();
                this.showTitle();
            }
        });
        // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
        $('home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('online-button').addEventListener('click', () => this.online.open());
        $('hint').addEventListener('click', () => this.showHint());
        $('open-score').addEventListener('click', () => {
            this.renderScore();
            $('score-dialog').showModal();
        });
        // 遊び方
        const help = $('help');
        $('open-help-title').addEventListener('click', () => help.showModal());
        $('open-help-game').addEventListener('click', () => {
            this.controller?.pause?.(); // ローカル対戦だけ、読んでいる間 CPU を止める
            help.showModal();
        });
        help.addEventListener('close', () => this.controller?.resume?.());
        document.querySelectorAll('dialog').forEach(d => {
            d.querySelector('.close')?.addEventListener('click', () => d.close());
            // 外側を押したら閉じる（結果は閉じない）
            if (d.id !== 'result') d.addEventListener('click', e => { if (e.target === d) d.close(); });
        });
        // 結果
        $('look').addEventListener('click', () => $('result').close());
        $('result-score').addEventListener('click', () => {
            $('result').close();
            this.renderScore();
            $('score-dialog').showModal();
        });
        $('again').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
            else this.playAgain();
        });
        $('result-home').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) this.online.leave();
            else this.showTitle();
        });
        $('actions').addEventListener('click', e => {
            if (e.target.closest('button[data-act="result"]')) this.showResult();
        });
        // 盤：引いて、離して打つ
        const board = $('board');
        board.addEventListener('pointerdown', e => this.onPointerDown(e));
        board.addEventListener('pointermove', e => this.onPointerMove(e));
        board.addEventListener('pointerup', e => this.onPointerUp(e));
        board.addEventListener('pointercancel', e => this.cancelDrag(e));
        board.addEventListener('lostpointercapture', e => this.cancelDrag(e));
        // 長押しのメニューを出さない
        document.addEventListener('contextmenu', e => e.preventDefault());
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.controller?.stop();
        this.controller = null;
        this.stopPlayback();
        this.resultTimer?.();
        this.resultTimer = null;
        this.renderSettings();
        $('resume').hidden = !peekSavedGame();
        $('start').className = $('resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('online-button').hidden = !this.online.available;
        $('screen-game').hidden = true;
        $('screen-title').hidden = false;
    }

    renderSettings() {
        document.querySelectorAll('#players button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === this.settings.count)));
        document.querySelectorAll('#level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
        document.querySelectorAll('#course button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.holes) === this.settings.holes)));
        // CPU がいない（1人）ときは、強さを選ばない
        $('level-row').hidden = this.settings.count < 2;
    }

    startNew() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level, holes } = this.settings;
        clearSavedGame();
        const players = [{ name: currentUser() || 'あなた' }];
        for (let i = 1; i < count; i++) players.push({ name: `CPU${i}`, isCPU: true });
        this.start({ players, options: { holes }, level });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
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
            onError: (message) => this.onControllerError(message),
            busy: () => this.busy
        });
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    onControllerUpdate() {
        this.render();
    }

    onControllerError(message) {
        music.play('error');
        this.toast(message);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.stopPlayback();
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        const view = controller.getView();
        this.view = view;
        this.shown = null;
        this.drawn = null;
        this.resultShown = view.over;
        this.lastSeq = view.eventSeq;
        this.hint = null;
        this.log = [];
        $('callout').classList.remove('show');
        $('screen-title').hidden = true;
        $('screen-game').hidden = false;
        this.fitBoard(true);
        this.sync();
    }

    // ---- 描画 ----

    // 球の動きを見せている最中か（CPU は待ち、人の操作は受け付けない）
    get busy() {
        return !!this.playing || this.queue.length > 0;
    }

    get myTurn() {
        const v = this.view;
        return !!v && !v.over && v.current === v.seat && !this.busy && this.shown?.view === v;
    }

    nameOf(seat) {
        return seat === this.view.seat ? (currentUser() || 'あなた') : this.view.players[seat].name;
    }

    // コースの向きを、盤の形で決める（縦長の盤なら、回して描く）。変わったら、描き直す
    fitBoard(force = false) {
        const wrap = $('board-wrap');
        if (!wrap || $('screen-game').hidden) return;
        const rotate = wrap.clientHeight > wrap.clientWidth;
        if (!force && rotate === this.rotate && this.drawn) return;
        this.rotate = rotate;
        if (this.shown) this.drawBoard(this.drawn?.hole ?? this.shown.hole, true);
    }

    // いまの対戦で回るホールの並び
    get holes() {
        return holesOf(this.view?.holes);
    }

    // コース（動かない部分）を描く。すでに同じホール・向きなら何もしない
    drawBoard(hole, force = false) {
        if (!force && this.drawn && this.drawn.hole === hole && this.drawn.rotate === this.rotate) return;
        this.drawn = { hole, rotate: this.rotate };
        art.drawCourse($('board'), this.holes[hole], { rotate: this.rotate, id: 'play' });
        this.drawLive();
    }

    // 風車・ボールを描く
    drawLive() {
        if (!this.shown || !this.drawn) return;
        const def = this.holes[this.drawn.hole];
        art.updateMills($('board'), def, this.shown.clock);
        art.updateBalls($('board'), this.shown.balls);
        this.drawAim();
    }

    // 画面に出す内容を、最新のビューに合わせる（球の動きの再生が終わっているとき）
    sync() {
        const v = this.view;
        const previous = this.shown?.view ?? null;
        this.collectLog(v);
        if (this.hint && this.hint.seq !== v.eventSeq) this.hint = null;
        this.shown = {
            view: v,
            hole: v.hole,
            clock: v.clock,
            balls: v.players.map(p => ({ seat: p.id, color: p.color, x: p.ball.x, y: p.ball.y, holed: p.holed, current: v.current === p.id && !v.over }))
        };
        this.drawBoard(v.hole);
        this.drawLive();
        this.renderTurn();
        this.renderPanels();
        this.renderBottom();
        const mine = v.current === v.seat && !v.over;
        $('hint').disabled = !mine || this.controller?.isOnline;
        $('hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        if (previous && !previous.over && mine && previous.current !== previous.seat) music.play('turn');
        if (v.over && !this.resultShown) {
            this.resultShown = true;
            music.play(v.seat === null || v.winners.includes(v.seat) ? 'win' : 'lose');
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, 900);
        }
    }

    // コントローラーのビューが変わった：新しい打球を再生の列に入れ、再生中でなければ見せ始める
    render() {
        const view = this.controller.getView();
        this.view = view;
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = view.eventSeq;
        // 最後の 1 打を見せ終わる前にホームに戻っても残るように、終わった時点で記録する
        if (view.over && !this.resultShown) this.recordLocalResult(view);
        const shots = fresh.filter(e => e.type === 'shot');
        // 観戦の人は打つ番がなく、再生が追いつかないことがある（終局のあとは、1打も待たせない）
        if (view.seat === null && this.busy && this.queue.length + shots.length >= (view.over ? 1 : SPECTATE_LAG)) {
            this.stopPlayback();
            this.hint = null;
            $('callout').classList.remove('show');
            this.sync();
            return;
        }
        // 多くたまっていたら（再接続など）、最後の1打だけを見せる
        if (shots.length > 3) this.queue.push(...shots.slice(-1));
        else this.queue.push(...shots);
        this.hint = null;
        if (!this.busy) {
            this.sync();
            return;
        }
        this.collectLog(view);
        if (!this.playing) this.playNext();
    }

    renderTurn() {
        const v = this.view;
        $('turn-info').textContent = v.over ? '終了' : `${v.hole + 1}番ホール　パー${v.par}`;
    }

    renderPanels() {
        const v = this.view;
        $('status').innerHTML = v.players.map((p, seat) => {
            const cls = ['panel', v.current === seat && !v.over ? 'active' : '', p.holed ? 'holed' : '', seat === v.seat ? 'me' : 'rival'].join(' ');
            const doneHoles = p.scores.length;
            const par = this.holes.slice(0, doneHoles).reduce((a, h) => a + h.par, 0);
            const total = doneHoles ? `計 ${p.total}（${diffText(p.total - par)}）` : '計 -';
            const now = v.over ? '' : p.holed ? `${p.strokes}打 入` : `${p.strokes}打`;
            return `<div class="${cls}" data-seat="${seat}" title="${p.colorName}（${p.mark}）">
                <span class="who">${art.markSvg(p.color, 20)}<span class="name">${escapeHtml(this.nameOf(seat))}</span></span>
                <span class="scores"><b>${now}</b><span class="total">${total}</span></span>
            </div>`;
        }).join('');
    }

    renderBottom() {
        const v = this.view;
        const actions = $('actions');
        const wind = this.holes[v.hole]?.wind;
        const windText = wind ? ` 風${windArrow(wind, this.rotate)}${windPower(wind)}` : '';
        $('power').classList.remove('on');
        if (v.over) {
            actions.innerHTML = '<button class="btn secondary big" data-act="result">結果</button>';
        } else if (v.current === v.seat) {
            actions.innerHTML = `<span class="aim"><b class="hole-name">${escapeHtml(v.holeName)}${windText}</b>ボールから離れた所を引いて、離すと打てます</span>`;
        } else {
            actions.innerHTML = `<span class="aim"><b class="hole-name">${escapeHtml(v.holeName)}${windText}</b>${escapeHtml(this.nameOf(v.current))}の番</span>`;
        }
    }

    // ---- 引いて打つ ----

    // 引いている最中の指から、ねらい（角度・強さ）を作る
    aimFrom(e) {
        const board = $('board');
        const start = art.toWorld(board, this.drag.startX, this.drag.startY);
        const now = art.toWorld(board, e.clientX, e.clientY);
        if (!start || !now) return null;
        const pullPx = Math.hypot(e.clientX - this.drag.startX, e.clientY - this.drag.startY);
        const wx = start.x - now.x;   // 打つ向き（引いたのと反対）
        const wy = start.y - now.y;
        const power = Math.min(1, pullPx / PULL_FULL_PX);
        return { angle: Math.atan2(wy, wx), power, pullPx, pull: Math.min(Math.hypot(wx, wy), 30) };
    }

    onPointerDown(e) {
        if (this.playing) {
            this.skipPlayback(); // 再生中にさわると、早送り
            return;
        }
        if (!this.myTurn || this.drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
        this.drag = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, aim: null };
        this.hint = null;
        try {
            $('board').setPointerCapture(e.pointerId);
        } catch { /* 取れなくても、ドラッグはできる */ }
        e.preventDefault();
    }

    onPointerMove(e) {
        if (!this.drag || e.pointerId !== this.drag.pointerId) return;
        this.drag.aim = this.aimFrom(e);
        this.drawAim();
        this.showPower(this.drag.aim);
    }

    onPointerUp(e) {
        if (!this.drag || e.pointerId !== this.drag.pointerId) return;
        const aim = this.aimFrom(e) ?? this.drag.aim;
        this.drag = null;
        $('board').releasePointerCapture?.(e.pointerId);
        this.drawAim();
        this.renderBottom();
        if (!aim || aim.pullPx < PULL_MIN_PX) {
            if (aim && aim.pullPx > 6) this.toast('もう少し引いてから離してください');
            return;
        }
        this.shoot(aim.angle, aim.power);
    }

    cancelDrag(e) {
        if (!this.drag || (e.pointerId !== undefined && e.pointerId !== this.drag.pointerId)) return;
        this.drag = null;
        this.drawAim();
        this.renderBottom();
    }

    shoot(angle, power) {
        if (!this.myTurn) return;
        const command = { type: 'shot', angle: normalizeAngle(angle), power: Math.max(MIN_POWER, normalizePower(power)) };
        this.hint = null;
        music.play('place');
        this.controller.send(command);
    }

    // ねらいの矢印を描く（引いている最中、またはヒント）
    drawAim() {
        if (!this.shown) return;
        const v = this.shown.view;
        const ball = v.players[v.current]?.ball;
        let aim = null;
        if (this.drag?.aim && ball && !this.busy) {
            const a = this.drag.aim;
            aim = a.pullPx >= PULL_MIN_PX ? { x: ball.x, y: ball.y, angle: a.angle, power: a.power, pull: a.pull } : null;
        } else if (this.hint && ball && !this.busy) {
            aim = { x: ball.x, y: ball.y, angle: this.hint.angle, power: this.hint.power, hint: true };
        }
        art.updateAim($('board'), aim);
    }

    showPower(aim) {
        const gauge = $('power');
        if (!aim || aim.pullPx < PULL_MIN_PX) {
            gauge.classList.remove('on');
            this.renderBottom();
            return;
        }
        $('actions').innerHTML = '';
        gauge.classList.add('on');
        const pct = Math.round(aim.power * 100);
        gauge.querySelector('.power-fill').style.width = `${pct}%`;
        gauge.querySelector('.power-text').textContent = `強さ ${pct}%`;
    }

    // ---- 球の動きの再生 ----

    playNext() {
        const ev = this.queue.shift();
        if (!ev) {
            this.playing = null;
            this.sync();
            return;
        }
        // ホールが違えば（前のホールの最後の打球）、そのコースを描く
        if (!this.shown || this.shown.hole !== ev.hole) {
            this.shown = this.shown ?? { view: this.view, hole: ev.hole, clock: ev.clock0, balls: [] };
            this.shown.hole = ev.hole;
            this.drawBoard(ev.hole, true);
        }
        const shown = this.shown;
        // 打つ人のボールを、打った場所へ。ほかの人のボールはそのまま
        const ball = shown.balls.find(b => b.seat === ev.seat);
        if (ball) { ball.x = ev.from[0]; ball.y = ev.from[1]; ball.holed = false; }
        shown.balls.forEach(b => { b.current = b.seat === ev.seat; });
        shown.clock = ev.clock0;
        this.drawLive();
        const def = this.holes[ev.hole];
        $('board-wrap').classList.remove('shake');
        this.playing = { ev, def, start: performance.now(), frame: 0, hitAt: 0, raf: 0, done: false };
        $('actions').innerHTML = `<span class="aim">${escapeHtml(this.nameOf(ev.seat))}のショット</span>`;
        $('power').classList.remove('on');
        this.stepPlayback(performance.now());
    }

    stepPlayback(now) {
        const play = this.playing;
        if (!play) return;
        const { ev } = play;
        const points = ev.path.length / 2;
        const t = (now - play.start) / FRAME_MS;
        const last = points - 1;
        const i = Math.min(last, Math.floor(t));
        const frac = Math.min(1, t - i);
        const x0 = ev.path[i * 2];
        const y0 = ev.path[i * 2 + 1];
        const x1 = ev.path[Math.min(last, i + 1) * 2];
        const y1 = ev.path[Math.min(last, i + 1) * 2 + 1];
        art.moveBall($('board'), ev.seat, x0 + (x1 - x0) * frac, y0 + (y1 - y0) * frac);
        if (play.def.mills?.length) art.turnMills($('board'), play.def, Math.min(ev.clock, ev.clock0 + i * 2));
        // 当たりの音
        while (play.hitAt < ev.hits.length && ev.hits[play.hitAt][0] <= i) {
            const kind = ev.hits[play.hitAt][1];
            music.play(kind === 'mill' ? 'capture' : kind === 'boost' ? 'draw' : kind === 'sand' ? 'cancel' : 'select');
            play.hitAt++;
        }
        if (t >= last) {
            if (!play.done) {
                play.done = true;
                this.finishShot(ev);
            }
            return;
        }
        play.raf = requestAnimationFrame(next => this.stepPlayback(next));
    }

    // 軌道が終わった：結果（カップイン・水たまり）を見せて、次の打球へ
    finishShot(ev) {
        const play = this.playing;
        const board = $('board');
        const ball = this.shown.balls.find(b => b.seat === ev.seat);
        const par = this.holes[ev.hole].par;
        const name = this.nameOf(ev.seat);
        const mine = ev.seat === this.view.seat;
        let text = null;
        let kind = 'info';
        if (ev.result === 'cup') {
            if (ball) ball.holed = true;
            art.updateBalls(board, this.shown.balls);
            const strokes = ev.strokes;
            const label = strokeName(strokes, par);
            text = mine ? `${label}！` : `${name}　${label}`;
            kind = mine ? 'good' : 'info';
            music.play(mine ? 'gain' : 'notify');
            this.shake();
        } else if (ev.result === 'water') {
            if (ball) { ball.x = ev.from[0]; ball.y = ev.from[1]; }
            art.updateBalls(board, this.shown.balls);
            text = '水たまり　+1打';
            kind = mine ? 'bad' : 'info';
            music.play('pay');
            this.shake();
        } else if (ball) {
            const n = ev.path.length;
            ball.x = ev.path[n - 2];
            ball.y = ev.path[n - 1];
        }
        // 打数の上限で打ち切りになった打球（打ち切りの出来事は、打球のすぐ次に出る）
        if (this.view.events.some(e => e.type === 'pickup' && e.seq === ev.seq + 1)) {
            const label = `${MAX_STROKES}打で打ち切り`;
            text = mine ? label : `${name}　${label}`;
            kind = mine ? 'bad' : 'info';
        }
        if (text) this.callout(text, kind);
        play.timer = setTimeout(() => {
            this.playing = null;
            this.playNext();
        }, text ? SETTLE_MS + 700 : SETTLE_MS);
    }

    // 再生を飛ばして、最後の位置へ
    skipPlayback() {
        const play = this.playing;
        if (!play || play.done) return;
        cancelAnimationFrame(play.raf);
        play.start = performance.now() - play.ev.path.length * FRAME_MS * 2; // 最後まで進んだことにする
        play.hitAt = play.ev.hits.length;
        play.done = true;
        art.moveBall($('board'), play.ev.seat, play.ev.path[play.ev.path.length - 2], play.ev.path[play.ev.path.length - 1]);
        if (play.def.mills?.length) art.turnMills($('board'), play.def, play.ev.clock);
        this.finishShot(play.ev);
    }

    stopPlayback() {
        const play = this.playing;
        if (play) {
            cancelAnimationFrame(play.raf);
            clearTimeout(play.timer);
        }
        this.playing = null;
        this.queue = [];
    }

    shake() {
        if (Motion.speedScale() <= 0) return; // 「視差効果を減らす」のときは、画面を揺らさない
        const wrap = $('board-wrap');
        wrap.classList.remove('shake');
        void wrap.offsetWidth; // 動きを最初からやり直す
        wrap.classList.add('shake');
    }

    callout(text, kind) {
        const el = $('callout');
        el.textContent = text;
        el.className = `callout ${kind}`;
        void el.offsetWidth;
        el.classList.add('show');
        clearTimeout(this.calloutTimer);
        this.calloutTimer = setTimeout(() => el.classList.remove('show'), 1500);
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。1台で人が交代する対戦（人が2人以上）は送らない。1人（練習）は回数だけ
    recordLocalResult(v) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        if (this.recordedSeed === controller.game.options.seed) return;
        this.recordedSeed = controller.game.options.seed;
        const outcome = v.players.length === 1 ? null : outcomeFromWinners(v.winners, v.seat, v.players.length);
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.seed}`, outcome });
    }

    // ---- ヒント・スコア・履歴 ----

    // おすすめの打ち方（狙う向きと強さの目安）を示す。次に何か起きるまで出ている
    showHint() {
        if (!this.myTurn) return;
        const command = this.controller.suggest();
        if (!command) return;
        this.hint = { seq: this.view.eventSeq, angle: command.angle, power: command.power };
        music.play('select');
        this.drawAim();
        this.toast(`おすすめ：強さ ${Math.round(command.power * 100)}%`);
    }

    // ビューの出来事から、履歴の行を足していく（同じ出来事は1度だけ）
    collectLog(view) {
        const last = this.log.at(-1)?.seq ?? 0;
        for (const e of view.events) {
            if (e.seq <= last) continue;
            const text = eventText(e, seat => this.nameOf(seat));
            if (text) this.log.push({ seq: e.seq, text });
        }
    }

    // スコア表（ホールごとの打数、パー、合計とパーとの差）と、履歴
    renderScore() {
        const v = this.view;
        if (!v) return;
        const head = this.holes.map((_, i) => `<th>${i + 1}</th>`).join('');
        const parRow = this.holes.map(h => `<td>${h.par}</td>`).join('');
        const rows = v.players.map(p => {
            const cells = this.holes.map((h, i) => {
                const n = p.scores[i];
                if (n === undefined) return `<td class="blank">${i === v.hole && !v.over && p.strokes ? p.strokes : '-'}</td>`;
                const d = n - h.par;
                return `<td class="${d < 0 ? 'under' : d > 0 ? 'over' : 'even'}">${n}</td>`;
            }).join('');
            const par = this.holes.slice(0, p.scores.length).reduce((a, h) => a + h.par, 0);
            return `<tr><th scope="row" class="who">${art.markSvg(p.color, 16)}<span class="name">${escapeHtml(this.nameOf(p.id))}</span></th>${cells}<td class="sum"><b>${p.total}</b> <small>${p.scores.length ? diffText(p.total - par) : ''}</small></td></tr>`;
        }).join('');
        $('score-table').innerHTML = `<thead><tr><th scope="col">ホール</th>${head}<th scope="col">計</th></tr></thead>
            <tbody><tr class="par"><th scope="row">パー</th>${parRow}<td class="sum">${this.holes.reduce((a, h) => a + h.par, 0)}</td></tr>${rows}</tbody>`;
        $('log').innerHTML = this.log.length
            ? this.log.map(l => `<li>${escapeHtml(l.text)}</li>`).reverse().join('')
            : '<li class="empty">まだ何も起きていません</li>';
    }

    // ---- 結果・知らせ ----

    showResult() {
        const v = this.view;
        if (!v?.over || $('screen-game').hidden || this.busy) return;
        const won = v.winners.includes(v.seat);
        const solo = v.players.length === 1;
        const tie = v.winners.length > 1;
        $('result-title').textContent = solo ? 'おつかれさま' : tie && v.winners.length === v.players.length ? '引き分け' : won ? (tie ? '同点で1位' : 'あなたの勝ち') : `${v.winners.map(s => this.nameOf(s)).join('・')}の勝ち`;
        const totalPar = this.holes.reduce((a, h) => a + h.par, 0);
        const ranking = v.players.map(p => ({ p, total: p.total })).sort((a, b) => a.total - b.total || a.p.id - b.p.id);
        $('result-detail').innerHTML = ranking.map(({ p, total }, i) => `<span class="rank-row${v.winners.includes(p.id) ? ' win' : ''}">${solo ? '' : `<span class="rank-no">${i + 1}位</span>`}${art.markSvg(p.color, 18)}<span class="name">${escapeHtml(this.nameOf(p.id))}</span><b>${total}打</b><small>（${diffText(total - totalPar)}）</small></span>`).join('');
        $('again').hidden = v.seat === null;
        $('result').showModal();
    }

    toast(message) {
        const t = $('toast');
        t.textContent = message;
        // 盤とおすすめの印を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('board').getBoundingClientRect();
        t.style.top = board.height ? `${Math.max(8, board.top - t.offsetHeight - 8)}px` : '';
        t.style.bottom = board.height ? 'auto' : '';
        t.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
    }
}

export { HOLE_COUNT, MAX_STROKES };
