/**
 * ビリヤード（ナインボール）の画面
 * - 盤（canvas）：台を縦長に置く。画面が横長のときは台を横に倒す。手球から狙う向きをドラッグで決める（指で隠れないよう、手球からの向きだけで決まる）
 * - 打つ強さは「強さのゲージ」（左右にドラッグ）、打点（フォロー・ストップ・ドロー）はボタンで選ぶ。「打つ」で打つ
 * - 狙いの補助線：最初に当たる所までの線・当たったあとの的球と手球の向き・拡大鏡（設定で消せる）
 * - ボールの動きは、サーバー（かローカルのゲーム）が計算した軌道を再生する。再生中は操作できず、CPU も待つ
 * - 手球を置けるとき（ブレイク・ファウルのあと）は、手球をドラッグして置く
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import * as Motion from './motion/motion.js';
import { R, TABLE_W, TABLE_H, HEAD_SPOT, POCKETS, canPlaceCue, unit } from './physics.js';
import { foulText, shotText, defaultCueSpot, kitchenSpot, normalizeVariant, snookerName, snookerValue, GROUP_LABELS } from './game.js';
import { normalizeLevel } from './cpu-player.js';
import { createSeed } from './random.js';
import { tableSvg, spinIconSvg, BALL_COLORS, SNOOKER_COLORS } from './art.js';
import { TableRenderer } from './render.js';
import Playback from './playback.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'billiards';
const SETTINGS_KEY = 'billiards.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const $ = (id) => document.getElementById(id);
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const DEFAULT_POWER = 55;
const FINE_STEP_DEG = 0.08;   // 向きの微調整（度）
const SPIN_LABEL = { 1: 'フォロー', 0: 'ストップ', '-1': 'ドロー' };
const POCKET_NAME = POCKETS.map(p => p.name);

function loadSettings(key = SETTINGS_KEY) {
    try {
        const s = loadJson(key, null);
        return { level: normalizeLevel(s?.level), assist: s?.assist !== false, variant: normalizeVariant(s?.variant) };
    } catch {
        return { level: 'normal', assist: true, variant: 'nine' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// ボールの小さな札（番号の文字と、9〜15番の縞で見分ける）
function chip(id) {
    return `<span class="chip${id > 8 ? ' stripe' : ''}" style="--c:${BALL_COLORS[id]}" aria-label="${id}番">${id}</span>`;
}

const TITLE_NAMES = { nine: 'NINE-BALL', eight: 'EIGHT-BALL', snooker: 'SNOOKER' };

// スヌーカーのボールの札（赤は1点、色玉は点の数字）
function snookerChip(id) {
    return `<span class="chip" style="--c:${SNOOKER_COLORS[id]}" aria-label="${snookerName(id)}">${id >= 7 ? snookerValue(id) : ''}</span>`;
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.renderer = new TableRenderer($('table'));
        this.aim = { dx: 0, dy: -1 };
        this.power = DEFAULT_POWER;
        this.spin = 0;
        this.cuePos = null;         // 手球を置けるとき、置いている場所 { x, y }
        this.cueOk = true;
        this.hint = null;           // { ball, pocket, seq }
        this.play = null;           // 再生中の1打 { pb, t, last }
        this.afterPlayFns = [];
        this.seenShot = 0;          // 再生した最後の1打の番号
        this.lastSeq = 0;           // 描いた最後の出来事の番号
        this.sentShot = null;       // 打ってから、結果が届くまで操作を止める
        this.resultShown = false;
        this.resultTimer = null;
        this.log = [];
        this.shake = { amp: 0, t: 0 };
        this.pointer = null;
        this.dirty = true;
        this.clock = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'ビリヤード',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [
                { key: 'variant', label: 'ゲーム', options: [{ value: 'nine', label: 'ナインボール' }, { value: 'eight', label: 'エイトボール' }, { value: 'snooker', label: 'スヌーカー' }] },
                { key: 'level', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] }
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => this.showTitle()
        });
        this.bind();
        this.drawStaticArt();
        this.startLoop();
    }

    drawStaticArt() {
        // タイトルの絵：ラックと手球（遊び方の図と同じ台の部品）
        $('title-art').innerHTML = tableSvg({
            crop: { x: -9, y: -9, w: TABLE_W + 18, h: 150 },
            balls: titleBalls(),
            lines: [{ x1: 63.5, y1: 124, x2: 63.5, y2: 80, color: 'rgba(255,255,255,.85)', dash: '3 2.4' }]
        });
        // 打点のボタン：手球に打つ位置の絵と名前
        document.querySelectorAll('#spin button[data-spin]').forEach(b => {
            b.innerHTML = `${spinIconSvg(Number(b.dataset.spin), 30)}<span>${SPIN_LABEL[b.dataset.spin]}</span>`;
        });
        renderHelpPictures($('help'));
    }

    // ---- 起動・イベントの結びつけ ----

    bind() {
        $('level').addEventListener('click', e => {
            const b = e.target.closest('button[data-level]');
            if (!b) return;
            this.settings.level = b.dataset.level;
            saveSettings(this.settings);
            this.renderSettings();
        });
        $('variant').addEventListener('click', e => {
            const b = e.target.closest('button[data-variant]');
            if (!b) return;
            this.settings.variant = normalizeVariant(b.dataset.variant);
            saveSettings(this.settings);
            this.renderSettings();
        });
        $('assist').addEventListener('change', e => {
            this.settings.assist = e.target.checked;
            saveSettings(this.settings);
            this.dirty = true;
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
        // 盤
        const table = $('table');
        table.addEventListener('pointerdown', e => this.onPointerDown(e));
        table.addEventListener('pointermove', e => this.onPointerMove(e));
        table.addEventListener('pointerup', e => this.onPointerUp(e));
        table.addEventListener('pointercancel', e => this.onPointerUp(e));
        table.addEventListener('lostpointercapture', e => this.onPointerUp(e));
        new ResizeObserver(() => {
            this.renderer.resize();
            this.dirty = true;
        }).observe($('stage'));
        // 打点
        $('spin').addEventListener('click', e => {
            const b = e.target.closest('button[data-spin]');
            if (!b || !this.canAct) return;
            this.spin = Number(b.dataset.spin);
            music.play('select');
            this.renderControls();
        });
        // 強さのゲージ
        const gauge = $('power');
        const setFromPointer = (e) => {
            const rect = gauge.getBoundingClientRect();
            this.setPower(1 + 99 * Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)));
        };
        gauge.addEventListener('pointerdown', e => {
            if (!this.canAct || gauge.dataset.drag) return;
            gauge.setPointerCapture(e.pointerId);
            gauge.dataset.drag = String(e.pointerId);
            setFromPointer(e);
        });
        const own = e => gauge.dataset.drag === String(e.pointerId);
        gauge.addEventListener('pointermove', e => { if (own(e)) setFromPointer(e); });
        const stop = e => { if (own(e)) delete gauge.dataset.drag; };
        gauge.addEventListener('lostpointercapture', stop);
        gauge.addEventListener('pointerup', stop);
        gauge.addEventListener('pointercancel', stop);
        // 向きの微調整（押し続けると繰り返す）
        for (const [id, sign] of [['aim-left', -1], ['aim-right', 1]]) {
            const button = $(id);
            let timer = null;
            const stopRepeat = () => { clearInterval(timer); clearTimeout(timer); timer = null; };
            button.addEventListener('pointerdown', e => {
                if (!this.canAct) return;
                e.preventDefault();
                stopRepeat();   // 2本目の指で押しても、繰り返しは1つだけ
                this.nudgeAim(sign);
                timer = setTimeout(() => { timer = setInterval(() => this.nudgeAim(sign), 70); }, 380);
            });
            for (const type of ['pointerup', 'pointerleave', 'pointercancel']) button.addEventListener(type, stopRepeat);
        }
        $('shoot').addEventListener('click', () => this.shoot());
        // 長押しのメニューを出さない
        document.addEventListener('contextmenu', e => e.preventDefault());
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.controller?.stop();
        this.controller = null;
        this.resultTimer?.();
        this.resultTimer = null;
        this.play = null;
        this.afterPlayFns = [];
        this.renderSettings();
        $('resume').hidden = !peekSavedGame();
        $('start').className = $('resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('online-button').hidden = !this.online.available;
        $('screen-game').hidden = true;
        $('screen-title').hidden = false;
    }

    renderSettings() {
        document.querySelectorAll('#level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
        $('assist').checked = this.settings.assist;
        document.querySelectorAll('#variant button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.variant === this.settings.variant)));
        $('variant-name').textContent = TITLE_NAMES[this.settings.variant];
    }

    startNew() {
        saveStartSettings(START_KEY, this.settings);
        clearSavedGame();
        this.start({
            players: [{ name: currentUser() || 'あなた' }, { name: 'CPU', isCPU: true }],
            options: { seed: createSeed(), variant: this.settings.variant },
            level: this.settings.level
        });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.startNew();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY), assist: chosen.assist };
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
            isBusy: () => !!this.play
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
        this.sentShot = null;
        music.play('error');
        this.toast(message);
        this.renderControls();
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
        this.play = null;
        this.afterPlayFns = [];
        this.resultShown = view.over;
        this.seenShot = view.shotSeq;
        this.lastSeq = view.eventSeq;
        this.sentShot = null;
        this.hint = null;
        this.cuePos = null;
        this.pointer = null;
        this.turnKey = null;        // 前の対局と同じ「打数:手番」でも、狙いと手球の位置を引き直す
        this.log = [];
        this.shake = { amp: 0, t: 0 };
        $('callout').classList.remove('show');
        $('screen-title').hidden = true;
        $('screen-game').hidden = false;
        this.renderer.resize();
        this.render({ still: true });
        this.showEndButtons(view.over);
    }

    // ---- 状態 ----

    get myTurn() {
        const v = this.view;
        return !!v && !v.over && v.current === v.seat;
    }

    // 今、打てる（自分の番で、ボールが動いておらず、ダイアログを開いていない）
    get canAct() {
        return this.myTurn && !this.play && this.sentShot !== this.view.shotSeq && !this.dialogOpen();
    }

    dialogOpen() {
        return !!document.querySelector('dialog[open]:not(#result)');
    }

    cueBall() {
        return this.view?.balls[0];
    }

    // 手球の今の位置（置けるときは置いている場所）
    cueSpot() {
        if (this.view?.placement && this.cuePos) return this.cuePos;
        const b = this.cueBall();
        return b ? { x: b.x, y: b.y } : { x: HEAD_SPOT.x, y: HEAD_SPOT.y };
    }

    // ---- 描画 ----

    render({ still = false } = {}) {
        const view = this.controller.getView();
        const previous = this.view;
        this.view = view;
        if (!view.over) this.showEndButtons(false);
        $('hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        this.collectLog(view);
        // 新しい1打の再生
        if (!still && view.lastShot && view.lastShot.seq > this.seenShot) this.startPlayback(view);
        this.seenShot = view.shotSeq;
        // つなぎ直しで打った操作が失われると打数が進まないので、返事待ちでなくなったら打てる状態に戻す
        const lost = this.controller.isOnline && !this.controller.awaitingResponse;
        if (this.sentShot !== null && (view.shotSeq !== this.sentShot || lost)) this.sentShot = null;
        // 新しい出来事の知らせ（動きが終わってから）
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = view.eventSeq;
        if (!still) {
            for (const e of fresh) {
                if (e.type === 'shot') this.afterPlay(() => this.announce(e));
            }
        }
        // 手番が変わったら、狙いを引き直す
        const turnKey = `${view.shotSeq}:${view.current}`;
        if (this.turnKey !== turnKey) {
            this.turnKey = turnKey;
            this.hint = null;
            this.resetAim();
        }
        if (view.over && !this.resultShown) {
            this.resultShown = true;
            this.afterPlay(() => {
                this.resultTimer = Motion.afterIdle(() => {
                    this.resultTimer = null;
                    this.showResult();
                }, 700);
            });
        }
        this.renderScores();
        this.renderTurn();
        this.renderControls();
        this.dirty = true;
        void previous;
    }

    // 狙いの初期値：手球から、最初に当てるボールへ
    resetAim() {
        const v = this.view;
        if (!v) return;
        if (v.placement) {
            const cue = v.balls[0];
            if (v.variant === 'snooker') this.cuePos = kitchenSpot(v.balls);
            else this.cuePos = v.placement === 'kitchen' ? { x: HEAD_SPOT.x, y: HEAD_SPOT.y } : (cue.out ? defaultCueSpot(v.balls) : { x: cue.x, y: cue.y });
            this.cueOk = true;
        } else {
            this.cuePos = null;
        }
        this.spin = 0;
        const cue = this.cueSpot();
        const target = this.aimTarget(cue);
        const d = target ? unit(target.x - cue.x, target.y - cue.y) : null;
        this.aim = d ?? { dx: 0, dy: -1 };
        if (!this.power) this.power = DEFAULT_POWER;
    }

    // 狙いの初期値にするボール：当ててよいもののうち、手球にいちばん近いもの（ナインボールは最小の番号）
    aimTarget(cue) {
        const v = this.view;
        const near = (id) => Math.hypot(v.balls[id].x - cue.x, v.balls[id].y - cue.y);
        const [id] = [...v.targets].sort((a, b) => near(a) - near(b));
        return id === undefined ? null : v.balls[id];
    }

    // 自分の席の組（エイトボール。未定・ナインボールは null）
    get group() {
        return this.view?.players[this.view.seat]?.group ?? null;
    }

    scene() {
        const v = this.view;
        const time = this.clock;
        let balls;
        if (this.play) {
            balls = this.play.pb.at(this.play.t);
        } else {
            balls = v.balls.filter(b => !b.out).map(b => ({ id: b.id, x: b.x, y: b.y, scale: 1, alpha: 1 }));
        }
        const acting = this.canAct;
        if (acting && v.placement && this.cuePos) {
            balls = balls.filter(b => b.id !== 0);
            balls.push({ id: 0, x: this.cuePos.x, y: this.cuePos.y, scale: 1, alpha: 1 });
        }
        // 印を付けるボール（エイトボールは、組が決まってから）
        const targets = v.variant === 'eight' && !this.group ? [] : v.targets;
        const scene = { balls, aim: null, placing: null, targets, hint: null, time, snooker: v.variant === 'snooker' };
        if (acting) {
            scene.aim = { dx: this.aim.dx, dy: this.aim.dy, power: this.power, spin: this.spin, stick: true, assist: this.settings.assist };
            scene.placing = v.placement;
            scene.cueOk = this.cueOk;
            if (this.hint) scene.hint = { ball: this.hint.ball, pocket: this.hint.pocket };
        }
        if (this.shake.amp > 0.05) {
            scene.shake = { x: Math.sin(this.shake.t * 90) * this.shake.amp, y: Math.cos(this.shake.t * 77) * this.shake.amp };
        }
        return scene;
    }

    nameOf(seat) {
        return seat === this.view.seat ? (currentUser() || 'あなた') : this.view.players[seat].name;
    }

    renderScores() {
        const v = this.view;
        if (v.variant === 'eight') return this.renderEightScores();
        if (v.variant === 'snooker') return this.renderSnookerScores();
        const cards = v.players.map(p => {
            const mine = p.id === v.seat;
            const turn = !v.over && v.current === p.id;
            const name = mine ? (currentUser() || 'あなた') : p.name;
            return `<div class="score${turn ? ' turn' : ''}${mine ? ' mine' : ''}"><span class="name">${escapeHtml(name)}</span><span class="chips">${p.potted.map(chip).join('') || '<span class="none">—</span>'}</span></div>`;
        });
        const next = v.lowest !== null ? `<div class="next" aria-label="最初に当てるボール"><span class="next-label">次は</span>${chip(v.lowest)}</div>` : '';
        $('scores').innerHTML = cards[0] + next + cards[1];
    }

    // エイトボール：名前の横に組、下に残っている自分の組の球（全部落としたら8番）
    renderEightScores() {
        const v = this.view;
        const cards = v.players.map(p => {
            const mine = p.id === v.seat;
            const turn = !v.over && v.current === p.id;
            const name = mine ? (currentUser() || 'あなた') : p.name;
            const group = p.group ? { solid: '無地', stripe: 'しま' }[p.group] : '組は未定';
            const chips = !p.group ? '<span class="none">最初に落とした組</span>' : (p.left.length ? p.left : [8]).map(chip).join('');
            return `<div class="score eight${turn ? ' turn' : ''}${mine ? ' mine' : ''}"><span class="name-row"><span class="name">${escapeHtml(name)}</span><b class="group">${group}</b></span><span class="chips">${chips}</span></div>`;
        });
        $('scores').innerHTML = cards.join('');
    }

    // スヌーカー：名前と点。まん中に、次に当てる球
    renderSnookerScores() {
        const v = this.view;
        const cards = v.players.map(p => {
            const mine = p.id === v.seat;
            const turn = !v.over && v.current === p.id;
            const name = mine ? (currentUser() || 'あなた') : p.name;
            return `<div class="score${turn ? ' turn' : ''}${mine ? ' mine' : ''}"><span class="name">${escapeHtml(name)}</span><b class="points">${p.score}点</b></div>`;
        });
        const on = v.onColour ? '<span class="next-label">色玉</span>' : v.targets.length ? snookerChip(v.targets[0]) : '';
        const next = v.over ? '' : `<div class="next" aria-label="最初に当てるボール"><span class="next-label">次は</span>${on}</div>`;
        $('scores').innerHTML = cards[0] + next + cards[1];
    }

    // スヌーカーの番の説明
    snookerStatus(v) {
        const head = v.placement === 'kitchen' ? '手球を、下の線より手前に置けます。' : '';
        if (v.onColour) return `${head}色玉を1つ選んで、最初に当てます`;
        const [first] = v.targets;
        return first <= 6 ? `${head}赤に最初に当てます` : `${head}次は ${snookerName(first)}（${snookerValue(first)}点）です`;
    }

    renderTurn() {
        const v = this.view;
        let text;
        if (v.over) text = v.winner === v.seat ? 'あなたの勝ち' : `${this.nameOf(v.winner)}の勝ち`;
        else if (this.myTurn) text = v.placement ? '手球を置いて、狙う' : 'あなたの番';
        else text = `${this.nameOf(v.current)}の番`;
        $('turn-info').textContent = text;
        $('turn-info').classList.toggle('mine', this.myTurn);
    }

    // 操作の部品（打点・強さ・微調整・打つ）の表示
    renderControls() {
        const v = this.view;
        if (!v) return;
        const acting = this.canAct;
        // 観戦している人には、操作の欄を見せない（台の大きさが変わらないように、場所は空けておく）
        const controls = document.querySelector('.controls');
        if (controls) controls.style.visibility = v.seat === null ? 'hidden' : '';
        document.querySelectorAll('#spin button').forEach(b => {
            b.setAttribute('aria-pressed', String(Number(b.dataset.spin) === this.spin));
            b.disabled = !acting;
            b.classList.toggle('recommended', Boolean(this.hint) && this.hint.spin === Number(b.dataset.spin));
        });
        $('power').setAttribute('aria-valuenow', String(this.power));
        $('power').classList.toggle('disabled', !acting);
        $('power-fill').style.width = `${this.power}%`;
        $('power-value').textContent = String(this.power);
        $('power-hint').style.left = this.hint ? `${this.hint.power}%` : '';
        $('power-hint').hidden = !this.hint;
        $('power-hint').classList.toggle('recommended', Boolean(this.hint));
        $('aim-left').disabled = !acting;
        $('aim-right').disabled = !acting;
        $('shoot').disabled = !acting || (Boolean(v.placement) && !this.cueOk);
        $('hint').disabled = !acting;
        let status;
        if (v.over) status = '対局が終わりました';
        else if (this.play) status = 'ボールが動いています…';
        else if (!this.myTurn) status = `${this.nameOf(v.current)}が打っています…`;
        else if (v.variant === 'snooker') status = this.snookerStatus(v);
        else if (v.variant === 'eight' && v.placement !== 'kitchen') {
            const group = this.group;
            const head = v.placement === 'free' ? 'ファウルのあと：手球を置けます。' : '';
            if (!group) status = `${head}組は未定：8番以外に当てて落とすと決まります`;
            else if (v.targets.includes(8)) status = `${head}8番を落とせば勝ち`;
            else status = `${head}あなたは ${GROUP_LABELS[group]}`;
        } else if (v.placement === 'kitchen') status = '最初の1打：手球を、下の線より手前に置けます。三角形のボールに当てます';
        else if (v.placement === 'free') status = `ファウルのあと：手球を好きな所に置けます。最初に当てるのは ${v.lowest} 番`;
        else status = `最初に ${v.lowest} 番に当てて、ボールを落とそう`;
        $('status').textContent = status;
    }

    // ---- 操作：盤を押す・動かす ----

    pointToTable(e) {
        const rect = $('table').getBoundingClientRect();
        return this.renderer.fromScreen(e.clientX - rect.left, e.clientY - rect.top);
    }

    onPointerDown(e) {
        // 狙っている間の2本目の指は数えない
        if (this.pointer || !this.canAct) return;
        e.preventDefault();
        const p = this.pointToTable(e);
        const cue = this.cueSpot();
        const near = Math.hypot(p.x - cue.x, p.y - cue.y) < R * 3.2;
        // 手球を置けるときは、手球をつかんで動かせる。それ以外は、向きを決める
        this.pointer = { id: e.pointerId, mode: this.view.placement && near ? 'cue' : 'aim' };
        $('table').setPointerCapture(e.pointerId);
        this.onPointerMove(e);
    }

    onPointerMove(e) {
        if (!this.pointer || e.pointerId !== this.pointer.id || !this.canAct) return;
        const p = this.pointToTable(e);
        if (this.pointer.mode === 'cue') {
            const kitchen = this.view.placement === 'kitchen';
            const next = { x: Math.min(TABLE_W - R, Math.max(R, p.x)), y: Math.min(TABLE_H - R, Math.max(R, p.y)) };
            const ok = canPlaceCue(this.view.balls, next.x, next.y, { kitchen });
            this.cueOk = ok;
            if (ok) {
                this.cuePos = next;
            } else {
                // 置けない所は、いちばん近い置ける所へ寄せる（試す）
                const snapped = this.snapCue(next, kitchen);
                if (snapped) {
                    this.cuePos = snapped;
                    this.cueOk = true;
                }
            }
            this.keepAimOn(this.cuePos);
        } else {
            const cue = this.cueSpot();
            const d = unit(p.x - cue.x, p.y - cue.y);
            if (d && Math.hypot(p.x - cue.x, p.y - cue.y) > R * 2.2) this.aim = d;
        }
        this.dirty = true;
    }

    // 置けない場所へ動かしたとき、手球を近い置ける所に寄せる
    snapCue(target, kitchen) {
        const prev = this.cuePos ?? target;
        for (let k = 1; k <= 12; k++) {
            const t = k / 12;
            const x = prev.x + (target.x - prev.x) * (1 - t);
            const y = prev.y + (target.y - prev.y) * (1 - t);
            if (canPlaceCue(this.view.balls, x, y, { kitchen })) return { x, y };
        }
        return null;
    }

    // 手球を動かしても、最初に当てるボールの向きを保つ（狙いを引き直す）
    keepAimOn(cue) {
        const v = this.view;
        const target = cue ? this.aimTarget(cue) : null;
        if (!target) return;
        const d = unit(target.x - cue.x, target.y - cue.y);
        if (d) this.aim = d;
    }

    onPointerUp(e) {
        if (this.pointer && e.pointerId === this.pointer.id) this.endPointer();
    }

    endPointer() {
        this.pointer = null;
        this.dirty = true;
    }

    setPower(value) {
        this.power = Math.max(1, Math.min(100, Math.round(value)));
        this.renderControls();
        this.dirty = true;
    }

    // 向きを、少しずつ回す（sign: -1 左回り、1 右回り）
    nudgeAim(sign) {
        if (!this.canAct) return;
        const a = sign * FINE_STEP_DEG * Math.PI / 180;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const d = unit(this.aim.dx * c - this.aim.dy * s, this.aim.dx * s + this.aim.dy * c);
        if (d) this.aim = d;
        this.dirty = true;
    }

    // 打つ
    shoot() {
        if (!this.canAct) return;
        const v = this.view;
        const command = { type: 'shoot', dx: this.aim.dx, dy: this.aim.dy, power: this.power, spin: this.spin };
        if (v.placement) {
            if (!this.cueOk) {
                this.toast('そこには手球を置けません');
                return;
            }
            command.cue = { x: Math.round(this.cuePos.x * 100) / 100, y: Math.round(this.cuePos.y * 100) / 100 };
        }
        this.sentShot = v.shotSeq;
        this.hint = null;
        music.play('place', { volume: 0.5 + this.power / 200 });
        const ok = this.controller.send(command);
        if (!ok && !this.controller.isOnline) this.sentShot = null;
        this.renderControls();
    }

    // ---- ヒント・履歴 ----

    // おすすめの手：狙いと強さと打点（と手球の置き場所）を合わせる。狙うボールとポケットを光らせる
    showHint() {
        if (!this.canAct) return;
        const detail = this.controller.suggestDetail?.();
        if (!detail) return;
        const c = detail.command;
        this.aim = { dx: c.dx, dy: c.dy };
        this.power = c.power;
        this.spin = c.spin;
        if (c.cue && this.view.placement) {
            this.cuePos = { x: c.cue.x, y: c.cue.y };
            this.cueOk = true;
        }
        this.hint = { ball: detail.ball, pocket: detail.pocket, power: detail.power, spin: c.spin, seq: this.view.shotSeq };
        music.play('select');
        if (this.view.variant === 'snooker') {
            const where = detail.pocket === null || detail.pocket === undefined ? 'そっと当てます' : `${POCKET_NAME[detail.pocket]}のポケットへ落とします`;
            this.toast(`おすすめ：${snookerName(detail.ball)}を、${where}（強さの目安 ${detail.power}）`);
        } else if (detail.pocket !== null && detail.pocket !== undefined) {
            this.toast(`おすすめ：${detail.ball} 番を、${POCKET_NAME[detail.pocket]}のポケットへ（強さの目安 ${detail.power}）`);
        } else if (detail.ball === null) {
            this.toast(`おすすめ：三角の先頭へ強く打ちます（強さ ${detail.power}）`);
        } else {
            this.toast(`入れにくいので、${detail.ball ?? this.view.lowest} 番にそっと当てて、相手に打ちにくい所へ止めます（強さ ${detail.power}）`);
        }
        this.renderControls();
        this.dirty = true;
    }

    // ビューの出来事から、履歴の行を足していく（同じ出来事は1度だけ）
    collectLog(view) {
        const last = this.log.at(-1)?.seq ?? 0;
        for (const e of view.events) {
            if (e.seq <= last) continue;
            let text = null;
            if (e.type === 'shot') text = shotText(e, (seat) => this.nameOf(seat));
            else if (e.type === 'end') text = `${this.nameOf(e.winner)}の勝ち`;
            if (text) this.log.push({ seq: e.seq, text });
        }
    }

    renderLog() {
        $('log').innerHTML = this.log.length
            ? this.log.map(l => `<li>${escapeHtml(l.text)}</li>`).reverse().join('')
            : '<li class="empty">まだ何も起きていません</li>';
    }

    // ---- ボールの動きの再生 ----

    startPlayback(view) {
        this.finishPlayback();
        const pb = new Playback(view.lastShot, view.balls);
        this.play = { pb, t: 0 };
        // ブレイクは、揺らす（動きを減らす設定のときは揺らさない）
        if (view.lastShot.power >= 90 && Motion.speedScale() > 0) this.shake = { amp: 3.2, t: 0 };
        this.dirty = true;
    }

    // 再生を最後まで進めて閉じる（次の1打が届いたときなど）
    finishPlayback() {
        if (!this.play) return;
        this.play = null;
        const fns = this.afterPlayFns;
        this.afterPlayFns = [];
        fns.forEach(fn => fn());
    }

    // 再生が終わってから呼ぶ（再生中でなければ、すぐ）
    afterPlay(fn) {
        if (this.play) this.afterPlayFns.push(fn);
        else fn();
    }

    tick(dt) {
        this.clock += dt;
        if (this.shake.amp > 0) {
            this.shake.t += dt;
            this.shake.amp *= Math.pow(0.0025, dt);
            if (this.shake.amp < 0.05) this.shake.amp = 0;
            this.dirty = true;
        }
        if (!this.play) return;
        const prev = this.play.t;
        this.play.t += dt;
        for (const [, kind, strength] of this.play.pb.eventsBetween(prev, this.play.t)) {
            const volume = Math.min(1, 0.18 + strength / 90);
            if (kind === 0) music.play('place', { volume });
            else if (kind === 1) music.play('select', { volume: volume * 0.8 });
            else if (kind === 2) music.play('capture', { volume: 0.9 });
            if (kind === 2 && Motion.speedScale() > 0) this.shake = { amp: Math.max(this.shake.amp, 1.6), t: 0 };
        }
        this.dirty = true;
        if (this.play.t >= this.play.pb.duration) {
            this.finishPlayback();
            this.renderControls();
            this.renderScores();
        }
    }

    startLoop() {
        let last = performance.now();
        const frame = (now) => {
            requestAnimationFrame(frame);
            const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
            last = now;
            if (!this.view || $('screen-game').hidden) return;
            // 遊び方などを開いている間と、別のタブを見ている間は、動きを進めない
            const paused = document.hidden || this.dialogOpen();
            if (!paused) this.tick(dt);
            if (this.hint || this.dirty) {
                this.dirty = false;
                this.renderer.draw(this.scene());
            }
        };
        requestAnimationFrame(frame);
    }

    // ---- 音 ----

    // 1回の更新に1つの音。ボールの音は再生の中で鳴らす。ここでは、勝ち負けと、自分の番になったときのチャイム
    playUpdateSound(previous) {
        const v = this.view;
        if (!previous) return;
        if (v.over) {
            if (!previous.over) {
                this.afterPlay(() => music.play(v.seat === null || v.winner === v.seat ? 'win' : 'lose'));
                this.recordLocalResult(v);
            }
            return;
        }
        const wasMine = !previous.over && previous.current === previous.seat;
        if (this.myTurn && !wasMine) this.afterPlay(() => music.play('turn'));
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。1台で人が交代する対戦（人が2人以上）は送らない
    recordLocalResult(v) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.seed}`, outcome: outcomeFromWinners([v.winner], v.seat, v.players.length) });
    }

    // ---- 結果・知らせ ----

    // 1打の結果の知らせ（落ちたボール・ファウル）
    announce(event) {
        const v = this.view;
        if (!v || $('screen-game').hidden) return;
        const mine = event.seat === v.seat;
        const who = mine ? 'あなた' : this.nameOf(event.seat);
        if (event.variant === 'snooker') {
            if (event.foul) {
                this.callout(`ファウル：${foulText(event.foul, 'snooker')}。${mine ? '相手' : v.seat === null ? this.nameOf(1 - event.seat) : 'あなた'}に${event.penalty}点`, 'foul');
                music.play(mine ? 'error' : 'notify');
            } else if (event.points) {
                this.callout(`${who}：${event.points}点`, 'pot');
            }
            return;
        }
        if (event.foul) {
            this.callout(`ファウル：${foulText(event.foul, event.variant, event.group)}${event.respot ? `。${event.variant === 'eight' ? 8 : 9}番は台に戻しました` : ''}`, 'foul');
            music.play(mine ? 'error' : 'notify');
            return;
        }
        if (event.assigned) {
            this.callout(`組が決まりました。${who}は ${GROUP_LABELS[event.assigned]}`, 'pot');
        } else if (event.potted.length) {
            this.callout(`${who}：${event.potted.join('・')}番を落とした`, 'pot');
        }
    }

    callout(text, kind) {
        const el = $('callout');
        el.textContent = text;
        el.className = `callout show ${kind}`;
        clearTimeout(this.calloutTimer);
        this.calloutTimer = setTimeout(() => el.classList.remove('show'), 1900);
    }

    // 終局のあと：結果を閉じたあとも開き直せるように、「結果」と「もう一度」を出す
    showEndButtons(show) {
        $('end-result').hidden = !show;
        $('end-again').hidden = !show || Boolean(this.controller?.lobby?.spectator);
    }

    showResult() {
        const v = this.view;
        if (!v?.over || $('screen-game').hidden) return;
        const won = v.winner === v.seat;
        const mine = v.players[v.seat ?? 0]; // 観戦者の説明は、下で差し替える
        const opp = v.players[1 - (v.seat ?? 0)];
        $('result-title').textContent = won ? 'あなたの勝ち' : `${this.nameOf(v.winner)}の勝ち`;
        const eightText = v.eightLoss
            ? (won ? '相手が、8番を落とせないときに落としました' : '8番を落とせないときに落としました')
            : (won ? '自分の組を全部落として、8番を落としました' : '相手が自分の組を全部落として、8番を落としました');
        $('result-detail').textContent = v.variant === 'snooker'
            ? v.players.map(p => `${this.nameOf(p.id)} ${p.score}点`).join('・')
            : v.variant === 'eight'
            ? `${eightText}（打数 ${mine.shots}・ファウル ${mine.fouls}）`
            : won
            ? `9番を落として勝ちました（打数 ${mine.shots}・ファウル ${mine.fouls}）`
            : `相手が9番を落としました（あなたの打数 ${mine.shots}・ファウル ${mine.fouls}、相手のファウル ${opp.fouls}）`;
        if (v.seat === null && v.variant !== 'snooker') $('result-detail').textContent = v.players.map(p => `${p.name}：打数 ${p.shots}・ファウル ${p.fouls}`).join('、');
        $('again').hidden = v.seat === null;
        $('result').showModal();
        this.showEndButtons(true);
    }

    toast(message) {
        const t = $('toast');
        t.textContent = message;
        t.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
    }
}

// タイトルの絵に置くボール：ラックと手球
function titleBalls() {
    const dy = Math.sqrt(3) * (R + 0.01);
    const rows = [1, 2, 3, 2, 1];
    const order = [1, 2, 3, 4, 9, 5, 6, 7, 8];
    const balls = [];
    let k = 0;
    rows.forEach((count, row) => {
        for (let i = 0; i < count; i++) balls.push({ id: order[k++], x: 63.5 + (i - (count - 1) / 2) * (2 * R + 0.02), y: 52 + row * -dy + 4 * dy });
    });
    balls.push({ id: 0, x: 63.5, y: 124 });
    return balls;
}

