/**
 * 画面の流れ（タイトル・ゲーム・端末を渡す・ヒントの入力・結果・履歴・遊び方）。盤の描き方は board.js
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import { OPTIONS, MAX_CLUE } from './game.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import { CLUE_WORDS } from './words.js';
import * as Board from './board.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { createSeed } from './random.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';

const GAME = 'word-partners';
const TAP_GUARD_MS = 400;
const SETTINGS_KEY = 'word-partners.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const MODES = [{ value: 'cpu', label: 'CPU と' }, { value: 'pair', label: '1台で2人' }];

const $ = (selector) => document.querySelector(selector);

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    const settings = { level: normalizeLevel(saved.level), mode: saved.mode === 'pair' ? 'pair' : 'cpu' };
    OPTIONS.forEach(o => { settings[o.key] = o.values.some(v => v.value === saved[o.key]) ? saved[o.key] : o.default; });
    return settings;
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.hint = null;
        this.picked = null;
        this.draft = { word: '', count: 2 };
        this.online = new NetplayLobby({
            title: 'コードネーム：デュエット',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1100,
            minPlayers: 2,
            maxPlayers: 2,
            allowCpu: false,
            settings: OPTIONS.map(o => ({ key: o.key, label: o.label, options: o.values })),
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => this.onError(message),
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        this.bindStatic();
        $('#title-art').innerHTML = Board.titleArt();
    }

    onError(message) {
        music.play('error');
        this.toast(message);
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.stopGame();
        $('#screen-game').hidden = true;
        $('#screen-title').hidden = false;
        $('#resume').hidden = !peekSavedGame();
        $('#start').className = $('#resume').hidden ? 'btn primary' : 'btn secondary';
        $('#online-button').hidden = !this.online.available;
        this.renderSetup();
    }

    startGame(setup) {
        let controller;
        try {
            controller = new LocalGameController(setup, { onUpdate: () => this.onUpdate(), onError: (message) => this.onError(message) });
        } catch (error) {
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
    }

    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        else document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.hint = null;
        this.picked = null;
        this.lookedAt = null;
        this.draft = { word: '', count: 2 };
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.onUpdate();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const pair = this.settings.mode === 'pair';
        const players = pair
            ? [{ name: '1人目', isCPU: false }, { name: '2人目', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: '相棒', isCPU: true }];
        this.startGame({ players, options: { tokens: this.settings.tokens, seed: createSeed() }, level: this.settings.level });
    }

    // 「もう一度」：終わった対局を始めたときの設定で始める
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = loadSettings(START_KEY);
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
        return undefined;
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        this.view = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('#setup-rows').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[button.closest('[data-key]').dataset.key] = button.dataset.value;
            saveJson(SETTINGS_KEY, this.settings);
            this.renderSetup();
        });
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startGame(saved);
            else {
                notifyBrokenSave();
                this.showTitle();
            }
        });
        $('#again').addEventListener('click', () => {
            if (!this.controller?.isOnline) return this.playAgain();
            $('#result').close();
            return this.online.rematch();
        });
        $('#result-look').addEventListener('click', () => {
            this.lookedAt = this.controller;
            $('#result').close();
            this.render();
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => {
            if (!this.view) return;
            $('#log').innerHTML = Board.historyLines(this.view).map(line => `<li>${line}</li>`).join('') || '<li>まだヒントはありません</li>';
            $('#log-dialog').showModal();
        });
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });
        $('#hint').addEventListener('click', () => this.showHint());
        $('#reveal').addEventListener('click', (event) => {
            // 渡す画面が出た直後の2回目の押しで、次の人の分を見せない（キーボードは detail が 0）
            if (event.detail > 0 && performance.now() - this.coveredAt < TAP_GUARD_MS) return;
            this.controller?.reveal?.();
        });
        $('#table').addEventListener('click', (event) => {
            const cell = event.target.closest('[data-cell]');
            if (!cell || cell.getAttribute('aria-disabled') === 'true') return;
            // 取り消せないので、1回目は選ぶだけ。下の「選ぶ」か、同じ札をもう1回で決める
            const index = Number(cell.dataset.cell);
            if (this.picked === index) return this.send({ type: 'guess', index });
            this.picked = index;
            music.play('select');
            return this.render();
        });
        $('#actions').addEventListener('click', (event) => {
            const el = event.target.closest('button[data-act]');
            if (!el) return;
            const act = el.dataset.act;
            if (act === 'clue') this.openClue();
            else if (act === 'guess' && this.picked !== null) this.send({ type: 'guess', index: this.picked });
            else if (act === 'stop') this.send({ type: 'stop' });
            else if (act === 'result') $('#result').showModal();
            else if (act === 'again') $('#again').click();
        });
        $('#clue-list').addEventListener('click', (event) => {
            const chip = event.target.closest('button[data-word]');
            if (!chip) return;
            this.draft.word = chip.dataset.word;
            $('#clue-free').value = '';
            this.renderClue();
        });
        $('#clue-free').addEventListener('input', () => {
            this.draft.word = $('#clue-free').value.trim();
            this.renderClue();
        });
        $('#count-down').addEventListener('click', () => this.stepCount(-1));
        $('#count-up').addEventListener('click', () => this.stepCount(1));
        $('#clue-send').addEventListener('click', () => {
            if (!this.draft.word) return;
            const command = { type: 'clue', word: this.draft.word, count: this.draft.count };
            $('#clue-dialog').close();
            this.send(command);
        });
        // 1台で2人のときは、画面を離れたら色を隠す
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden || this.controller?.mode !== 'pair') return;
            this.controller.holder = null;
            this.onUpdate();
        });
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const rows = [
            { key: 'mode', label: '遊び方', values: MODES },
            ...OPTIONS,
            ...(this.settings.mode === 'cpu' ? [{ key: 'level', label: '相棒', values: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }] : [])
        ];
        $('#setup-rows').innerHTML = rows.map(row => `<div class="row"><span class="row-label">${row.label}</span>
            <div class="segment" data-key="${row.key}" role="radiogroup" aria-label="${row.label}">${row.values.map(v => {
        const on = v.value === this.settings[row.key];
        return `<button type="button" data-value="${v.value}" ${row.key === 'level' ? `data-level="${v.value}"` : ''} role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${v.label}</button>`;
    }).join('')}</div></div>`).join('');
    }

    // ---- 操作 ----

    canAct() {
        const view = this.view;
        return !!view && view.phase !== 'end' && view.you !== null && view.actors.includes(view.you);
    }

    send(command) {
        if (!this.canAct()) return;
        this.hint = null;
        this.picked = null;
        this.draft = { word: '', count: 2 };
        this.controller.send(command);
    }

    // CPU の相棒は表の言葉しか分からないので、自由な言葉は人どうしのときだけ
    freeAllowed() {
        return Boolean(this.view) && !this.view.players.some(p => p.isCPU);
    }

    openClue() {
        if (!this.canAct()) return;
        $('#clue-free').value = '';
        $('#clue-free-row').hidden = !this.freeAllowed();
        this.renderClue();
        $('#clue-dialog').showModal();
    }

    stepCount(step) {
        this.draft.count = Math.min(9, Math.max(1, this.draft.count + step));
        this.renderClue();
    }

    renderClue() {
        const view = this.view;
        const { word, count } = this.draft;
        $('#clue-list').innerHTML = CLUE_WORDS.filter(w => Board.canClue(view, w))
            .map(w => `<button type="button" class="chip ${w === word ? 'on' : ''}" data-word="${w}" aria-pressed="${w === word}">${w}</button>`).join('');
        $('#count-value').textContent = `${count}枚`;
        const bad = word && (!Board.canClue(view, word) || [...word].length > MAX_CLUE);
        $('#clue-send').disabled = !word || Boolean(bad);
        $('#clue-send').textContent = bad ? '場の言葉は使えません' : word ? `「${word}」${count}枚で出す` : 'ヒントを選んでください';
    }

    showHint() {
        if (!this.canAct() || this.controller.isOnline) return;
        const command = this.controller?.requestHint?.();
        if (!command) return;
        music.play('select');
        this.picked = null;
        this.hint = command;
        if (command.type === 'clue') this.draft = { word: command.word, count: command.count };
        this.render();
    }

    hintText(command) {
        if (command.type === 'clue') return `ヒント「${command.word}」${command.count}枚`;
        if (command.type === 'stop') return 'ここで終わる';
        return `「${this.view.words[command.index]}」を選ぶ`;
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        const before = this.view;
        const view = this.controller.getView();
        this.view = view;
        const moved = before && (view.history.length !== before.history.length || view.count !== before.count || view.phase !== before.phase || view.giver !== before.giver);
        if (!before || moved || !this.canAct()) { this.picked = null; this.hint = null; }
        this.recordLocalResult(view);
        this.render();
        if (before) this.effects(before, view);
        if (view.phase === 'end' && !$('#result').open) this.showResult();
    }

    effects(before, view) {
        if (view.phase === 'end' && before.phase !== 'end') {
            music.play(view.result === 'win' ? 'win' : 'lose');
            return;
        }
        const picks = (v) => v.history.reduce((n, h) => n + h.picks.length, 0);
        if (picks(view) > picks(before)) {
            const last = view.history.at(-1).picks.at(-1) ?? view.history.at(-2)?.picks.at(-1);
            music.play(last?.color === 'G' ? 'gain' : 'cancel');
        } else if (view.history.length > before.history.length) music.play('notify');
    }

    render() {
        const view = this.view;
        if (!view) return;
        const waiting = this.controller.isOnline ? null : this.controller.waitingFor();
        const cover = waiting !== null;
        if (cover && !this.covered) this.coveredAt = performance.now();
        this.covered = cover;
        if (cover) document.querySelectorAll('#clue-dialog[open], #log-dialog[open]').forEach(d => d.close());
        $('#cover').hidden = !cover;
        $('#play').hidden = cover;
        $('#mode-info').textContent = view.phase === 'end' ? '終了' : Board.info(view);
        $('#hint').hidden = Boolean(this.controller.isOnline);
        $('#open-log').disabled = cover;
        const can = this.canAct();
        $('#hint').disabled = !can;
        if (cover) {
            // 渡している間は、盤もヒントの下書きも残さない
            $('#table').innerHTML = '';
            $('#clue-list').innerHTML = '';
            $('#cover-text').textContent = `${view.players[waiting].name}に端末を渡してください`;
            return;
        }
        $('#status').textContent = Board.status(view);
        $('#table').innerHTML = Board.gridHtml(view, { can, picked: this.picked, hint: this.hint });
        const advice = this.hint ? `<div class="advice">おすすめ：<b>${Board.escapeHtml(this.hintText(this.hint))}</b></div>` : '';
        const last = view.history.filter(h => h.picks.length).at(-1);
        const result = { G: '当たり', N: '外れ', K: '危険' };
        const trail = last ? `<div class="last">前：「${Board.escapeHtml(last.word)}」${last.picks.map(p => `${view.words[p.index]}＝${result[p.color]}`).join('、')}</div>` : '';
        $('#message').innerHTML = `${advice || trail}<div>${Board.message(view, can)}</div>`;
        let actions;
        if (view.phase === 'end') {
            actions = view.you === null ? '<span class="act-label">終わりました</span>'
                : '<button type="button" class="btn secondary" data-act="result">結果</button><button type="button" class="btn primary" data-act="again">もう一度</button>';
        } else if (!can) actions = '<span class="act-label">相手を待っています</span>';
        else if (view.phase === 'clue') actions = '<button type="button" class="btn primary" data-act="clue">ヒントを出す</button>';
        else {
            const word = this.picked === null ? null : view.words[this.picked];
            const made = view.history.at(-1).picks.length > 0;
            actions = `<button type="button" class="btn primary" data-act="guess" ${word ? '' : 'disabled'}>${word ? `「${word}」に決める` : '札を選ぶ'}</button>
                <button type="button" class="btn secondary" data-act="stop" ${made ? '' : 'disabled'}>ここで終わる</button>`;
        }
        $('#actions').innerHTML = actions;
    }

    // ---- 結果 ----

    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || view.phase !== 'end' || controller.mode !== 'cpu') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: view.result === 'win' ? 'win' : 'loss' });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return;
        const view = this.view;
        $('#result-title').textContent = view.result === 'win' ? '成功！' : '失敗…';
        $('#result-note').textContent = Board.message(view, false);
        $('#result-list').innerHTML = `<li><span class="r-name">当てた味方</span><span class="r-card">${view.count} / 15</span></li>
            <li><span class="r-name">使った手数</span><span class="r-card">${view.used} / ${view.tokens}</span></li>`;
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
    }
}
