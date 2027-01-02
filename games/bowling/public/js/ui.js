/**
 * ボウリングの画面
 * - レーン（#lane）は canvas。render.js が、その時の場面（カメラ・ボール・ピン・狙いの線）を描く
 * - 投げた結果（出来事 throw）が届いたら、投げ方・立っていたピン・乱数の元から、physics.js で動きを作り直して再生する
 *   （サーバーや CPU が決めた結果と同じ物理。最後はサーバーの結果に合わせる）。再生は固定の時間刻み（DT）で、描画の速さに依存しない
 * - 上に得点表（#score）。下に、強さのゲージ・位置と角度とひねりのスライダー・投げるボタン（#controls）
 * - 投げる：「投げる」を押し続けるとゲージが伸び縮みし、はなした強さで投げる。レーンを下から上へ指ではじいても投げられる
 *   （横向きや、ゆっくりの動きでは投げない）。「投げる」は Enter とスペースでも同じように押せる
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import * as Motion from './motion/motion.js';
import { eventText, normalizeMode } from './game.js';
import { normalizeLevel } from './cpu-player.js';
import {
    DT, ANGLE_RANGE, X_RANGE, LANE_L, STAND, LYING, GONE, ABSENT, PIN_LAYOUT,
    recordThrow, ballPath, listOf, normalizeParams, RED_PIN, layoutOf } from './physics.js';
import { drawScene, pinsFromMask, sceneFromFrames, cameraTarget } from './render.js';
import { scoreTableHtml } from './scoreboard.js';
import { titleSvg } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'bowling';
const SETTINGS_KEY = 'bowling.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const BEST_KEYS = { standard: 'bowling.best', pattern: 'bowling.best.pattern', candlepin: 'bowling.best.candlepin', ninepin: 'bowling.best.ninepin' };
const GAUGE_SECONDS = 1.6;       // ゲージが 0 から 1 まで伸びる時間（往復で 2 倍）
const MIN_HOLD_MS = 150;         // これより短い押し方は、投げない（うっかり押したとき）
const SETTLE_SECONDS = 0.9;      // 投げ終わったあと、倒れたピンを見せている時間
const SHAKE_SECONDS = 0.5;
const PLAYBACK = 1.5;            // 再生の速さ（刻みは固定の DT のまま、進める数だけ増やす）
const FAST = 4;                  // 早送りの倍率
const MAX_STEPS_PER_FRAME = 24;  // 1 回の描画で進める刻みの上限
const BACKLOG = 2;               // 再生待ちがこれ以上たまったら（再接続など）、動きを飛ばして結果だけ出す
const $ = (id) => document.getElementById(id);
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const s = loadJson(key, null);
        return { count: [1, 2, 3, 4].includes(s?.count) ? s.count : 2, level: normalizeLevel(s?.level), mode: normalizeMode(s?.mode) };
    } catch {
        return { count: 2, level: 'normal', mode: 'standard' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

const loadBest = (mode) => {
    try {
        const n = Number(localStorage.getItem(BEST_KEYS[mode ?? 'standard']));
        return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    } catch {
        return 0;
    }
};

const saveBest = (score, mode) => {
    try {
        localStorage.setItem(BEST_KEYS[mode ?? 'standard'], String(score));
    } catch { /* 保存できない環境でも遊べるようにする */ }
};

export const SWIPE_HINT = '速く上へはじくと投げます';

// レーンをなぞった動き（横 dx・上向き dy は px、時間 dt は ms）の読み方
// null：触れただけ（何もしない）／ { throws: false }：投げない（知らせる）／ { throws: true, power, angle }：投げる
export function readSwipe(dx, dy, dt) {
    if (dy < 40) return Math.abs(dx) < 40 ? null : { throws: false };
    const speed = dy / dt - 0.35; // 0 以下は、強さの下限に届かない
    if (dt > 1200 || Math.abs(dx) > dy || speed <= 0) return { throws: false };
    return {
        throws: true,
        power: clamp(speed / 1.6, 0, 1),
        angle: clamp(Math.atan2(dx, dy) * (ANGLE_RANGE / 0.5), -ANGLE_RANGE, ANGLE_RANGE)
    };
}

// 出来事の投球を、同じ物理で作り直す。wood があるのはキャンドルピン、kind があるのはナインピン
const replayThrow = ({ standing, params, noise, wood, kind }) =>
    recordThrow({ standing, params, noise, ...(wood ? { kind: 'candle', wood } : {}), ...(kind ? { kind } : {}) });
const kindOf = (mode) => (mode === 'ninepin' ? 'nine' : 'ten');

// 0 → 1 → 0 のゲージ（秒 t）
const triangle = (t) => { const u = (t / GAUGE_SECONDS) % 2; return u <= 1 ? u : 2 - u; };

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.hint = null;            // ヒント { seq, command }
        this.resultShown = false;
        this.resultTimer = null;
        this.lastSeq = 0;            // 受け取った最後の出来事の番号
        this.log = [];               // 履歴の行（ビューの出来事から作る）
        this.queue = [];             // 再生待ちの投球（出来事）
        this.anim = null;            // 再生中：{ event, frames, k, fast, hitSound }
        this.settle = null;          // 再生のあと、倒れたピンを見せている間：{ event, left }
        this.aimState = { x: 0.1, angle: 0, hook: 0 };
        this.lastPower = 0.62;       // 狙いの線を引くときの強さ（最後に投げた強さ）
        this.holding = null;         // 「投げる」を押している間：{ start }
        this.camT = 0;
        this.shakeLeft = 0;
        this.dirty = true;
        this.rafId = 0;
        this.last = 0;
        this.mismatch = 0;           // 再生の結果が、サーバーの結果と食い違った回数（確かめ用）
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2〜4人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'ボウリング',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            minPlayers: 2,
            maxPlayers: 4,
            settings: [
                { key: 'mode', label: '遊び方', options: [{ value: 'standard', label: 'ふつう' }, { value: 'pattern', label: '1投勝負' }, { value: 'candlepin', label: 'キャンドルピン' }, { value: 'ninepin', label: 'ナインピン' }] },
                { key: 'level', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] }
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => this.showTitle()
        });
        this.canvas = $('lane');
        this.ctx = this.canvas.getContext('2d');
        this.bind();
        this.drawStaticArt();
        // 画面の大きさが変わったら、canvas を合わせる
        new ResizeObserver(() => this.resize()).observe($('stage'));
    }

    drawStaticArt() {
        $('title-art').innerHTML = titleSvg();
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
        $('mode').addEventListener('click', e => {
            const b = e.target.closest('button[data-mode]');
            if (!b) return;
            this.settings.mode = b.dataset.mode;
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
        $('open-log').addEventListener('click', () => {
            this.renderLog();
            $('log-dialog').showModal();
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
        $('end-result').addEventListener('click', () => this.showResult());
        $('end-again').addEventListener('click', () => $('again').click()); // 結果の窓の「もう一度」と同じ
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
        this.bindControls();
        // 長押しのメニューを出さない
        document.addEventListener('contextmenu', e => e.preventDefault());
        document.addEventListener('visibilitychange', () => { this.last = 0; });
    }

    // ---- 投げ方の操作 ----

    bindControls() {
        const sliders = [['ctl-x', 'x', X_RANGE], ['ctl-angle', 'angle', ANGLE_RANGE], ['ctl-hook', 'hook', 1]];
        for (const [id, key, range] of sliders) {
            $(id).addEventListener('input', e => {
                this.aimState[key] = (Number(e.target.value) / 100) * range;
                this.clearHintMarks();
                this.updateAim();
            });
        }
        const button = $('throw');
        const release = (commit) => {
            if (!this.holding) return;
            const held = performance.now() - this.holding.start;
            const power = this.currentPower();
            this.holding = null;
            button.classList.remove('holding');
            this.setGauge(0);
            if (!commit) return;
            if (held < MIN_HOLD_MS) {
                this.toast('押し続けて、ゲージが伸びるのを見て、はなして投げよう');
                return;
            }
            this.throwBall(power);
        };
        // key は、キーボードで押し始めたときのキー（指やマウスなら null）。はなすのは、押し始めたほうだけ
        const press = (key, id = null) => {
            this.holding = { start: performance.now(), key, id };
            button.classList.add('holding');
            music.play('select');
            this.invalidate();
        };
        button.addEventListener('pointerdown', e => {
            // 押している間の2本目の指は数えない
            if (!this.canThrow || this.holding) return;
            e.preventDefault();
            button.setPointerCapture?.(e.pointerId);
            press(null, e.pointerId);
        });
        const own = (e) => this.holding && !this.holding.key && this.holding.id === e.pointerId;
        button.addEventListener('pointerup', e => { if (own(e)) release(true); });
        button.addEventListener('pointercancel', e => { if (own(e)) release(false); });
        button.addEventListener('lostpointercapture', e => { if (own(e)) release(false); });
        button.addEventListener('keydown', e => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            if (e.repeat || !this.canThrow || (this.holding && !this.holding.key)) return;
            press(e.key);
        });
        button.addEventListener('keyup', e => {
            if (e.key !== this.holding?.key) return;
            e.preventDefault();
            release(true);
        });
        button.addEventListener('blur', () => { if (this.holding?.key) release(false); });
        // レーンを下から上へはじいて投げる（速さが強さ、向きが角度）。投げ終わりの再生の間にさわると、早送り
        const lane = this.canvas;
        let swipe = null;
        lane.addEventListener('pointerdown', e => {
            if (this.busy) {
                if (this.anim) this.anim.fast = true;
                return;
            }
            if (!this.canThrow || swipe) return;
            swipe = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
            lane.setPointerCapture?.(e.pointerId);
        });
        lane.addEventListener('pointerup', e => {
            if (swipe?.id !== e.pointerId) return;
            const start = swipe;
            swipe = null;
            const dx = e.clientX - start.x;
            const dy = start.y - e.clientY;
            const dt = Math.max(1, performance.now() - start.t);
            const read = readSwipe(dx, dy, dt);
            if (!read || !this.canThrow) return;
            if (!read.throws) {
                this.toast(SWIPE_HINT);
                return;
            }
            this.aimState.angle = read.angle;
            this.syncSliders();
            this.throwBall(read.power);
        });
        const drop = e => { if (swipe?.id === e.pointerId) swipe = null; };
        lane.addEventListener('pointercancel', drop);
        lane.addEventListener('lostpointercapture', drop);
    }

    get canThrow() {
        const v = this.view;
        return !!v && !v.over && v.current === v.seat && !this.busy && !this.controller?.awaitingResponse;
    }

    // 投球の再生や、倒れたピンを見せている間
    get busy() {
        return Boolean(this.anim || this.settle || this.queue.length);
    }

    currentPower() {
        return this.holding ? triangle((performance.now() - this.holding.start) / 1000) : this.lastPower;
    }

    setGauge(power) {
        $('gauge-fill').style.width = `${Math.round(power * 100)}%`;
        $('gauge').setAttribute('aria-valuenow', String(Math.round(power * 100)));
    }

    throwBall(power) {
        if (!this.canThrow) return;
        const params = normalizeParams({ ...this.aimState, power });
        this.lastPower = params.power;
        this.clearHintMarks();
        this.controller.send({ type: 'throw', ...params });
    }

    // スライダーの位置を、狙いの値に合わせる
    syncSliders() {
        $('ctl-x').value = String(Math.round((this.aimState.x / X_RANGE) * 100));
        $('ctl-angle').value = String(Math.round((this.aimState.angle / ANGLE_RANGE) * 100));
        $('ctl-hook').value = String(Math.round(this.aimState.hook * 100));
        this.updateAim();
    }

    // 狙いの線（ボールの道筋）を作り直す
    updateAim() {
        const { x, angle, hook } = this.aimState;
        this.aimPath = ballPath({ params: { x, angle, power: this.lastPower, hook }, every: 0.5 }).points;
        this.invalidate();
    }

    clearHintMarks() {
        if (!this.hint) return;
        this.hint = null;
        $('gauge-mark').hidden = true;
        for (const id of ['ctl-x', 'ctl-angle', 'ctl-hook']) $(id).classList.remove('recommended');
        $('gauge').classList.remove('recommended');
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.controller?.stop();
        this.controller = null;
        this.resultTimer?.();
        this.resultTimer = null;
        this.stopLoop();
        this.resetPlayback();
        this.renderSettings();
        $('resume').hidden = !peekSavedGame();
        $('start').className = $('resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('online-button').hidden = !this.online.available;
        $('screen-game').hidden = true;
        $('screen-title').hidden = false;
    }

    renderSettings() {
        document.querySelectorAll('#mode button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === this.settings.mode)));
        const best = loadBest(this.settings.mode);
        $('best').hidden = !best;
        $('best').textContent = best ? `ひとりで遊んだときのベスト：${best}点` : '';
        document.querySelectorAll('#players button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === this.settings.count)));
        document.querySelectorAll('#level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
        // CPU の強さは、CPU がいるときだけ
        $('level').closest('.setup-row').hidden = this.settings.count === 1;
    }

    startNew() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level, mode } = this.settings;
        clearSavedGame();
        const players = [{ name: currentUser() || 'あなた' }];
        for (let i = 1; i < count; i++) players.push({ name: `CPU${i}`, isCPU: true });
        this.start({ players, options: { mode }, level });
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
            onError: (message) => this.onControllerError(message)
        });
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    onControllerUpdate() {
        const previous = this.view;
        this.render();
        this.playUpdateSound(previous);
    }

    onControllerError(message) {
        music.play('error');
        this.toast(message);
    }

    resetPlayback() {
        this.queue = [];
        this.anim = null;
        this.settle = null;
        this.camT = 0;
        this.shakeLeft = 0;
        this.holding = null;
        $('throw')?.classList.remove('holding');
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        const view = controller.getView();
        this.view = null;
        this.resultShown = view.over;
        this.newBest = false; // この対局で、ひとりのベストを更新したか
        this.lastSeq = view.eventSeq;
        this.hint = null;
        this.log = [];
        this.resetPlayback();
        $('callout').classList.remove('show');
        $('screen-title').hidden = true;
        $('screen-game').hidden = false;
        this.syncSliders();
        this.resize();
        this.render({ still: true });
        this.showEndButtons(view.over);
        this.startLoop();
    }

    // ---- 描画 ----

    resize() {
        const stage = $('stage');
        const w = Math.max(1, Math.round(stage.clientWidth));
        const h = Math.max(1, Math.round(stage.clientHeight));
        const dpr = Math.min(3, window.devicePixelRatio || 1);
        this.size = { w, h, dpr };
        this.canvas.width = Math.round(w * dpr);
        this.canvas.height = Math.round(h * dpr);
        this.invalidate();
    }

    invalidate() {
        this.dirty = true;
    }

    startLoop() {
        if (this.rafId) return;
        this.last = 0;
        const tick = (now) => {
            this.rafId = requestAnimationFrame(tick);
            this.frame(now);
        };
        this.rafId = requestAnimationFrame(tick);
    }

    stopLoop() {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
    }

    // 1 回の描画：時間を進め（再生は固定の刻み）、必要なら描く
    frame(now) {
        const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
        this.last = now;
        if (!this.view) return;
        let drawn = this.dirty;
        // ゲージ
        if (this.holding) {
            this.setGauge(triangle((performance.now() - this.holding.start) / 1000));
            drawn = true;
        }
        if (this.anim) {
            this.advanceAnim(dt);
            drawn = true;
        } else if (this.settle) {
            this.settle.left -= dt;
            if (this.settle.left <= 0) this.endSettle();
            drawn = true;
        }
        // カメラ：再生中はボールを追ってピンへ寄り、終わったらレーン全体へ戻る
        const target = this.anim ? cameraTarget(this.anim.ballY ?? 0) : this.settle ? 1 : 0;
        if (Math.abs(this.camT - target) > 0.0005) {
            this.camT = Motion.speedScale() === 0 ? target : this.camT + (target - this.camT) * (1 - Math.exp(-dt * 5));
            drawn = true;
        }
        if (this.shakeLeft > 0) {
            this.shakeLeft = Math.max(0, this.shakeLeft - dt);
            drawn = true;
        }
        if (drawn) this.draw();
        this.dirty = false;
    }

    // 再生を、固定の刻みで進める
    advanceAnim(dt) {
        const a = this.anim;
        a.acc += dt * (a.fast ? FAST : PLAYBACK);
        let steps = 0;
        while (a.acc >= DT && steps < MAX_STEPS_PER_FRAME) {
            a.acc -= DT;
            a.k++;
            steps++;
        }
        if (steps === MAX_STEPS_PER_FRAME) a.acc = 0;
        const last = a.frames.length - 1;
        if (a.k >= last) {
            this.finishAnim();
            return;
        }
        const scene = sceneFromFrames(a.frames, a.k + a.acc / DT);
        a.ballY = scene.ball.y;
        // ピンが倒れたら音を鳴らす（鳴らしすぎない）
        const downNow = scene.pins.filter(p => p.state === LYING || p.state === GONE).length;
        if (downNow > a.downSeen && a.k - a.lastHit > 5) {
            music.play('place', { volume: clamp(0.35 + downNow * 0.06, 0.3, 0.9) });
            a.lastHit = a.k;
        }
        a.downSeen = Math.max(a.downSeen, downNow);
    }

    draw() {
        const { w, h, dpr } = this.size;
        const ctx = this.ctx;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const shake = this.shakeLeft > 0 && Motion.speedScale() > 0
            ? { x: Math.sin(this.shakeLeft * 90) * 5 * (this.shakeLeft / SHAKE_SECONDS), y: Math.cos(this.shakeLeft * 70) * 3 * (this.shakeLeft / SHAKE_SECONDS) }
            : null;
        let scene;
        if (this.anim) {
            const a = this.anim;
            const frames = sceneFromFrames(a.frames, a.k + a.acc / DT);
            scene = { t: this.camT, ball: frames.ball, pins: frames.pins, shake };
        } else if (this.settle) {
            scene = { t: this.camT, ball: null, pins: this.settle.pins, shake };
        } else {
            const v = this.view;
            const aiming = this.canThrow;
            scene = {
                t: this.camT,
                ball: v && !v.over && (aiming || v.current !== v.seat) ? { x: aiming ? this.aimState.x : 0, y: 0, gone: !aiming } : null,
                pins: pinsFromMask(v?.standing ?? 1023, v?.wood, kindOf(v?.mode)),
                aim: aiming ? { path: this.aimPath, ghost: this.hint?.path ?? null } : null,
                shake
            };
        }
        drawScene(ctx, w, h, { ...scene, candle: this.view?.mode === 'candlepin' });
    }

    render({ still = false } = {}) {
        const view = this.controller.getView();
        this.view = view;
        if (!view.over) this.showEndButtons(false);
        if (this.hint && this.hint.seq !== view.eventSeq) this.clearHintMarks();
        this.collectLog(view);
        // 最後の投球を見せ終わる前にホームに戻っても残るように、終わった時点で記録する
        if (view.over && !this.resultShown) this.recordLocalResult(view);
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = view.eventSeq;
        if (!still) {
            for (const e of fresh) if (e.type === 'throw') this.queue.push(e);
        }
        this.refresh();
        this.pump();
        this.invalidate();
        if (view.over && !this.resultShown) this.maybeShowResult();
    }

    // 再生待ちの投球があれば、次を始める。なければ（終わっていれば）結果の準備
    pump() {
        if (this.anim || this.settle) return;
        const next = this.queue.shift();
        if (next) {
            // たまりすぎたときは、動きを飛ばして結果だけ出す
            if (this.queue.length >= BACKLOG) this.skipTo(next);
            else this.startAnim(next);
            return;
        }
        this.refresh();
        this.maybeShowResult();
    }

    startAnim(event) {
        const record = replayThrow(event);
        const frames = record.frames;
        this.anim = { event, frames, k: 0, acc: 0, fast: false, downSeen: 0, lastHit: -99, ballY: 0, record };
        Motion.hold(Math.round((frames.length * DT / PLAYBACK + SETTLE_SECONDS) * 1000) + 500);
        music.play('dice');
        this.setRack(event.standing);
        $('callout').classList.remove('show');
        this.refreshTurn();
    }

    // 動きを再生せず、結果だけ出す
    skipTo(event) {
        const record = replayThrow(event);
        this.anim = { event, frames: record.frames, k: record.frames.length - 1, acc: 0, fast: true, downSeen: 99, lastHit: 0, ballY: LANE_L, record };
        this.finishAnim();
    }

    // 再生が終わった：最後の姿を、サーバーの結果に合わせて、倒れたピンを少し見せる
    finishAnim() {
        const a = this.anim;
        this.anim = null;
        const { event, frames } = a;
        const last = sceneFromFrames(frames, frames.length - 1);
        let mismatch = false;
        const pins = last.pins.map((pin, i) => {
            // 前の投球で残ったピン（wood）は、そのまま描く
            if (!(event.standing & (1 << i))) return event.wood?.some(w => w[0] === i) ? pin : { ...pin, state: ABSENT };
            const down = Boolean(event.down & (1 << i));
            const fallen = pin.state === LYING || pin.state === GONE;
            if (down === fallen) return pin;
            mismatch = true;
            return down
                ? { ...pin, state: LYING, angle: 0 }
                : { x: layoutOf(event.kind)[i].x, y: layoutOf(event.kind)[i].y, state: STAND, angle: 0 };
        });
        if (mismatch) this.mismatch++;
        this.settle = { event, pins, left: a.fast && this.queue.length >= BACKLOG - 1 ? 0.05 : SETTLE_SECONDS };
        this.setRack(event.standing & ~event.down);
        this.announce(event);
        this.refreshTurn();
        this.invalidate();
    }

    endSettle() {
        this.settle = null;
        this.pump();
        if (!this.busy) this.refresh();
        this.invalidate();
    }

    nameOf(seat) {
        return seat === this.view.seat ? (currentUser() || 'あなた') : this.view.players[seat].name;
    }

    // 得点表・手番・操作を、今のビューに合わせる（再生が終わっているときだけ）
    refresh() {
        const v = this.view;
        if (!v) return;
        $('hint').disabled = !this.canThrow;
        $('hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        this.renderScore();
        this.refreshTurn();
        const can = this.canThrow;
        // 観戦している人には、操作の欄を見せない（レーンの大きさが変わらないように、場所は空けておく）
        $('controls').style.visibility = v.seat === null ? 'hidden' : '';
        $('controls').classList.toggle('waiting', !can);
        $('throw').disabled = !can;
        for (const id of ['ctl-x', 'ctl-angle', 'ctl-hook']) $(id).disabled = !can;
        if (!this.busy) this.setRack(v.standing);
        if (can) this.updateAim();
    }

    renderScore() {
        const v = this.view;
        if (this.busy) return; // 投げている間は、前の得点のまま（終わってから更新する）
        $('score').innerHTML = scoreTableHtml(v.players, {
            current: v.over ? null : v.current, frame: v.frame, seat: v.seat, winners: v.over ? v.winners : [],
            nameOf: (p, id) => this.nameOf(id), three: v.mode === 'candlepin', two: v.mode === 'ninepin'
        });
    }

    refreshTurn() {
        const v = this.view;
        if (!v) return;
        let text;
        if (this.busy) text = this.anim ? '投げた…' : '…';
        else if (v.over && v.players.length === 1) text = `${v.players[0].total}点`;
        else if (v.over) text = v.winners.length === 1 ? (v.winners[0] === v.seat ? 'あなたの勝ち' : `${this.nameOf(v.winners[0])}の勝ち`)
            : v.winners.length === v.players.length ? '引き分け' : v.winners.includes(v.seat) ? '同点で1位' : `${v.winners.map(s => this.nameOf(s)).join('・')}の勝ち`;
        else if (v.current === v.seat) text = v.mode === 'pattern' ? `あなたの番：${v.frame + 1}投目` : `あなたの番：${v.frame + 1}フレーム ${v.roll + 1}投目`;
        else text = `${this.nameOf(v.current)}の番（${v.frame + 1}${v.mode === 'pattern' ? '投目' : 'フレーム'}）`;
        $('turn-info').textContent = text;
    }

    // 立っているピン（●）と倒れたピン（○）の小さな図
    setRack(mask) {
        const up = listOf(mask);
        const nine = this.view?.mode === 'ninepin';
        const layout = layoutOf(kindOf(this.view?.mode));
        const circles = layout.map((spot, i) => {
            const row = i < 1 ? 0 : i < 3 ? 1 : i < 6 ? 2 : 3;
            const col = i - (row * (row + 1)) / 2;
            const cx = nine ? 26 + spot.x * 42 : 26 + (col - row / 2) * 13;
            const cy = nine ? 37 - (spot.y - LANE_L) * 36 : 36 - row * 10;
            return `<circle class="${up[i] ? 'up' : 'down'}${nine && i === RED_PIN ? ' red' : ''}" cx="${cx}" cy="${cy}" r="${nine ? 3.8 : 4.4}"/>`;
        }).join('');
        const remaining = up.slice(0, layout.length).filter(Boolean).length;
        $('rack').innerHTML = `<svg viewBox="0 0 52 42" aria-hidden="true">${circles}</svg><span>残り${remaining}本</span>`;
    }

    // 投げた結果を、レーンの上に大きく出す
    announce(event) {
        const v = this.view;
        const mine = event.seat === v.seat;
        const who = this.nameOf(event.seat);
        let text;
        let kind = mine ? 'good' : 'info';
        if (event.ringer) text = `${mine ? '' : `${who}が`}${event.ringer === 12 ? '赤だけ残し！12点' : '9本全部！'}`;
        else if (event.clear && !event.strike) text = mine ? '全部倒した！' : `${who}が全部倒した`;
        else if (event.strike) text = mine ? 'ストライク！' : `${who}がストライク`;
        else if (event.spare) text = mine ? 'スペア！' : `${who}がスペア`;
        else if (event.gutter) { text = mine ? 'ガター…' : `${who}はガター`; kind = mine ? 'bad' : 'info'; } else if (event.count === 0) { text = mine ? 'ミス…' : `${who}はミス`; kind = mine ? 'bad' : 'info'; } else { text = `${event.count}本`; kind = 'info'; }
        const callout = $('callout');
        callout.textContent = text;
        callout.className = `callout ${kind}`;
        void callout.offsetWidth; // 動きを最初からやり直す
        callout.classList.add('show');
        clearTimeout(this.calloutTimer);
        this.calloutTimer = setTimeout(() => callout.classList.remove('show'), 1700);
        if (event.strike && Motion.speedScale() > 0) this.shakeLeft = SHAKE_SECONDS;
        // 音：ストライク・スペアは得点の音、ガター・ミスは取り消しの音
        if (event.strike || event.spare || event.clear || event.ringer) music.play(mine ? 'gain' : 'notify', { delay: 0.1 });
        else if (event.gutter || event.count === 0) music.play(mine ? 'cancel' : 'notify');
    }

    // 1 回の更新に1つの音（自分の番のチャイム）。投球の音は、再生の中で鳴らす
    playUpdateSound(previous) {
        const v = this.view;
        if (!previous || v.over) return;
        const wasMine = previous.current === previous.seat;
        if (v.current === v.seat && !wasMine && !this.busy) music.play('turn');
    }

    maybeShowResult() {
        const v = this.view;
        if (!v?.over || this.resultShown || this.busy) return;
        this.resultShown = true;
        this.refresh();
        // 勝ち（ひとりのときは、終えたこと）なら勝ちの音、引き分けは知らせ、負けなら負けの音
        const won = v.seat === null || v.players.length === 1 || (v.winners.includes(v.seat) && v.winners.length === 1);
        music.play(won ? 'win' : v.winners.includes(v.seat) ? 'notify' : 'lose');
        const timer = setTimeout(() => {
            this.resultTimer = null;
            this.showResult();
        }, 900);
        this.resultTimer = () => clearTimeout(timer);
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。1台で人が交代する対戦（人が2人以上）は送らない。ひとりのときは回数だけ
    recordLocalResult(v) {
        const controller = this.controller;
        if (!controller || controller.isOnline) return;
        if (controller.game.players.length === 1) {
            const total = v.players[0].total;
            const best = loadBest(v.mode);
            // 同点は更新にしない（まだ記録がないときは、更新にする）。保存すると比べられなくなるので、覚えておく
            if (total > best || !best) this.newBest = true;
            if (total > best) saveBest(total, v.mode);
        }
        if (controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        if (this.recordedSeed === controller.game.options.seed) return;
        this.recordedSeed = controller.game.options.seed;
        const outcome = v.players.length === 1 ? null : outcomeFromWinners(v.winners, v.seat, v.players.length);
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.seed}`, outcome });
    }

    // ---- ヒント・履歴 ----

    // おすすめを示す（その手番の間だけ）：位置・角度・ひねりをスライダーに、強さをゲージの目安に出す
    showHint() {
        if (!this.canThrow) return;
        const command = this.controller.suggest();
        if (!command) return;
        const { x, angle, power, hook } = command;
        this.aimState = { x, angle, hook };
        this.lastPower = power;
        const path = ballPath({ params: { x, angle, power, hook }, every: 0.5 }).points;
        this.syncSliders();
        this.hint = { seq: this.view.eventSeq, command, path };
        for (const id of ['ctl-x', 'ctl-angle', 'ctl-hook']) $(id).classList.add('recommended');
        const mark = $('gauge-mark');
        mark.hidden = false;
        mark.style.left = `${Math.round(power * 100)}%`;
        music.play('select');
        this.toast('おすすめの位置・角度・ひねりを入れました。強さは「目安」の印あたりではなそう');
        this.invalidate();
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

    renderLog() {
        $('log').innerHTML = this.log.length
            ? this.log.map(l => `<li>${escapeHtml(l.text)}</li>`).reverse().join('')
            : '<li class="empty">まだ何も起きていません</li>';
    }

    // ---- 結果・知らせ ----

    // 終局のあと：結果を閉じたあとも開き直せるように、「結果」と「もう一度」を出す
    showEndButtons(show) {
        $('end-result').hidden = !show;
        $('end-again').hidden = !show || Boolean(this.controller?.lobby?.spectator);
    }

    showResult() {
        const v = this.view;
        if (!v?.over || $('screen-game').hidden) return;
        const solo = v.players.length === 1;
        const won = v.winners.includes(v.seat);
        const draw = v.winners.length > 1;
        const mine = v.players[v.seat ?? 0].total; // ひとりのときだけ使う
        $('result-title').textContent = solo ? `${mine}点` : draw && v.winners.length === v.players.length ? '引き分け' : won ? (draw ? '同点で1位' : 'あなたの勝ち') : `${v.winners.map(s => this.nameOf(s)).join('・')}の勝ち`;
        $('result-score').innerHTML = `<div class="score" role="table" aria-label="結果の得点表">${scoreTableHtml(v.players, { seat: v.seat, winners: v.winners, nameOf: (p, id) => this.nameOf(id), three: v.mode === 'candlepin', two: v.mode === 'ninepin' })}</div>`;
        const ranking = v.players.map((p, id) => `${this.nameOf(id)} ${p.total}点`).join('・');
        $('result-detail').textContent = solo ? (this.newBest ? 'ベスト更新！' : `ベスト ${loadBest(v.mode)}点`) : `${ranking}${draw ? '（同点）' : ''}`;
        $('again').hidden = v.seat === null;
        $('result').showModal();
        this.showEndButtons(true);
    }

    toast(message) {
        const t = $('toast');
        t.textContent = message;
        t.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
    }
}
