/**
 * 画面（タイトル・ゲーム・結果・遊び方）
 * 台は canvas に描く（render.js）。毎フレーム、コントローラーを進めて（controller.advance）描く
 * 操作：台の上のドラッグ（マウスは動かすだけ）で、マレットの目標位置を決める。動けるのは自分の半分だけ（ルール側で収める）
 * 1人（CPU）・2人で1台（上下で向かい合う。画面の上半分と下半分で、それぞれの指）・オンライン（NetplayLobby）
 */

import { createGame } from './game.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import { POINTS, DEFAULT_POINTS, normalizePoints, normalizePucks, FP, FPS, STALL_FRAMES, SERVE_FRAMES } from './table.js';
import { LocalController, OnlinePredictor } from './game-controller.js';
import { makeView, drawGame, stillKey, COLORS } from './render.js';
import { renderHelpPictures } from './help-pictures.js';
import { titleArt } from './art.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import { loadJson, saveJson, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { createSeed } from './random.js';
import { initVibrate, vibrate, MISS } from './vibrate.js';

initVibrate('air-hockey.vibrate');

const SETTINGS_KEY = 'air-hockey.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const MODES = [['cpu', '1人（CPU）'], ['two', '2人で1台']];
const RESULT_DELAY_MS = 1400;
const RESUME_MS = 2000;            // 止めたあと、パックが動き出すまでの数え
const PING_MS = 400;
const MAX_FX = 12;

const $ = (selector) => document.querySelector(selector);
const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    return {
        mode: saved.mode === 'two' ? 'two' : 'cpu',
        level: normalizeLevel(saved.level),
        points: normalizePoints(saved.points ?? DEFAULT_POINTS),
        pucks: normalizePucks(saved.pucks),
        moving: saved.moving === true
    };
}

// 再開の前の数えを、台の真ん中に出す
function drawCount(canvas, count) {
    const ctx = canvas.getContext('2d');
    const size = Math.min(canvas.width, canvas.height) * 0.22;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = 'rgba(4, 12, 28, .7)';
    ctx.beginPath();
    ctx.arc(canvas.width / 2, canvas.height / 2, size * 0.75, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `800 ${size}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(count), canvas.width / 2, canvas.height / 2);
    ctx.restore();
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.raf = 0;
        this.lastTs = 0;
        this.fx = [];
        this.lastFxFrame = -1;
        this.lastScores = [0, 0];
        this.pointers = new Map();        // pointerId → seat（2人で1台）
        this.resultTimer = null;
        this.pingTimer = null;
        this.resultShown = false;
        this.recorded = false;
        this.userPaused = false;
        this.view = null;
        this.dpr = 1;
        this.bindStatic();
        this.online = new NetplayLobby({
            title: 'エアホッケー',
            game: GAME,
            serverUrl: getServerUrl(),
            minPlayers: 2,
            maxPlayers: 2,
            settings: [
                { key: 'points', label: '勝ち点', options: POINTS.map(n => ({ value: n, label: `${n}点` })) },
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) },
                { key: 'pucks', label: 'パック', options: [{ value: 1, label: '1個' }, { value: 2, label: '2個' }] },
                { key: 'moving', label: 'ゴール', options: [{ value: false, label: '固定' }, { value: true, label: '動く' }] }
            ],
            onStart: (controller) => this.beginOnline(controller),
            onUpdate: () => this.onOnlineUpdate(),
            onError: (message) => { music.play('error'); this.toast(message); },
            onExit: () => this.showTitle()
        });
        $('#title-art').innerHTML = titleArt();
        renderHelpPictures($('#help'));
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.stopGame();
        $('#screen-game').hidden = true;
        $('#screen-title').hidden = false;
        $('#online-button').hidden = !this.online.available;
        this.renderSetup();
    }

    renderSetup() {
        const { mode, level, points, pucks, moving } = this.settings;
        const radio = (items, current, attr) => items.map(([value, label]) =>
            `<button type="button" role="radio" aria-checked="${value === current}" class="${value === current ? 'on' : ''}" ${attr}="${value}">${label}</button>`).join('');
        $('#mode-pick').innerHTML = radio(MODES, mode, 'data-mode');
        $('#level').innerHTML = radio(Object.entries(LEVELS), level, 'data-level');
        $('#points-pick').innerHTML = radio(POINTS.map(n => [n, `${n}点`]), points, 'data-points');
        $('#pucks-pick').innerHTML = radio([[1, '1個'], [2, '2個']], pucks, 'data-pucks');
        $('#goal-pick').innerHTML = radio([['fixed', '固定'], ['moving', '動く']], moving ? 'moving' : 'fixed', 'data-goal');
        $('#level-row').style.visibility = mode === 'cpu' ? 'visible' : 'hidden';
    }

    saveSettings() { saveJson(SETTINGS_KEY, this.settings); }

    bindStatic() {
        document.addEventListener('click', (event) => {
            const t = event.target.closest('button');
            if (!t) return;
            if (t.dataset.mode) { this.settings.mode = t.dataset.mode; this.saveSettings(); this.renderSetup(); }
            else if (t.dataset.level) { this.settings.level = normalizeLevel(t.dataset.level); this.saveSettings(); this.renderSetup(); }
            else if (t.dataset.points) { this.settings.points = normalizePoints(t.dataset.points); this.saveSettings(); this.renderSetup(); }
            else if (t.dataset.pucks) { this.settings.pucks = normalizePucks(t.dataset.pucks); this.saveSettings(); this.renderSetup(); }
            else if (t.dataset.goal) { this.settings.moving = t.dataset.goal === 'moving'; this.saveSettings(); this.renderSetup(); }
        });
        $('#start').addEventListener('click', () => this.startLocal());
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#home').addEventListener('click', () => this.goHome());
        $('#leave').addEventListener('close', () => this.resumeFromDialog());
        $('#leave-quit').addEventListener('click', () => { $('#leave').close(); this.showTitle(); });
        // 結果の窓を戻る操作や Esc で閉じても、開き直せるようにする
        $('#result').addEventListener('close', () => { $('#end-result').hidden = !(this.game?.phase === 'over' && !$('#result').open); });
        $('#end-result').addEventListener('click', () => { $('#end-result').hidden = true; $('#result').showModal(); });
        const openHelp = () => { this.pauseForDialog(); $('#help').showModal(); };
        $('#open-help-title').addEventListener('click', openHelp);
        $('#open-help-game').addEventListener('click', openHelp);
        document.querySelectorAll('dialog .close').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
        $('#help').addEventListener('close', () => this.resumeFromDialog());
        $('#again').addEventListener('click', () => {
            $('#result').close();
            if (!this.controller?.isOnline) this.playAgain();
            else this.online.rematch();
        });
        $('#result-home').addEventListener('click', () => { $('#result').close(); if (this.controller?.isOnline) this.online.leave(); else this.showTitle(); });
        $('#pause').addEventListener('click', () => this.setUserPause(!this.userPaused));
        $('#resume-play').addEventListener('click', () => this.setUserPause(false));
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.setUserPause(true); });
        window.addEventListener('blur', () => this.setUserPause(true)); // 窓が見えたまま操作がほかに移ったときも止める
        const canvas = $('#table');
        canvas.addEventListener('pointerdown', (e) => this.onPointer(e, true));
        canvas.addEventListener('pointermove', (e) => this.onPointer(e, false));
        const end = (e) => this.pointers.delete(e.pointerId);
        canvas.addEventListener('pointerup', end);
        canvas.addEventListener('pointercancel', end);
        canvas.addEventListener('contextmenu', e => e.preventDefault());
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
    }

    // ---- 試合の開始と終わり ----

    startLocal() {
        saveStartSettings(START_KEY, this.settings);
        this.stopGame();
        const { mode, level, points, pucks, moving } = this.settings;
        const players = mode === 'cpu'
            ? [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }]
            : [{ name: '下', isCPU: false }, { name: '上', isCPU: false }];
        this.controller = new LocalController({ players, options: { seed: createSeed(), points, level, pucks, moving }, mode });
        this.showGame();
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.startLocal();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY) };
        try {
            this.startLocal();
        } finally {
            this.settings = chosen;
        }
    }

    beginOnline(controller) {
        this.stopGame();
        this.controller = new OnlinePredictor(controller);
        this.showGame();
        this.pingTimer = setInterval(() => this.controller?.ping?.(PING_MS), PING_MS / 2);
    }

    onOnlineUpdate() {
        if (!(this.controller instanceof OnlinePredictor)) return;
        this.controller.sync();
        this.view = this.controller.view;
    }

    showGame() {
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        $('#result').open && $('#result').close();
        this.fx = [];
        this.lastFxFrame = -1;
        this.lastScores = [0, 0];
        this.resultShown = false;
        this.recorded = false;
        this.userPaused = false;
        this.lastStallFrame = -1;
        this.drawnStill = null;
        $('#end-result').hidden = true;
        this.resumeLeft = 0;       // 再開の数えの残り（ミリ秒）
        $('#paused').hidden = true;
        $('#pause').hidden = Boolean(this.controller.isOnline);
        music.play('serve');
        this.startLoop();
    }

    stopGame() {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        clearTimeout(this.resultTimer);
        this.resultTimer = null;
        this.controller?.stop?.();
        clearInterval(this.pingTimer);
        this.pingTimer = null;
        this.pointers.clear();
        this.controller = null;
        this.view = null;
    }

    get game() { return this.controller?.game ?? null; }

    // ホーム：オンラインは部屋を出る確かめ。ひとりと2人で1台は、試合が始まっていれば止めて確かめる（試合は保存されない）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        const game = this.game;
        const started = game && game.phase !== 'over' && (game.scores[0] + game.scores[1] > 0 || game.frame > SERVE_FRAMES);
        if (!started) return this.showTitle();
        this.pauseForDialog();
        $('#leave').showModal();
    }

    // ---- 一時停止 ----

    setUserPause(paused) {
        if (!this.controller || this.controller.isOnline || this.game?.phase === 'over') return;
        this.userPaused = paused;
        $('#paused').hidden = !paused;
        if (paused) this.hold();
        else this.countDown();
    }

    hold() {
        this.resumeLeft = 0;
        this.controller.pause();
    }

    // 盤に指を戻す間を作ってから動かす。数えの間は止めたままなので、記録には影響しない
    countDown() {
        if (this.game?.phase === 'over') return;
        this.resumeLeft = RESUME_MS;
        music.play('serve');
    }

    pauseForDialog() { if (this.controller && !this.controller.isOnline && !this.userPaused) this.hold(); }

    resumeFromDialog() { if (this.controller && !this.controller.isOnline && !this.userPaused) this.countDown(); }

    // ---- 描く・進める ----

    startLoop() {
        cancelAnimationFrame(this.raf);
        this.lastTs = 0;
        const frame = (ts) => {
            if (!this.controller) return;
            const dt = this.lastTs ? ts - this.lastTs : 16.7;
            this.lastTs = ts;
            this.tick(dt);
            this.raf = requestAnimationFrame(frame);
        };
        this.raf = requestAnimationFrame(frame);
    }

    // 台の向き：1人・オンラインは、自分が手前（縦長）か、自分のゴールが左（横長）。2人で1台は、いつも縦長
    orientation(width, height) {
        const c = this.controller;
        const seat = c.isOnline ? c.mySeat : (c.mode === 'cpu' ? 0 : null);
        if (seat === null) return 'up';
        const landscape = width > height * 1.1;
        return landscape ? (seat === 0 ? 'left0' : 'left1') : (seat === 0 ? 'up' : 'down');
    }

    tick(dt) {
        const c = this.controller;
        if (this.resumeLeft > 0) {
            this.resumeLeft = Math.max(0, this.resumeLeft - Math.min(dt, 100));
            if (this.resumeLeft === 0) c.resume();
        }
        c.advance(dt);
        const game = c.game;
        if (!game) return;
        const canvas = $('#table');
        const rect = $('#stage').getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = Math.round(rect.width * dpr);
        const h = Math.round(rect.height * dpr);
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        this.dpr = dpr;
        this.view = makeView(this.orientation(rect.width, rect.height), rect.width, rect.height);
        this.handleEvents(game);
        this.handleStall(game);
        const age = dt / 16.7;
        this.fx.forEach(ring => { ring.age += age; });
        this.fx = this.fx.filter(ring => ring.age < ring.life);
        // 止めている間と終わったあとは、同じ絵を描き直さない（電池を使わない）
        const still = stillKey(game, { held: c.paused && this.resumeLeft === 0, rings: this.fx.length, w, h, orient: this.view.orient });
        if (still && still === this.drawnStill) return;
        this.drawnStill = still;
        drawGame(canvas.getContext('2d'), this.view, game, { facing: !c.isOnline && c.mode === 'two', fx: reducedMotion() ? [] : this.fx, dpr });
        if (this.resumeLeft > 0) drawCount(canvas, Math.ceil(this.resumeLeft / 1000));
        this.renderStatus(game);
        if (game.phase === 'over') {
            // 結果の窓が出る前に戻っても残るように、終局した時点で記録する
            this.recordLocalResult(game);
            this.scheduleResult(game);
        }
    }

    // 起きたこと（打つ・壁・ゴール）を、音と波紋で見せる。フレーム数で重複を避ける（オンラインは状態を引き直すため）
    handleEvents(game) {
        for (const e of game.events) {
            if (e.frame <= this.lastFxFrame) continue;
            if (e.type === 'hit') {
                const level = e.power > 70 ? 2 : e.power > 35 ? 1 : 0;
                music.play(`hit${level}`);
                this.addRing(e.x, e.y, COLORS.seat[e.seat], 26);
            } else if (e.type === 'wall') {
                music.play('wall');
            } else if (e.type === 'serve') {
                music.play('serve');
            }
        }
        const top = game.events.at(-1)?.frame ?? -1;
        this.lastFxFrame = Math.max(this.lastFxFrame, top);
        if (game.scores[0] + game.scores[1] > this.lastScores[0] + this.lastScores[1]) {
            music.play('goal');
            vibrate(MISS);
            const seat = game.scores[0] > this.lastScores[0] ? 0 : 1;
            const goal = game.events.findLast(e => e.type === 'goal');
            this.addRing(goal?.x ?? game.puck.x / FP, goal?.y ?? game.puck.y / FP, COLORS.seat[seat], 60);
        }
        this.lastScores = [...game.scores];
    }

    // 反則（同じ側にとどまりすぎ）を知らせる。seat は反則した側で、サーブは相手。オンラインはサーバーから届いた出来事を使う
    handleStall(game) {
        const c = this.controller;
        const events = c.isOnline ? c.view?.events ?? [] : game.events;
        for (const e of events) {
            if (e.type !== 'stall' || e.frame <= this.lastStallFrame) continue;
            this.lastStallFrame = e.frame;
            const server = 1 - e.seat;
            let name;
            if (c.isOnline) name = server === c.mySeat ? 'あなた' : '相手';
            else if (c.mode === 'cpu') name = server === 0 ? 'あなた' : 'CPU ';
            else name = server === 0 ? '下（オレンジ）' : '上（ブルー）';
            this.toast(`${STALL_FRAMES / FPS}秒こえたので、${name}のサーブ`);
            music.play('notify');
        }
    }

    addRing(x, y, color, life) {
        this.fx.push({ x, y, color, age: 0, life, speed: 3 });
        if (this.fx.length > MAX_FX) this.fx.shift();
    }

    renderStatus(game) {
        const c = this.controller;
        const names = game.players.map(p => p.name);
        const label = c.isOnline ? `${names[0]} ${game.scores[0]} - ${game.scores[1]} ${names[1]}` : null;
        $('#round-info').innerHTML = `<b>${game.scores[0]}</b> - <b>${game.scores[1]}</b>　先に${game.options.points}点`;
        let text = '';
        if (c.isOnline) text = `${label}　あなたは${c.mySeat === 0 ? 'オレンジ' : 'ブルー'}`;
        else if (c.mode === 'cpu') text = `あなた（オレンジ）対 CPU（${LEVELS[game.options.level]}）`;
        else text = '下のオレンジと、上のブルー。それぞれの指でマレットを動かします';
        if ($('#status').textContent !== text) $('#status').textContent = text;
    }

    // ---- 操作 ----

    onPointer(event, down) {
        const c = this.controller;
        if (!c || !this.view || c.game?.phase === 'over') return;
        event.preventDefault();
        const canvas = $('#table');
        const rect = canvas.getBoundingClientRect();
        const [tx, ty] = this.view.toTable(event.clientX - rect.left, event.clientY - rect.top);
        if (!c.isOnline && c.mode === 'two') {
            if (down) {
                this.pointers.set(event.pointerId, ty > 500 ? 0 : 1);
                canvas.setPointerCapture?.(event.pointerId);
            }
            const seat = this.pointers.get(event.pointerId);
            if (seat !== undefined) c.move(seat, tx, ty);
            return;
        }
        if (down) canvas.setPointerCapture?.(event.pointerId);
        // マウスは動かすだけで、タッチはドラッグ中だけ
        if (event.pointerType === 'mouse' || down || event.buttons) c.move(c.isOnline ? c.mySeat : 0, tx, ty);
    }

    // ---- 結果 ----

    scheduleResult(game) {
        if (this.resultShown || this.resultTimer) return;
        this.resultTimer = setTimeout(() => { this.resultTimer = null; this.showResult(); }, RESULT_DELAY_MS);
    }

    // CPU との対戦の結果を、ログインしている人の記録に送る（対戦ごとに1回）。オンライン対戦はサーバーが記録する
    recordLocalResult(game) {
        const c = this.controller;
        if (!c || c.isOnline || c.mode !== 'cpu' || this.recorded) return;
        this.recorded = true;
        recordResult({ game: GAME, id: `${GAME}-${game.options.seed}`, outcome: outcomeFromWinners([game.winner], 0, 2) });
    }

    showResult() {
        const game = this.game;
        if (!game || game.phase !== 'over' || this.resultShown) return;
        this.resultShown = true;
        const c = this.controller;
        const winner = game.winner;
        let title;
        if (c.isOnline) title = winner === c.mySeat ? 'あなたの勝ち！' : `${game.players[winner].name} の勝ち`;
        else if (c.mode === 'cpu') {
            title = winner === 0 ? 'あなたの勝ち！' : 'CPU の勝ち';
            this.recordLocalResult(game);
        } else title = `${winner === 0 ? '下（オレンジ）' : '上（ブルー）'}の勝ち`;
        const mine = c.isOnline ? c.mySeat : 0;
        $('#result-title').textContent = title;
        $('#result-sub').textContent = `${game.scores[mine]} - ${game.scores[1 - mine]}`; // 自分の点を先に
        music.play(c.isOnline || c.mode === 'cpu' ? (winner === mine ? 'win' : 'lose') : 'win');
        $('#result').showModal();
    }

    // 確かめるための口（ヘッドレス Chrome から使う）
    debugSnapshot() { return this.game ? { frame: this.game.frame, scores: this.game.scores, phase: this.game.phase, log: this.game.log.length } : null; }
}

export { createGame };
