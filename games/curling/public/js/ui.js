/**
 * カーリングの画面
 * - シート（#sheet の Canvas。render.js）に石を描く。画面が縦長なら縦に、横長なら横に描く
 * - 自分の番：シートをドラッグして向きと強さを決め（ドラッグした向きへ飛ぶ）、カールを選んで「投げる」。
 *   投げると、自分の画面で石を実際に動かし（固定の時間刻み 1/120 秒）、動いている間は「スイープ」を押している間だけ掃く。
 *   石が止まったら、投げ方（向き・強さ・カール・掃いた区間の記録）を操作として送る。サーバーも同じ物理で結果を計算する
 * - 相手（CPU・オンラインの相手）の投げは、ビューの出来事（投げる前の石・投げ方）から同じ物理で軌道をなぞって見せ、
 *   最後はサーバーの結果の石に合わせる。「早送り」で、止まるところまですぐ進める
 * - 出来事は順番に見せる（投げ → エンドの得点 → …）。表の得点などは、見せ終わってから更新する
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import * as Motion from './motion/motion.js';
import { createSim, stepSim, isMoving, settle, sweepAt, resting, scoreEnd, STEP, MAX_STEPS, START_X, START_Y, SWEEP_BUDGET } from './physics.js';
import { ENDS, eventText, outText, normalizeMode } from './game.js';
import { normalizeLevel } from './cpu-player.js';
import { makeLayout, drawScene, spinAngle, TEAM_NAMES } from './render.js';
import { stoneIcon, titleArt } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'curling';
const SETTINGS_KEY = 'curling.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const $ = (id) => document.getElementById(id);
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 手触りを決める数値
const MAX_STEPS_PER_FRAME = 24;   // 1回の描画で進めるステップの上限（遅い端末で、動きが飛ばないように）
const PAUSE_AFTER_MS = 650;       // 石が止まってから、次へ進むまでの間
const BANNER_MS = 2400;           // エンドの得点を出している時間
const RESULT_DELAY_MS = 1000;     // 終局から、結果を出すまでの間
const SPECTATE_LAG = 2;           // 観戦で、見せていない投げがこれだけたまったら、今の盤まで飛ばす
const DRAG_START_PX = 10;         // 指の動きがこれを超えるまで、向きと強さを変えない（軽く触れただけで変えない）
const DRAG_AIM_M = 1.5;           // ドラッグの横のずれがこの長さ（m）で、向きが最大
const DRAG_POWER_M = 4;           // ドラッグの長さがこの長さ（m）で、強さが最大
const DEFAULT_POWER = 0.52;       // 強さの初めの値（ハウスの中心あたりに止まる）

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round3 = (v) => Math.round(v * 1000) / 1000;

function loadSettings(key = SETTINGS_KEY) {
    try {
        const s = loadJson(key, null);
        return { level: normalizeLevel(s?.level), mode: normalizeMode(s?.mode) };
    } catch {
        return { level: 'normal', mode: 'standard' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// 向きの文（−1〜1）
export const aimText = (aim) => (Math.abs(aim) < 0.005 ? 'まっすぐ' : `${aim > 0 ? '右' : '左'} ${Math.round(Math.abs(aim) * 100)}`);

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        // 投げ方（画面だけが持つ。「投げる」で操作として送る）
        this.aim = 0;
        this.power = DEFAULT_POWER;
        this.curl = 'in';
        this.hintTarget = null;       // ヒントの、止まる位置の見込み { x, y, seat }
        this.hintPower = 0;
        // 進行：idle・aim（自分が決めている）・flight（自分の投げを動かしている）・hold（返事待ち）・replay（相手の投げを見せている）・pause・banner
        this.phase = 'idle';
        this.sim = null;              // 動かしている最中の計算
        this.simMode = null;          // 'live'（自分の投げ）か 'replay'
        this.simShot = null;
        this.simEvent = null;
        this.cursor = { i: 0 };
        this.trail = [];              // 石の通った跡
        this.display = null;          // 止まっているときに描く石（null ならビューの石）
        this.highlight = [];          // 輪を付ける石（得点の石）
        this.queue = [];              // まだ見せていない出来事
        this.lastSeq = 0;
        this.log = [];
        this.liveId = null;           // 自分が見せた投げの石の id（返事の出来事を見せ直さない）
        this.sawOther = false;
        this.sweepHeld = false;
        this.drag = null;
        this.resultShown = false;
        this.timers = new Set();
        this.shake = 0;
        this.frame = 0;
        this.acc = 0;
        this.running = false;
        this.layout = null;
        this.lastHitSound = 0;
        this.canvas = $('sheet');
        this.ctx = this.canvas.getContext('2d');
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'カーリング',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [
                { key: 'mode', label: '遊び方', options: [{ value: 'standard', label: 'ふつう' }, { value: 'doubles', label: 'ミックスダブルス' }] },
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
        // 設定
        $('level').addEventListener('click', e => {
            const b = e.target.closest('button[data-level]');
            if (!b) return;
            this.settings.level = b.dataset.level;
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
        $('setup-choice').addEventListener('click', e => {
            const b = e.target.closest('button[data-power]');
            if (!b || this.phase !== 'choose') return;
            this.phase = 'idle';
            music.play('select');
            this.controller.send({ type: 'setup', power: b.dataset.power });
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
        // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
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
        // 結果を閉じて盤を見たあとの戻り口
        $('result-open').addEventListener('click', () => this.showResult());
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
        // 投げ方
        $('curl').addEventListener('click', e => {
            const b = e.target.closest('button[data-curl]');
            if (!b || this.phase !== 'aim') return;
            this.curl = b.dataset.curl;
            this.hintTarget = null;
            music.play('select');
            this.renderControls();
        });
        $('throw').addEventListener('click', () => this.throwNow());
        $('skip').addEventListener('click', () => this.skip());
        // スイープ：押している間だけ
        const sweep = $('sweep');
        sweep.addEventListener('pointerdown', e => {
            e.preventDefault();
            sweep.setPointerCapture?.(e.pointerId);
            this.holdSweep(e.pointerId);
        });
        const release = (e) => this.releaseSweep(e.pointerId);
        sweep.addEventListener('pointerup', release);
        sweep.addEventListener('pointercancel', release);
        sweep.addEventListener('lostpointercapture', release);
        // シートのドラッグ：自分の番は向きと強さ、石が動いている間は、押している間スイープ
        const sheet = this.canvas;
        sheet.addEventListener('pointerdown', e => this.onPointerDown(e));
        sheet.addEventListener('pointermove', e => this.onPointerMove(e));
        sheet.addEventListener('pointerup', e => this.onPointerUp(e));
        sheet.addEventListener('pointercancel', e => this.onPointerUp(e));
        // 長押しのメニューを出さない
        document.addEventListener('contextmenu', e => e.preventDefault());
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.controller?.stop();
        this.controller = null;
        this.stopLoop();
        this.clearTimers();
        this.sim = null;
        this.queue = [];
        this.phase = 'idle';
        this.renderSettings();
        $('resume').hidden = !peekSavedGame();
        $('start').className = $('resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('online-button').hidden = !this.online.available;
        $('screen-game').hidden = true;
        $('screen-title').hidden = false;
    }

    renderSettings() {
        document.querySelectorAll('#mode button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === this.settings.mode)));
        document.querySelectorAll('#level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
    }

    startNew() {
        saveStartSettings(START_KEY, this.settings);
        clearSavedGame();
        this.start({ players: [{ name: currentUser() || 'あなた' }, { name: 'CPU', isCPU: true }], options: { mode: this.settings.mode }, level: this.settings.level });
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

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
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
        this.liveId = null;
        this.display = null;
        this.highlight = [];
        this.trail = [];
        this.hintTarget = null;
        this.aim = 0;
        this.power = DEFAULT_POWER;
        this.curl = 'in';
        this.sawOther = false;
        this.sweepHeld = false;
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
        // 最後の投げを見せ終わる前にホームに戻っても残るように、終わった時点で記録する
        if (view.over && !this.resultShown) this.recordLocalResult(view);
        this.queue.push(...fresh);
        this.releaseLostThrow(fresh);
        if (this.lagging(view)) this.catchUp();
        else this.pump();
    }

    // 観戦の人は投げる番がなく、再生が追いつかないことがある（終局のあとは、1投も待たせない）
    lagging(view) {
        if (view.seat !== null || !this.busy()) return false;
        const waiting = this.queue.filter(e => e.type === 'throw').length;
        return waiting >= (view.over ? 1 : SPECTATE_LAG);
    }

    // 途中の再生をやめて、今の盤（終局なら結果）まで進む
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
        // 投げを送れなかった（断られた）ときは、見せていた石を戻して、決め直せるようにする
        if (this.phase === 'hold') this.recoverFromHold();
        // 置き石の形を送れなかったときは、もう一度選べるようにする
        else if (this.view?.choosing && this.phase === 'idle') this.settled();
    }

    // ---- 見せる順番（出来事の列） ----

    busy() {
        return this.phase === 'flight' || this.phase === 'replay' || this.phase === 'pause' || this.phase === 'banner';
    }

    // つなぎ直しで投げる操作が失われると、出来事が来ないまま待ち続けるので、投げられる状態に戻す
    releaseLostThrow(fresh) {
        if (this.phase !== 'hold' || fresh.length || !this.controller.isOnline || this.controller.awaitingResponse) return;
        this.liveId = null;
        this.display = null;
        this.trail = [];
        this.phase = 'idle';
    }

    // 見せていない出来事を、順に1つずつ見せる。全部見せ終わったら、今の状態に合わせる
    pump() {
        if (!this.view || this.busy()) return;
        while (this.queue.length) {
            const e = this.queue.shift();
            if (e.type === 'throw') {
                if (this.liveId !== null && e.id === this.liveId) { // 自分が見せた投げ：もう見せない
                    this.liveId = null;
                    this.phase = 'idle';
                    // 手元では外へ出たまま見せていたので、元に戻したわけを知らせる
                    if (e.outs.some(o => o.reason === 'protect')) this.toast(outText('protect'));
                    continue;
                }
                this.startReplay(e);
                return;
            }
            if (e.type === 'end') {
                this.showEndBanner(e);
                return;
            }
        }
        if (this.phase === 'hold') return; // 自分の投げの返事を待っている
        this.settled();
    }

    // 見せ終わった：ビューの石に合わせ、表を更新し、自分の番なら決められるようにする
    settled() {
        const v = this.view;
        if (!v) return;
        if (this.phase === 'aim' && v.current === v.seat && !v.over) {
            this.renderControls();
            return;
        }
        const waiting = this.phase === 'choose' && v.choosing && v.current === v.seat;
        this.phase = 'idle';
        this.display = null;
        this.highlight = [];
        this.trail = [];
        this.renderBoard();
        if (waiting) {
            this.phase = 'choose';
            this.refresh();
            return;
        }
        if (v.over) {
            this.refresh();
            this.finishGame();
            return;
        }
        if (v.current === v.seat) {
            this.phase = v.choosing ? 'choose' : 'aim';
            this.hintTarget = null;
            if (this.sawOther) music.play('turn');
        }
        this.sawOther = false;
        this.refresh();
    }

    recoverFromHold() {
        this.liveId = null;
        this.display = null;
        this.phase = 'idle';
        this.trail = [];
        this.settled();
    }

    // ---- 石を動かす ----

    get myTurn() {
        const v = this.view;
        return !!v && !v.over && v.current === v.seat;
    }

    // 「投げる」：自分の画面で石を実際に動かし始める
    throwNow() {
        if (this.phase !== 'aim' || !this.myTurn) return;
        const v = this.view;
        // 操作に載る値（4桁に丸める）で動かす。サーバーも同じ値で計算するので、結果が一致する
        const shot = { aim: Math.round(this.aim * 10000) / 10000, power: Math.round(this.power * 10000) / 10000, curl: this.curl, sweeps: [] };
        this.simShot = shot;
        this.simMode = 'live';
        this.cursor = { i: 0 };
        this.sim = createSim(v.stones, shot, v.seat, v.nextId);
        this.trail = [[START_X, START_Y]];
        this.acc = 0;
        this.sweepHeld = false;
        this.hintTarget = null;
        this.phase = 'flight';
        music.play('place');
        this.refresh();
    }

    startReplay(e) {
        this.phase = 'replay';
        this.simMode = 'replay';
        this.simEvent = e;
        this.simShot = e.shot;
        this.cursor = { i: 0 };
        this.sim = createSim(e.before, e.shot, e.seat, e.id);
        this.trail = [[START_X, START_Y]];
        this.acc = 0;
        this.display = null;
        this.hintTarget = null;
        if (e.seat !== this.view.seat) {
            music.play('notify');
            this.sawOther = true;
        } else {
            music.play('place');
        }
        this.refresh();
    }

    // 1ステップ進める
    advance() {
        const sim = this.sim;
        const want = this.simMode === 'live' ? this.sweepHeld : sweepAt(this.simShot.sweeps, sim.step, this.cursor);
        stepSim(sim, want);
        if (sim.step % 6 === 0) this.trail.push([sim.thrown.x, sim.thrown.y]);
        if (sim.hits.length) this.onHit(sim.impact);
        if (!isMoving(sim) || sim.step >= MAX_STEPS) this.finishSim();
    }

    // 石どうしがぶつかった：強いときは音と、画面の揺れ（「視差効果を減らす」なら揺らさない）
    onHit(impact) {
        const now = performance.now();
        if (now - this.lastHitSound > 160) {
            this.lastHitSound = now;
            music.play(impact > 0.8 ? 'capture' : 'place');
        }
        if (!Motion.prefersReducedMotion()) this.shake = Math.max(this.shake, Math.min(5, impact * 2.4));
    }

    // 石が全部止まった
    finishSim() {
        const sim = this.sim;
        settle(sim);
        const thrownOut = sim.thrown.out;
        const final = resting(sim);
        const mode = this.simMode;
        const event = this.simEvent;
        const shot = this.simShot;
        this.sim = null;
        if (thrownOut) this.toast(`${outText(thrownOut)}`);
        else if (event?.outs.some(o => o.reason === 'protect')) this.toast(outText('protect'));
        if (mode === 'live') {
            // 自分の投げ：見せた結果の石を残し、投げ方（掃いた区間つき）を操作として送る
            this.display = final;
            this.liveId = sim.thrown.id;
            this.phase = 'hold';
            const ok = this.controller.send({ type: 'throw', aim: shot.aim, power: shot.power, curl: shot.curl, sweeps: sim.sweeps });
            if (!ok && this.phase === 'hold' && this.liveId === sim.thrown.id) this.recoverFromHold();
            else this.refresh();
            return;
        }
        // 相手の投げ：サーバーの結果の石に合わせる
        this.display = event.after;
        this.phase = 'pause';
        this.refresh();
        this.after(PAUSE_AFTER_MS, () => {
            this.phase = 'idle';
            this.trail = [];
            this.pump();
        });
    }

    // 「早送り」：止まるところまで、すぐ進める
    skip() {
        let guard = 0;
        while (this.sim && guard++ <= MAX_STEPS + 10) this.advance();
    }

    // エンドが終わった：得点を出す（数えた石に輪を付ける）
    showEndBanner(e) {
        this.phase = 'banner';
        this.display = e.stones;
        this.highlight = scoreEnd(e.stones).ids;
        const v = this.view;
        const who = e.seat === null ? '' : this.nameOf(e.seat);
        this.announce(e.seat === null ? `第${e.end + 1}エンド：得点なし` : `第${e.end + 1}エンド：${who}が${e.points}点`, e.seat === null ? 'blank' : 'score');
        if (e.seat !== null) music.play(e.seat === v.seat ? 'gain' : 'pay');
        this.refresh();
        this.after(BANNER_MS, () => {
            this.phase = 'idle';
            this.highlight = [];
            this.display = null;
            this.trail = [];
            this.pump();
        });
    }

    // ---- 入力 ----

    // 掃くのは、押している指が全部離れるまで
    holdSweep(id) {
        (this.sweepers ??= new Set()).add(id);
        this.sweepHeld = true;
    }

    releaseSweep(id) {
        this.sweepers?.delete(id);
        if (!this.sweepers?.size) this.sweepHeld = false;
    }

    onPointerDown(e) {
        if (this.phase === 'aim') {
            if (this.drag) return;   // 引いている間の2本目の指は数えない
            this.drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
            this.canvas.setPointerCapture?.(e.pointerId);
        } else if (this.phase === 'flight') {
            this.drag = { id: e.pointerId, sweep: true };
            this.canvas.setPointerCapture?.(e.pointerId);
            this.holdSweep(e.pointerId);
        }
    }

    onPointerMove(e) {
        if (!this.drag || e.pointerId !== this.drag.id || this.drag.sweep || this.phase !== 'aim' || !this.layout) return;
        const dx = e.clientX - this.drag.x;
        const dy = e.clientY - this.drag.y;
        if (!this.drag.moved && Math.hypot(dx, dy) <= DRAG_START_PX) return;
        this.drag.moved = true;
        // ドラッグの量を、シートの（横, 奥行き）メートルに直す。ドラッグした向きへ狙う
        const [lat, long] = this.layout.unit(dx, dy);
        this.aim = round3(clamp(lat / DRAG_AIM_M, -1, 1));
        this.power = round3(clamp(Math.sqrt(lat * lat + long * long) / DRAG_POWER_M, 0, 1));
        this.hintTarget = null;
        this.renderControls();
    }

    onPointerUp(e) {
        this.releaseSweep(e.pointerId);
        if (this.drag && e.pointerId === this.drag.id) this.drag = null;
    }

    // ヒント：狙う位置と強さの目安（おすすめの向き・強さ・カールをセットして、止まる見込みの位置を出す）
    showHint() {
        if (this.phase !== 'aim' || !this.myTurn || this.controller?.isOnline) return;
        const command = this.controller.suggest();
        if (!command || command.type !== 'throw') return;
        this.aim = command.aim;
        this.power = command.power;
        this.curl = command.curl;
        this.hintPower = command.power;
        this.hintTarget = command.target ? { x: command.target.x, y: command.target.y, seat: this.view.seat } : null;
        music.play('select');
        this.toast(`ヒント：向き ${aimText(command.aim)}・強さ ${Math.round(command.power * 100)}（点線の石が止まる見込み）`);
        this.renderControls();
    }

    // ---- 描画 ----

    resize() {
        const stage = $('stage');
        const r = stage.getBoundingClientRect();
        const w = Math.max(50, Math.floor(r.width));
        const h = Math.max(50, Math.floor(r.height));
        const dpr = window.devicePixelRatio || 1;
        this.canvas.width = Math.round(w * dpr);
        this.canvas.height = Math.round(h * dpr);
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.layout = makeLayout(w, h);
        this.drawnKey = null;   // 大きさを変えると消えるので、描き直す
        this.draw(performance.now());
    }

    startLoop() {
        if (this.running) return;
        this.running = true;
        this.last = performance.now();
        requestAnimationFrame(t => this.loop(t));
    }

    stopLoop() {
        this.running = false;
    }

    // 描画のたびに、決まった長さ（STEP）ずつ石を進める（描画の速さには依存しない）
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
        this.frame++;
        this.draw(now);
        requestAnimationFrame(t => this.loop(t));
    }

    draw(now) {
        const L = this.layout;
        if (!L || !this.view || $('screen-game').hidden) return;
        const sim = this.sim;
        let stones;
        if (sim) {
            stones = sim.stones.filter(s => !s.out).map(s => ({
                id: s.id, seat: s.seat, x: s.x, y: s.y,
                angle: s === sim.thrown ? spinAngle(sim.step, this.simShot.curl) : 0
            }));
        } else {
            stones = this.display ?? this.view.stones;
        }
        const aiming = this.phase === 'aim';
        let shake = null;
        if (this.shake > 0.2) {
            shake = [Math.sin(now * 0.09) * this.shake, Math.cos(now * 0.11) * this.shake];
            this.shake *= 0.88;
        } else {
            this.shake = 0;
        }
        const scene = {
            stones,
            aim: aiming ? { aim: this.aim, power: this.power, curl: this.curl, seat: this.view.seat } : null,
            ghost: aiming ? this.view.seat : null,
            hintTarget: aiming ? this.hintTarget : null,
            trail: this.trail,
            sweeping: !!sim?.sweeping,
            sweepStone: sim?.thrown,
            frame: this.frame,
            shake,
            highlight: this.highlight
        };
        // 石が動いていない間は、描くものが変わったときだけ描き直す（frame は、掃く動きにしか使わない）
        const key = sim || shake ? null : JSON.stringify({ ...scene, frame: 0 });
        if (key === null || key !== this.drawnKey) drawScene(this.ctx, L, scene);
        this.drawnKey = key;
        // スイープの残り
        const left = sim && this.simMode === 'live' ? 1 - sim.sweepUsed / SWEEP_BUDGET : 1;
        const width = `${Math.round(left * 100)}%`;
        $('sweep').classList.toggle('on', this.sweepHeld && !!sim);
        const fill = $('sweep-fill');
        if (fill.style.width !== width) fill.style.width = width;
    }

    nameOf(seat) {
        return seat === this.view.seat ? (currentUser() || 'あなた') : this.view.players[seat].name;
    }

    refresh() {
        this.renderStatus();
        this.renderControls();
    }

    // 点の表（エンドごとの得点と合計）。H はそのエンドのハンマー
    boardHtml(v) {
        const cols = Math.max(ENDS, v.over ? v.scores.length : v.end + 1);
        const head = Array.from({ length: cols }, (_, i) => `<th scope="col"${!v.over && i === v.end ? ' class="now"' : ''}>${i + 1}</th>`).join('');
        const rows = [0, 1].map(seat => {
            const p = v.players[seat];
            const cells = Array.from({ length: cols }, (_, i) => {
                if (i < v.scores.length) return `<td>${v.scores[i][seat]}</td>`;
                return !v.over && i === v.end ? `<td class="now">${p.stonesLeft}</td>` : '<td></td>';
            }).join('');
            const hammer = !v.over && v.hammer === seat ? '<span class="hm" title="ハンマー（最後に投げる）">H</span>' : '';
            const active = !v.over && v.current === seat ? ' active' : '';
            return `<tr class="team t${seat}${active}"><th scope="row">${stoneIcon(seat, 16)}${hammer}<span class="nm">${escapeHtml(this.nameOf(seat))}</span></th>${cells}<td class="total">${p.total}</td></tr>`;
        }).join('');
        return `<table class="board"><thead><tr><th></th>${head}<th scope="col">計</th></tr></thead><tbody>${rows}</tbody></table>`;
    }

    renderBoard() {
        if (this.view) $('scoreboard').innerHTML = this.boardHtml(this.view);
    }

    renderStatus() {
        const v = this.view;
        if (!v) return;
        $('turn-info').textContent = v.over ? '終了' : v.end >= v.ends ? `延長 第${v.end + 1}エンド` : `第${v.end + 1}エンド / ${v.ends}`;
        let text;
        if (v.over) text = v.winner === null ? '引き分け' : v.winner === v.seat ? 'あなたの勝ち' : `${this.nameOf(v.winner)}の勝ち`;
        else if (this.phase === 'flight') text = '石が動いています。「スイープ」を押している間、掃きます';
        else if (this.phase === 'replay') text = `${this.nameOf(this.simEvent.seat)}の投げ`;
        else if (this.phase === 'banner') text = 'エンド終了';
        else if (this.phase === 'choose') text = 'あなたは後攻です。置き石の形を選んでください';
        else if (v.choosing && this.phase === 'idle') text = `${this.nameOf(v.current)}が置き石の形を選んでいます`;
        else if (this.phase === 'aim') text = `あなたの番（${TEAM_NAMES[v.seat]}・残り${v.players[v.seat].stonesLeft}個）：シートをドラッグして決め、「投げる」`;
        else text = `${v.current === null ? '' : this.nameOf(v.current)}の番です`;
        $('status').textContent = text;
        // 終局のあとは、結果を閉じて盤を見ても開き直せる
        $('result-open').hidden = !this.view?.over;
    }

    renderControls() {
        const aiming = this.phase === 'aim';
        const flight = this.phase === 'flight';
        // 観戦している人には、操作の欄を見せない（「早送り」は、投げの再生に使えるので残る）
        $('controls').style.visibility = this.view?.seat === null ? 'hidden' : '';
        const choosing = this.phase === 'choose';
        $('controls').classList.toggle('choosing', choosing);
        $('setup-choice').hidden = !choosing;
        $('throw').disabled = !aiming;
        $('sweep').disabled = !flight;
        $('skip').style.visibility = flight || this.phase === 'replay' ? 'visible' : 'hidden'; // 場所を空けておく（操作の列が動かないように）
        document.querySelectorAll('#curl button').forEach(b => {
            b.setAttribute('aria-checked', String(b.dataset.curl === this.curl));
            b.disabled = !aiming;
        });
        $('hint').disabled = !aiming;
        $('hint').hidden = Boolean(this.controller?.isOnline) || this.view?.over; // ヒントはローカル対戦だけ
        $('aim-text').textContent = aimText(this.aim);
        $('power-fill').style.width = `${Math.round(this.power * 100)}%`;
        $('power-text').textContent = String(Math.round(this.power * 100));
        const mark = $('power-hint');
        mark.hidden = !(aiming && this.hintTarget);
        if (!mark.hidden) mark.style.left = `${Math.round(this.hintPower * 100)}%`;
    }

    // ---- 履歴・結果・知らせ ----

    collectLog(events) {
        for (const e of events) {
            const names = this.view.players.map((_, seat) => this.nameOf(seat));
            const text = eventText(e, names);
            if (text) this.log.push({ seq: e.seq, text });
        }
    }

    renderLog() {
        $('log').innerHTML = this.log.length
            ? this.log.map(l => `<li>${escapeHtml(l.text)}</li>`).reverse().join('')
            : '<li class="empty">まだ何も起きていません</li>';
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。1台で人が交代する対戦（人が2人以上）は送らない
    recordLocalResult(v) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        if (this.recordedSeed === controller.game.options.seed) return;
        this.recordedSeed = controller.game.options.seed;
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.seed}`, outcome: outcomeFromWinners(v.winners, v.seat, v.players.length) });
    }

    // 終局：音のあと、少し置いて結果を出す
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
        $('result-title').textContent = v.winner === null ? '引き分け' : v.winner === v.seat ? 'あなたの勝ち' : `${this.nameOf(v.winner)}の勝ち`;
        $('result-board').innerHTML = this.boardHtml(v);
        $('result-detail').textContent = `合計：${this.nameOf(0)} ${v.players[0].total} 対 ${this.nameOf(1)} ${v.players[1].total}`;
        $('again').hidden = v.seat === null;
        $('result').showModal();
    }

    // 石の上に出す大きな知らせ
    announce(text, kind = '') {
        const c = $('callout');
        c.textContent = text;
        c.className = `callout ${kind}`;
        void c.offsetWidth; // アニメーションをやり直す
        c.classList.add('show');
        // 「動きを減らす」ではアニメーションで消えないので、同じ時間で外す
        clearTimeout(this.calloutTimer);
        this.calloutTimer = setTimeout(() => c.classList.remove('show'), 2200);
    }

    toast(message) {
        const t = $('toast');
        t.textContent = message;
        t.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
    }

    // ---- 道具 ----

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
