/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 手番の人が落とせる列の上に、▼が光る。列のどこを押しても、その列にコマを落とす
 * - 落としたコマは、列の上から落ちて一番下の空きに止まる。CPU の手も同じ動きで見せる
 * - 4つ並んだら、並んだコマを金の輪で囲んで知らせる
 * - 下から抜ける：盤の下に列ごとの「抜く」を出し、一番下が手番の人のコマの列だけ押せる
 * - 四方から：盤の四辺に差し込み口（矢印）を並べる。指を置くと、止まる所に影が出る
 */

import { BOARD_SIZES, DEFAULT_SIZE, colorFor, cellOf, dropRow } from './rules.js';
import { RULES } from './game.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, discSvg, COLOR_NAME } from './art.js';
import { pic } from './help-pictures.js';
import { reviewMoves, reviewView } from './review.js';
import { createTurningPoints } from './turning-points.js';
import { judge, describe, turningNote, turningSteps, THRESHOLD } from './turning-judge.js';
import { music } from './music.js';
import { BLIND_LABELS, normalizeBlind, blindChoices, nextBlind, activeBlind, stoneVisible } from './blind.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'connect-four.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RECORD_KEY = 'connect-four.record';   // 強さごとの勝敗（CPU と1対1の対局。端末に残す）
const LEVEL_NAME = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
const MIN_LOCK_MS = 250;      // 2人で1台のとき、続けて押しても次の手にしない時間の下限
const RESULT_DELAY_MS = 1300;
const FALL_BASE_MS = 200;     // 落ちる時間：一番上の段で 200ms、1段下がるごとに 60ms 足す
const FALL_STEP_MS = 60;
// 席のコマの色（3人は赤・黄・緑）
const colorIn = (view, seat) => colorFor(seat, view.redSeat ?? 0, view.three);

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき
const fallMs = (row) => (FALL_BASE_MS + FALL_STEP_MS * row) * Motion.speedScale();

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', color: 1, size: DEFAULT_SIZE, rule: 'normal', blind: 'off' };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two', 'coop'].includes(saved.mode) ? saved.mode : defaults.mode,
            blind: normalizeBlind(saved.blind),
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [1, 2, 3].includes(saved.color) ? saved.color : defaults.color,
            size: Object.hasOwn(BOARD_SIZES, saved.size) ? saved.size : defaults.size,
            rule: Object.hasOwn(RULES, saved.rule) ? saved.rule : defaults.rule
        };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// 差し込み口の呼び名
const pushName = (side, line) => `${{ top: '上', bottom: '下', left: '左', right: '右' }[side]}から${line + 1}${side === 'top' || side === 'bottom' ? '列目' : '段目'}`;
const chevron = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

function loadRecord() {
    const saved = loadJson(RECORD_KEY, {});
    const count = (n) => (Number.isInteger(n) && n > 0 ? n : 0);
    const levels = {};
    Object.keys(LEVEL_NAME).forEach(level => {
        const r = saved?.levels?.[level];
        levels[level] = { win: count(r?.win), loss: count(r?.loss), draw: count(r?.draw) };
    });
    return { levels, last: saved?.last ?? null };
}

// タイトルの絵：赤が右上がりの斜めに4つ並んだ盤（4段ぶん。R 赤・Y 黄・. 空き）
const TITLE_ROWS = ['...R...', '..RY...', '.RYY...', 'RYRY.R.'];

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hintCol = null;
        this.hintPop = false;   // おすすめが「抜く」手か
        this.view = null;
        this.lastSeq = 0;
        this.anim = null;       // 落としたコマの演出 { sq, row }
        this.resultTimer = null;
        this.resultShown = false;
        this.review = null;     // 終局のあとの見直しで、見せている手の数（null は最後の盤）
        this.lockUntil = 0;     // 2人で1台のとき、この時刻まで次の手を受けない
        this.aim = null;        // 指（ペン）を置いている間の { id: pointerId, col }。離した列に落とす
        this.touchedAt = -Infinity;
        // 分かれ目（終局のあとの見返し）
        this.turning = createTurningPoints({
            root: () => $('#screen-game'),
            judge,
            threshold: THRESHOLD,
            describe,
            jump: (index) => this.jumpReview(index),
            onDone: () => this.render()
        });
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: '四目並べ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [
                { key: 'team', label: '対戦の形', options: [{ value: 'versus', label: 'ふたりで対戦' }, { value: 'coop', label: '協力して CPU と' }] },
                { key: 'first', label: '協力の先手', options: [{ value: 'random', label: 'おまかせ' }, { value: 'team', label: 'ふたり' }, { value: 'cpu', label: 'CPU' }] },
                { key: 'size', label: '盤の大きさ（列×段）', options: Object.entries(BOARD_SIZES).map(([value, s]) => ({ value, label: s.label })) },
                { key: 'rule', label: '遊び方', options: Object.entries(RULES).map(([value, r]) => ({ value, label: value === 'three' ? '3人（ふたり＋CPU）' : r.label })) },
                { ...clockSetting(FISCHER_PRESETS), label: '持ち時間（対戦のみ）' },
                cpuLevelSetting()
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => {
                this.stopGame();
                this.showTitle();
            }
        });
        this.bindStatic();
        // 動きを減らす設定：CSS の動きの長さに倍率（1 か 0）を掛ける
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
        this.renderTitleArt();
        this.renderHelp();
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.stopGame();
        $('#screen-game').hidden = true;
        $('#screen-title').hidden = false;
        $('#resume').hidden = !peekSavedGame();
        $('#start').className = $('#resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('#online-button').hidden = !this.online.available;
        this.renderSetup();
    }

    startGame(setup) {
        let controller;
        try {
            controller = new LocalGameController(setup, {
                onUpdate: () => this.onControllerUpdate(),
                onError: (message) => this.onControllerError(message)
            });
        } catch (error) {
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    onControllerUpdate() {
        // ヒントを出している間は、今の場面のおすすめに出し直す
        if (this.hintCol !== null) {
            this.setHint(null);
            let now = true;
            this.controller.requestHint?.((command) => {
                this.setHint(command);
                if (!now) this.render();
            });
            now = false;
        }
        this.render();
    }

    onControllerError(message) {
        music.play('error');
        this.toast(message);
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id は始めた時刻から作る（同じ対戦を2回数えない）。2人で1台を使う対戦は送らない
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || this.hotseat(view) || !controller.game.options.startedAt) return;
        const outcome = view.winner === null ? 'draw' : view.winner === view.you ? 'win' : 'loss';
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.startedAt}`, outcome });
    }

    // 同じ端末で2人が交代で打つ遊び方か（オンラインは、それぞれの端末で自分の席だけを打つ）
    hotseat(view) {
        return !this.controller?.isOnline && view.players.every(p => !p.isCPU);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.hintCol = null;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.anim = null;
        this.resultShown = false;
        this.review = null;
        this.turning.reset();
        this.lockUntil = 0;
        this.aim = null;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, color, size, rule } = this.settings;
        const cpu = { name: 'CPU', isCPU: true, cpuLevel: level };
        if (rule === 'three') return this.newThreeGame();
        const players = mode === 'two'
            ? [{ name: '赤', isCPU: false }, { name: '黄', isCPU: false }]
            : mode === 'coop'
                ? [{ name: currentUser() || 'ひとりめ', isCPU: false }, { name: 'ふたりめ', isCPU: false }, cpu]
                : [{ name: currentUser() || 'あなた', isCPU: false }, cpu];
        if (mode === 'cpu' && color === 2) players.reverse();
        // 協力は席の順を変えず、後手なら相手の側を先手にする
        const team = mode === 'coop' ? { coop: true, ...(color === 2 ? { firstSeat: 1 } : {}) } : {};
        this.startGame({ players, options: { startedAt: Date.now(), ...team, ...(size !== DEFAULT_SIZE ? { size } : {}), ...(rule === 'misere' ? { misere: true } : {}), ...(rule === 'pop' ? { pop: true } : {}), ...(rule === 'sides' ? { sides: true } : {}) } });
    }

    // 3人：CPU 戦は、あなた（席0）と CPU 2人。赤（先手）の席で、あなたの打つ順を決める
    newThreeGame() {
        const { mode, level, color } = this.settings;
        const cpu = (name) => ({ name, isCPU: true, cpuLevel: level });
        const players = mode === 'two'
            ? ['赤', '黄', '緑'].map(name => ({ name, isCPU: false }))
            : [{ name: currentUser() || 'あなた', isCPU: false }, cpu('CPU1'), cpu('CPU2')];
        const firstSeat = mode === 'two' ? 0 : { 1: 0, 2: 2, 3: 1 }[color];
        this.startGame({ players, options: { startedAt: Date.now(), three: true, ...(firstSeat ? { firstSeat } : {}) } });
    }

    stopGame() {
        this.turning.reset();
        this.controller?.stop();
        this.controller = null;
        this.hintCol = null;
        this.aim = null;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        const pick = (selector, key, parse = (v) => v) => $(selector).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            // 3人は協力と一緒に選べない
            if (this.settings.rule === 'three' && this.settings.mode === 'coop') this.settings.mode = 'cpu';
            if (this.settings.rule !== 'three' && this.settings.color === 3) this.settings.color = 1;
            saveSettings(this.settings);
            this.renderSetup();
        });
        pick('#mode', 'mode');
        pick('#blind', 'blind');
        $('#blind-toggle').addEventListener('click', () => this.cycleBlind());
        pick('#cpu-level', 'level');
        pick('#color', 'color', Number);
        pick('#size', 'size');
        pick('#rule', 'rule');
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startGame(saved);
            else {
                notifyBrokenSave();
                this.showTitle();
            }
        });
        $('#again').addEventListener('click', () => this.playAgain());
        // 終局のあと、盤の画面に出すボタン
        $('#again-board').addEventListener('click', () => this.playAgain());
        $('#result-open').addEventListener('click', () => {
            this.cancelResult();
            this.showResult();
        });
        $('#players').addEventListener('click', (event) => {
            const step = event.target.closest('[data-step]');
            if (step) this.stepReview(Number(step.dataset.step));
        });
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#result-board').addEventListener('click', () => $('#result').close());
        // オンライン対戦は、確かめてから部屋を出る（対戦では、自分で出たら負け）
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#undo').addEventListener('click', () => this.undo());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#hint').addEventListener('click', () => this.showHint());
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });
        this.bindBoard();
        $('#pop-row').addEventListener('click', (event) => {
            const button = event.target.closest('[data-pop]');
            if (button) this.onPop(Number(button.dataset.pop));
        });
    }

    // マウスとキーボードは、押したら落とす。指とペンは、置いた列に影を出し、離した列に落とす（盤の外で離したら落とさない）
    bindBoard() {
        const board = $('#board');
        // 置いている所：列の番号。四方からは、差し込み口の名前（'top:2' など）
        const colAt = (event) => {
            const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('#board [data-col], #board [data-push]');
            if (!target) return null;
            return target.dataset.push ?? Number(target.dataset.col);
        };
        const play = (at) => (typeof at === 'string' ? this.onPush(at) : this.onColumn(at));
        board.addEventListener('click', (event) => {
            // 指を離したあとに続けて届く click は数えない（キーボードと合成の click は detail が 0）
            if (event.detail !== 0 && performance.now() - this.touchedAt < 700) return;
            const column = event.target.closest('[data-col], [data-push]');
            if (column) play(column.dataset.push ?? Number(column.dataset.col));
        });
        board.addEventListener('pointerdown', (event) => {
            if (event.pointerType === 'mouse' || this.aim) return;
            this.aim = { id: event.pointerId, col: colAt(event) };
            // 押している間に盤を描き直しても、離したことが届くようにする
            board.setPointerCapture?.(event.pointerId);
            this.paintAim();
        });
        board.addEventListener('pointermove', (event) => {
            if (this.aim?.id !== event.pointerId) return;
            this.aim.col = colAt(event);
            this.paintAim();
        });
        const release = (event, drop) => {
            if (this.aim?.id !== event.pointerId) return;
            this.aim = null;
            this.touchedAt = performance.now();
            this.paintAim();
            const col = drop ? colAt(event) : null;
            if (col !== null) play(col);
        };
        board.addEventListener('pointerup', (event) => release(event, true));
        board.addEventListener('pointercancel', (event) => release(event, false));
        // 押したマスから盤へ押さえ直すときの知らせ（子から上がってくる）は数えない
        board.addEventListener('lostpointercapture', (event) => { if (event.target === board) release(event, false); });
    }

    paintAim() {
        document.querySelectorAll('#board [data-col]').forEach(el => el.classList.toggle('aim', this.aim?.col === Number(el.dataset.col)));
        if (!this.view?.sides) return;
        const target = this.myTurn() ? this.view.pushes.find(p => `${p.side}:${p.line}` === this.aim?.col) : null;
        document.querySelectorAll('#board [data-push]').forEach(el => el.classList.toggle('aim', this.aim?.col === el.dataset.push));
        const blind = this.blindNow(this.view) !== 'off';
        document.querySelectorAll('#board [data-sq]').forEach(el => el.classList.toggle('land', !blind && target?.sq === Number(el.dataset.sq)));
    }

    onPush(key) {
        if (!this.myTurn()) {
            const view = this.view;
            if (view && !view.over) this.toast(`${this.turnName(view) ?? this.nameOf(view.current)}の番です`);
            return;
        }
        if (this.hotseat(this.view) && performance.now() < this.lockUntil) return;
        const push = this.view.pushes?.find(p => `${p.side}:${p.line}` === key);
        if (!push) {
            music.play('error');
            this.toast('そこからは差し込めません');
            return;
        }
        this.hintCol = null;
        this.controller?.send({ type: 'push', side: push.side, line: push.line });
    }

    // ---- 操作 ----

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY), blind: chosen.blind };
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    // 出る前の結果の窓は、出さないことにする（盤を見ている間にかぶさらないように）
    cancelResult() {
        this.resultTimer?.();
        this.resultTimer = null;
        this.resultShown = true;
    }

    // 手順の見直し：画面だけを1手戻す・進める（対局と保存はそのまま）
    stepReview(step) {
        const moves = this.view && reviewMoves(this.view);
        if (!moves) return;
        const next = Math.max(0, Math.min(moves.length, (this.review ?? moves.length) + step));
        this.review = next === moves.length ? null : next;
        this.cancelResult();
        music.play('select');
        this.render();
    }

    // 分かれ目の局面へ移る（index 手目まで打ったところ）
    jumpReview(index) {
        const moves = this.view && reviewMoves(this.view);
        if (moves) this.stepReview(index - (this.review ?? moves.length));
    }

    // 見返している間だけ、分かれ目の欄を出して調べる
    updateTurning(view) {
        if (!view.over) return this.turning.reset();
        if (this.review === null) return this.turning.hide();
        return this.turning.show({ load: () => turningSteps(view), at: this.review, note: turningNote(view) });
    }

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn;
    }

    onColumn(col) {
        if (!this.myTurn()) {
            const view = this.view;
            if (view && !view.over) this.toast(`${this.turnName(view) ?? this.nameOf(view.current)}の番です`);
            return;
        }
        // 2人で1台：二度押しで、相手の分まで落とさない
        if (this.hotseat(this.view) && performance.now() < this.lockUntil) return;
        if (!this.view.moves.includes(col)) {
            music.play('error');
            this.toast('その列はいっぱいです');
            return;
        }
        this.hintCol = null;
        this.controller?.send({ type: 'drop', col });
    }

    onPop(col) {
        if (!this.myTurn() || !this.view.pops?.includes(col)) return;
        if (this.hotseat(this.view) && performance.now() < this.lockUntil) return;
        this.hintCol = null;
        this.controller?.send({ type: 'pop', col });
    }

    setHint(command) {
        this.hintCol = command?.type === 'push' ? `${command.side}:${command.line}` : command?.col ?? null;
        this.hintPop = command?.type === 'pop';
    }

    undo() {
        if (!this.controller?.undo()) return;
        this.lockUntil = 0;
        music.play('cancel');
        this.resultTimer?.();
        this.resultTimer = null;
        $('#result').close();
    }

    // ---- 目隠し ----

    // いまの場面で使う目隠し（終わったら全部見せる。オンラインでは使わない）
    blindNow(view) {
        return activeBlind(this.settings.blind, { over: view.over, online: Boolean(this.controller?.isOnline), twoPlayers: this.hotseat(view) });
    }

    cycleBlind() {
        if (!this.view || this.controller?.isOnline) return;
        const two = this.hotseat(this.view);
        this.settings.blind = nextBlind(activeBlind(this.settings.blind, { twoPlayers: two }), two);
        saveSettings(this.settings);
        music.play('select');
        this.render();
        this.toast(BLIND_LABELS[this.settings.blind]);
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const { mode, level, color, size, rule } = this.settings;
        const three = rule === 'three';
        $('#mode button[data-value="two"]').textContent = three ? '3人で対戦' : '2人で対戦';
        $('#mode button[data-value="coop"]').disabled = three;
        const labels = three ? ['1番目', '2番目', '3番目'] : ['赤（先手）', '黄（後手）', '3番目'];
        document.querySelectorAll('#color button').forEach((b, i) => { b.querySelector('span').textContent = labels[i]; });
        // 3人の CPU 戦は、打つ順を選ぶ（コマの色は順番で決まる）
        $('#color button[data-value="3"]').hidden = !three;
        $('#color').setAttribute('aria-label', three ? 'あなたの打つ順' : 'あなたのコマ');
        $('#three-note').hidden = !three;
        document.querySelectorAll('#size button').forEach(b => { b.disabled = three; });
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        // 2人で1台では「相手を隠す」は選べない
        if (mode === 'two' && this.settings.blind === 'rival') this.settings.blind = 'latest';
        mark('#blind', this.settings.blind);
        $('#blind-note').hidden = mode !== 'two';
        document.querySelectorAll('#blind button').forEach(b => { b.disabled = !blindChoices(mode === 'two').includes(b.dataset.value); });
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#size', size);
        mark('#rule', rule);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode === 'two'));
        // 協力（席が3つ）では持ち時間を使わない
        const clock = document.querySelector('.clock-setting');
        if (clock) clock.style.display = mode === 'coop' || three ? 'none' : '';
    }

    // 盤の下4段を切り取った絵。赤が斜めに4つ並んだ場面（並んだコマを金の輪で囲む）
    renderTitleArt() {
        const win = new Set([3, 9, 15, 21]);
        const cells = TITLE_ROWS.join('').split('').map((ch, i) => {
            const color = ch === 'R' ? 1 : ch === 'Y' ? 2 : 0;
            return `<span class="slot">${color ? `<span class="disc${win.has(i) ? ' win' : ''}">${discSvg(color)}</span>` : ''}</span>`;
        }).join('');
        $('#title-art').innerHTML = cells;
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>縦6段・横7列の盤に、赤と黄のコマを交互に落とします。縦・横・斜めのどれかに、自分のコマを4つ並べた方が勝ちです。赤が先手です。盤は、タイトル画面で 5列×4段・8列×7段にも変えられます（並べる数は4のまま。盤が小さいほど早く決着がつきます）。</p>
            <h3>落とし方</h3>
            <p>好きな列を選ぶと、コマがその列の一番下の空きに止まります。いっぱいの列には落とせません。</p>
            ${pic('drop')}
            ${pic('full')}
            <h3>4つ並べる</h3>
            <p>縦・横・斜めのどの向きでも、4つそろえば勝ちです。</p>
            ${pic('lines')}
            <h3>先を読む</h3>
            <p>相手に4つ並べられそうなら、その列に先に落として止めます。</p>
            ${pic('block')}
            <p>両側があいた3つは、片方を止めても、もう片方で4つになります。こうした形を作れば勝てます。</p>
            ${pic('double')}
            <h3>終わり</h3>
            <p>盤がいっぱいになっても、だれも4つ並べていなければ引き分けです。</p>
            <h3 data-tab="ミゼール">ミゼール（逆）ルール</h3>
            <p>タイトル画面の「遊び方」でミゼール（逆）を選ぶと、勝ち負けが逆になります。落とし方は同じで、縦・横・斜めのどれかに、自分のコマを<b>4つ並べてしまった方が負け</b>です。盤がいっぱいになって、だれも4つ並べていなければ引き分けです。</p>
            <p>自分の3つ並びは、4つ目を落とさされる原因になります。相手に3つ並びを作らせ、4つ目の穴に落とすしかない形に追い込みましょう。落とせる列がすべて4つ並びになるときは、どれかに落として負けます。CPU も、このルールに合わせて指します。</p>
            <h3 data-tab="変わり種">下から抜ける・四方から</h3>
            <p>「遊び方」の<b>四方から</b>は、盤の上下左右の端からコマを差し込みます（重力はありません）。コマはまっすぐ進み、次のコマの手前か、向こうの端で止まります。入口がふさがっている所からは差し込めません。4つ並べたら勝ちで、差し込める所がなくなったら引き分けです。指を置くと、止まる所に影が出ます。</p>
            <p>タイトル画面の「遊び方」で「下から抜ける」を選ぶと、自分の番に、上からコマを落とすかわりに、<b>一番下にある自分のコマを抜けます</b>（盤の下の「抜く」）。抜くと、その列のコマが1段ずつ落ちます。</p>
            <p>抜いて両方の色が同時に4つ並んだら、<b>抜いた人の勝ち</b>です。相手の色だけが並んだら、相手の勝ちです。同じ盤面で同じ人の番が3回出たら引き分けです。盤がいっぱいで、抜けるコマもないときも引き分けです。</p>
            <h3>操作</h3>
            <p>列を押すと、そこにコマを落とします。指で遊ぶときは、置いた列に落ちる先の影が出て、離すと落ちます（指をずらすと選び直せます。盤の外で離すと落ちません）。押せる列の上に▼が光ります。右上の矢印で1手戻せます（待った。CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。</p>
            <p>終わったあとは、右上の「もう一度」「結果」が使えます。名前の欄の左右の矢印で、手順を1手ずつ見返せます。CPU との1対1の勝敗は、強さごとにこの端末に残り、結果に出ます。見返している間は、下の欄の ◆ が、形勢が大きく動いた「分かれ目」です。「次の分かれ目へ」で飛ぶと、ほかによさそうだった手を盤に示します（読みは CPU と同じで、正しいとはかぎりません）。</p>
            <h3 data-tab="変わり種">3人で四目並べ</h3>
            <p>「遊び方」の<b>3人</b>は、<b>9列×7段</b>の盤に、赤 → 黄 → 緑の順で1つずつ落とします。<b>最初に4つ並べた人の勝ち</b>で、盤がいっぱいになったら引き分けです。ほかの2人のどちらが止めるかが、かけ引きになります。自分の次に打つ人の3つ並びは、自分が止めないと間に合いません。</p>
            <p>CPU 戦は、あなたと CPU 2人で、打つ順を選べます。端末1台なら3人で交代に打ちます。オンラインは、ふたりと CPU の3人です。盤の大きさ・協力・持ち時間・分かれ目は使えません。目隠し・待った・ヒント・見返しは使えます。</p>
            ${pic('three')}
            <h3 data-tab="目隠し">目隠し</h3>
            <p>タイトル画面か、対局中の目のボタンで選びます。<b>直前だけ見える</b>は、直前の手のコマだけが見えます。<b>相手を隠す</b>（CPU 戦だけ）は、自分のコマは見えたまま、相手は直前の手だけが見えます。落とせる高さの目印も出ません。終わると全部見えます。見え方だけの設定で、CPU は盤面を見て打ちます。オンライン対戦では使えません。</p>
            <h3 data-tab="協力">協力（ふたりで CPU と）</h3>
            <p>タイトル画面で「2人で協力」（オンラインはロビーの「協力して CPU と」）を選ぶと、ふたりが同じ色のコマを<strong>交互に</strong>落とし、CPU と戦います（ひとりめ → CPU → ふたりめ → CPU …）。勝ち負けはふたりいっしょです。</p>
            <p>どちらの番かは、盤の上の名前の欄に出ます。相談は声でどうぞ。先手・後手と CPU の強さは、CPU との対局と同じように選べます（オンラインは、CPU の強さをロビーで、先手を「協力の先手」で選びます）。</p>
            <p>協力では、持ち時間は使いません。</p>
            <p>オンラインで片方が部屋を出ると、その人の代わりを CPU が続けます。</p>
            <h3>CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。強いほど先の手まで読みます。ふつうは、ときどき見落とします。つよいは、終盤を最後まで読み切ります。どの強さも、自分の4つ目は必ず置きます。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        this.playEvents(view, prev);
        if (!view.over) this.review = null;
        this.updateTurning(view);
        this.renderPlayers(view);
        this.renderBoard(view);
        $('#undo').disabled = !view.canUndo;
        // ヒントと「一手戻す」はローカル対戦だけ
        $('#undo').hidden = Boolean(this.controller.isOnline);
        // 終わったら、使わない目隠しとヒントの代わりに「もう一度」「結果」を出す
        $('#blind-toggle').hidden = Boolean(this.controller.isOnline) || view.over;
        $('#blind-toggle').setAttribute('aria-pressed', String(this.settings.blind !== 'off'));
        $('#hint').hidden = Boolean(this.controller.isOnline) || view.over;
        $('#again-board').hidden = !view.over || Boolean(this.controller.lobby?.spectator);
        $('#result-open').hidden = !view.over;
        if (!view.over) this.resultShown = false;
        if (view.over && !$('#result').open && !this.resultTimer && !this.resultShown) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // 席の呼び名（CPU 戦は「あなた」「CPU」、2人で遊ぶときは「赤」「黄」）
    nameOf(seat) {
        return this.view.players[seat].name;
    }

    // 協力で、次に打つ人の呼び方（相手の番・対戦では null）。オンラインの自分は「あなた」
    turnName(view) {
        const coop = view.coop;
        if (!coop || coop.turn === null) return null;
        return this.controller?.isOnline && coop.turn === coop.you ? 'あなた' : coop.names[coop.turn];
    }

    renderPlayers(view) {
        // 名前の欄は、2人は席の順、3人は打つ順
        const seats = view.three ? [0, 1, 2].map(i => ((view.redSeat ?? 0) + i) % 3) : [0, 1];
        $('#players').classList.toggle('three', Boolean(view.three));
        // 終局のあとは、名前の欄の左右に、手順を戻す・進めるボタンを置く
        const moves = reviewMoves(view);
        const at = moves ? this.review ?? moves.length : 0;
        const step = (by, label, d, off) => moves
            ? `<button type="button" class="step" data-step="${by}" aria-label="${label}" title="${label}"${off ? ' disabled' : ''}>${chevron(d)}</button>`
            : '';
        $('#players').classList.toggle('reviewing', Boolean(moves));
        const names = seats.map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            // オンラインでは、自分の欄がどれか分かるようにする（観戦は you が null）
            const mine = Boolean(this.controller?.isOnline) && !view.coop && view.you === seat;
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${discSvg(colorIn(view, seat))}<span class="name">${mine ? 'あなた・' : ''}${escapeHtml(active && this.turnName(view) ? `${this.turnName(view)}の番` : this.nameOf(seat))}</span></div>`;
        }).join('');
        $('#players').innerHTML = step(-1, '前の手', 'M15 5l-7 7 7 7', at === 0) + names + step(1, '次の手', 'M9 5l7 7-7 7', at === moves?.length);
    }

    renderBoard(current) {
        const moves = reviewMoves(current);
        const view = reviewView(current, this.review);
        const open = new Set(this.myTurn() ? view.moves : []);
        const blind = this.blindNow(view);
        const mine = colorIn(view, view.you ?? 0);
        const anim = this.anim;
        const last = view.lastMove?.sq ?? null;
        const win = new Set(view.winLine ?? []);
        const cols = view.cols ?? 7;
        const rows = view.rows ?? 6;
        const area = $('.play-area');
        area.style.setProperty('--cols', cols);
        area.style.setProperty('--rows', rows);
        $('#rule-tag').hidden = !view.misere && !view.pop && !view.sides && !view.three;
        $('#rule-tag').textContent = view.three ? '3人：赤 → 黄 → 緑の順' : view.sides ? '四方から差し込む' : view.pop ? '下から抜ける（一番下の自分のコマ）' : '4つ並べたら負け（ミゼール）';
        area.classList.toggle('sides', Boolean(view.sides));
        $('#board').classList.toggle('sides', Boolean(view.sides));
        area.classList.toggle('popping', Boolean(view.pop));
        if (view.sides) return this.renderSides(view, { moves, blind, mine, anim, last, win, cols, rows });
        const columns = [];
        for (let col = 0; col < cols; col++) {
            const slots = [];
            for (let row = 0; row < rows; row++) {
                const sq = cellOf(row, col, cols);
                const s = view.board[sq];
                let disc = '';
                if (s && stoneVisible(blind, { mine: s === mine, latest: last === sq })) {
                    // 抜いた列は、全部のコマが1段落ちる
                    const falling = anim?.sq === sq || anim?.pop === col;
                    const from = anim?.pop === col ? 1 : row + 1;
                    const ms = fallMs(from - 1);
                    const style = falling ? `style="--fall:${from};--fall-ms:${ms}ms"` : '';
                    const winDelay = falling ? `--win-delay:${ms}ms` : '';
                    disc = `<span class="disc${falling ? ' drop' : ''}${win.has(sq) ? ' win' : ''}" ${style || (winDelay ? `style="${winDelay}"` : '')}>${discSvg(s)}${last === sq ? '<span class="last"></span>' : ''}</span>`;
                }
                slots.push(`<span class="slot${blind === 'off' && open.has(col) && dropRow(view.board, col) === row ? ' land' : ''}">${disc}</span>`);
            }
            const full = !view.moves.includes(col) && !view.over;
            const turn = this.review === null ? null : this.turning.markAt(this.review);
            const best = (open.has(col) && this.hintCol === col && !this.hintPop) || turn?.best === col ? ' recommended' : '';
            const state = `${open.has(col) ? ' open' : ''}${full ? ' full' : ''}${this.aim?.col === col ? ' aim' : ''}`;
            columns.push(`<button type="button" class="col${state}${best}" data-col="${col}" aria-label="${col + 1}列目${full ? '（いっぱい）' : ''}${turn?.best === col ? '（こちらがよかったかもしれない手）' : ''}"><span class="head" aria-hidden="true">${open.has(col) ? '<svg viewBox="0 0 24 24"><path d="M6 9l6 7 6-7z"/></svg>' : ''}</span>${slots.join('')}</button>`);
        }
        // 見直しの間の、何手目か（落とす前の▼の行は、終わると空く）
        const count = moves ? `<span class="review-count" role="status">${this.review ?? moves.length} / ${moves.length}手</span>` : '';
        $('#board').innerHTML = columns.join('') + count;
        $('#board').classList.toggle('mine', open.size > 0);
        $('#board').dataset.turn = String(colorIn(view, view.current)); // 落とす前の影の色
        this.renderPopRow(view, cols);
        this.anim = null;
    }

    // 四方から：盤のまわりの4辺に差し込み口を置く
    renderSides(view, { moves, blind, mine, anim, last, win, cols, rows }) {
        const open = new Map(this.myTurn() ? view.pushes.map(p => [`${p.side}:${p.line}`, p]) : []);
        const arrow = { top: 'M6 9l6 7 6-7z', bottom: 'M6 15l6-7 6 7z', left: 'M9 6l7 6-7 6z', right: 'M15 6l-7 6 7 6z' };
        const port = (side, line, x, y) => {
            const key = `${side}:${line}`;
            const ok = open.has(key);
            const best = ok && this.hintCol === key ? ' recommended' : '';
            return `<button type="button" class="port${best}${this.aim?.col === key ? ' aim' : ''}" data-push="${key}" style="grid-area:${y}/${x}" aria-label="${pushName(side, line)}${best ? '（おすすめ）' : ''}"${ok ? '' : ' disabled'}>${best ? '★' : `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${arrow[side]}"/></svg>`}</button>`;
        };
        const cells = [];
        for (let c = 0; c < cols; c++) cells.push(port('top', c, c + 2, 1), port('bottom', c, c + 2, rows + 2));
        for (let r = 0; r < rows; r++) cells.push(port('left', r, 1, r + 2), port('right', r, cols + 2, r + 2));
        const target = open.get(this.aim?.col);
        for (let row = 0; row < rows; row++) {
            for (let col = 0; col < cols; col++) {
                const sq = cellOf(row, col, cols);
                const s = view.board[sq];
                let disc = '';
                if (s && stoneVisible(blind, { mine: s === mine, latest: last === sq })) {
                    // 差し込んだコマは、入口から止まる所まで滑る
                    let style = '';
                    let cls = '';
                    if (anim?.sq === sq && anim.side) {
                        const { side } = anim;
                        const n = side === 'top' ? row + 1 : side === 'bottom' ? rows - row : side === 'left' ? col + 1 : cols - col;
                        const x = side === 'left' ? -n : side === 'right' ? n : 0;
                        const y = side === 'top' ? -n : side === 'bottom' ? n : 0;
                        const ms = fallMs(n - 1);
                        cls = ' slide';
                        style = `style="--sx:${x};--sy:${y};--fall-ms:${ms}ms;--win-delay:${ms}ms"`;
                    }
                    disc = `<span class="disc${cls}${win.has(sq) ? ' win' : ''}" ${style}>${discSvg(s)}${last === sq ? '<span class="last"></span>' : ''}</span>`;
                }
                const label = `${row + 1}段${col + 1}列${disc ? `（${COLOR_NAME[s]}）` : ''}`;
                cells.push(`<span class="slot${blind === 'off' && target?.sq === sq ? ' land' : ''}" data-sq="${sq}" style="grid-area:${row + 2}/${col + 2}" role="img" aria-label="${label}">${disc}</span>`);
            }
        }
        const count = moves ? `<span class="review-count" role="status">${this.review ?? moves.length} / ${moves.length}手</span>` : '';
        $('#board').innerHTML = cells.join('') + count;
        $('#board').classList.toggle('mine', open.size > 0);
        $('#board').dataset.turn = String(colorIn(view, view.current));
        this.renderPopRow(view, cols);
        this.anim = null;
    }

    // 下から抜ける：列ごとの「抜く」
    renderPopRow(view, cols) {
        const row = $('#pop-row');
        row.hidden = !view.pop;
        if (!view.pop) return;
        const pops = new Set(this.myTurn() ? view.pops : []);
        row.innerHTML = Array.from({ length: cols }, (_, col) => `<button type="button" class="pop${this.hintPop && this.hintCol === col && pops.has(col) ? ' recommended' : ''}" data-pop="${col}" aria-label="${col + 1}列目の下から抜く"${pops.has(col) ? '' : ' disabled'}>抜く</button>`).join('');
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        // 待ったで記録が縮むと、出来事の番号も戻る。戻った分は、新しい出来事として数えない
        const top = view.events.at(-1)?.seq ?? 0;
        if (top < this.lastSeq) this.lastSeq = top;
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = top || this.lastSeq;
        if (!prev || !fresh.length) return;
        const drop = [...fresh].reverse().find(e => e.type === 'drop' || e.type === 'pop');
        const popped = drop?.type === 'pop';
        // 四方からは、入口から止まる所までの距離の分
        const travel = !drop?.side ? drop?.row : drop.side === 'top' ? drop.row : drop.side === 'bottom' ? view.rows - 1 - drop.row : drop.side === 'left' ? drop.col : view.cols - 1 - drop.col;
        const dropMs = drop ? fallMs(popped ? 0 : travel) : 0;
        // 音：コマが止まったときに鳴らす。自分の手は「置く」、CPU の手のあとは自分の番（2人で遊ぶときは、どちらの手も自分の手）。終わったら勝ち負け
        const twoPlayers = this.hotseat(view);
        const wait = drop && !reduceMotion() ? dropMs * 0.85 : 0;
        // 相手が抜いた列は、盤だけでは分かりにくいので知らせる
        if (popped && !twoPlayers && drop.seat !== view.you) this.toast(`${this.nameOf(drop.seat)}が${drop.col + 1}列目を下から抜きました`);
        const ending = view.over && !prev.over;
        if (drop) {
            const mine = twoPlayers || drop.seat === view.you;
            const name = mine ? 'place' : (this.myTurn() ? 'turn' : 'notify');
            setTimeout(() => music.play(ending ? 'place' : name), wait);
        }
        if (ending) {
            this.countResult(view);
            const result = view.winner === null ? 'notify' : twoPlayers || view.winner === view.you ? 'win' : 'lose';
            const controller = this.controller; // ホームに戻る・次を始める・待ったのあとは、結果の音を鳴らさない
            setTimeout(() => { if (this.controller === controller && this.view?.over) music.play(result); }, wait + 350);
            this.recordLocalResult(view);
        }
        // 2人で1台：コマが落ちる間は、次の押しを受けない
        if (drop && twoPlayers) this.lockUntil = performance.now() + Math.max(MIN_LOCK_MS, dropMs);
        if (drop && !reduceMotion()) {
            this.anim = popped ? { pop: drop.col } : { sq: drop.sq, row: drop.row, side: drop.side };
            // コマが止まるまで、CPU の手を待たせる
            Motion.hold(dropMs + 160);
        }
    }

    // ---- 勝敗の数 ----

    // CPU と1対1の対局（この端末）の強さ。ほかは null
    recordLevel(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || view.coop || this.hotseat(view)) return null;
        const cpu = controller.game.players.find(p => p.isCPU);
        return cpu ? normalizeLevel(cpu.cpuLevel ?? 'normal') : null;
    }

    // 同じ対局（始めた時刻が同じ）は、待ったで終わり直しても1回だけ数える
    countResult(view) {
        const level = this.recordLevel(view);
        const id = this.controller?.game?.options.startedAt;
        if (!level || !id) return;
        const record = loadRecord();
        if (record.last === id) return;
        record.levels[level][view.winner === null ? 'draw' : view.winner === view.you ? 'win' : 'loss']++;
        record.last = id;
        saveJson(RECORD_KEY, record);
    }

    recordText(view) {
        const level = this.recordLevel(view);
        if (!level) return '';
        const { win, loss, draw } = loadRecord().levels[level];
        if (!win && !loss && !draw) return '';
        return `${LEVEL_NAME[level]}に ${win}勝${loss}敗${draw ? `${draw}分` : ''}`;
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const twoPlayers = this.hotseat(v);
        const winnerColor = v.winner === null ? null : colorIn(v, v.winner);
        // ミゼールで並んだ線は、負けた方のコマ
        const lineColor = v.winner === null ? null : colorIn(v, v.misere ? 1 - v.winner : v.winner);
        const title = v.winner === null ? '引き分け'
            : twoPlayers ? `${COLOR_NAME[winnerColor]}の勝ち`
                : v.coop ? (v.winner === 0 ? 'ふたりの勝ち' : 'ふたりの負け')
                : v.winner === v.you ? 'あなたの勝ち' : this.controller?.isOnline || v.three ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
        $('#result-title').textContent = title;
        $('#result-text').innerHTML = winnerColor && v.winLine
            ? `<span class="score">${discSvg(lineColor)}${v.winLine.length}つ並び${v.misere ? '（並べた方の負け）' : ''}</span>`
            : `<small>${v.drawReason === 'repeat' ? '同じ局面が3回出ました' : v.drawReason === 'stuck' ? '差し込める所がなくなりました' : '盤がいっぱいになりました'}</small>`;
        const record = this.recordText(v);
        $('#result-record').textContent = record;
        $('#result-record').hidden = !record;
        $('#result').showModal();
    }

    // ---- ヒント ----

    // おすすめの列に印を付ける（画面だけ。記録には入れず、自分が打ったら消す）
    showHint() {
        if (!this.myTurn()) return this.toast('いまはあなたの番ではありません');
        this.controller?.requestHint?.((command) => this.applyHint(command));
    }

    // 裏で読んだおすすめの手を出す
    applyHint(command) {
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.setHint(command);
        music.play('select');
        this.render();
        this.toast(command.type === 'push' ? `おすすめ：${pushName(command.side, command.line)}` : `おすすめ：${command.col + 1}列目${command.type === 'pop' ? 'を下から抜く' : ''}`);
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        // 盤（とヒントの印）を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('#board').getBoundingClientRect();
        el.style.top = board.height ? `${Math.max(8, board.top - el.offsetHeight - 8)}px` : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
    }
}

// 持ち時間の選択・対局の時計・時間切れの表示・遊び方は clock-ui.js
export default withClockUI(UI, { game: 'connect-four', notify: () => music.play('notify') });
