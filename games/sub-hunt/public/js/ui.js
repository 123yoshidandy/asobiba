/**
 * 画面（タイトル・ゲーム・回の結果・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import { VERSUS_LIMIT } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { cellName, colOf, rowOf, ringDistance, answerText, beliefOf, DIR_NAMES, SONAR_FAR } from './rules.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'sub-hunt';
const SETTINGS_KEY = 'sub-hunt.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const BEST_KEY = 'sub-hunt.best';
const SOLO_LEVELS = { easy: 'やさしい 6×6', normal: 'ふつう 7×7', strong: 'むずかしい 8×8' };
const ARROWS = { N: '↑', S: '↓', W: '←', E: '→', same: '・' };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// assist: 候補の場所を塗るか。null は、おまかせ（やさしいのときだけ塗る）
function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    return {
        mode: saved.mode === 'versus' ? 'versus' : 'solo',
        level: normalizeLevel(saved.level ?? 'easy'),
        first: saved.first === 1 ? 1 : 0,
        assist: typeof saved.assist === 'boolean' ? saved.assist : null
    };
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.selected = null;   // 選んでいる升目
        this.hint = null;
        this.seen = null;       // 前に描いた状態（音と知らせを、変わったときだけ出す）
        this.online = new NetplayLobby({
            title: '潜水艦さがし',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [{ key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        this.bindStatic();
        renderHelpPictures($('#help'));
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
            controller = new LocalGameController(setup, {
                onUpdate: () => this.onUpdate(),
                onError: (message) => {
                    music.play('error');
                    this.toast(message);
                }
            });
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
        this.selected = null;
        this.hint = null;
        this.shown = null;      // 再戦は同じ controller で始まるので、結果を出した印を消す
        this.view = controller.getView();
        this.seen = { history: this.view.history.length, rounds: this.view.results.length, mine: false };
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        if (this.view.phase === 'end') this.showResult();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, first } = this.settings;
        const me = { name: currentUser() || 'あなた', isCPU: false };
        const setup = mode === 'solo'
            ? { players: [me], options: { difficulty: level }, level }
            : { players: [me, { name: 'CPU', isCPU: true }], options: { first }, level };
        this.startGame(setup);
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY), assist: chosen.assist };
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        ['#round-result', '#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (id, key, parse) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveJson(SETTINGS_KEY, this.settings);
            this.renderSetup();
        });
        choose('#mode', 'mode', value => value);
        choose('#level', 'level', normalizeLevel);
        choose('#first', 'first', Number);
        choose('#assist', 'assist', value => value === 'on');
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
            this.online.rematch();
        });
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => this.showLog());
        $('#next-round').addEventListener('click', () => $('#round-result').close());
        $('#assist-toggle').addEventListener('click', () => {
            this.settings.assist = !this.assisting();
            saveJson(SETTINGS_KEY, this.settings);
            this.render();
        });
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            dialog.addEventListener('click', event => { if (event.target === dialog && dialog.id !== 'result') dialog.close(); });
        });
        $('#hint').addEventListener('click', () => this.showHint());
        $('#board').addEventListener('click', (event) => {
            const cell = event.target.closest('[data-cell]');
            if (cell) this.pickCell(Number(cell.dataset.cell));
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'result') return this.showResult(true);
            if (button.dataset.act === 'again') return $('#again').click();
            this.act(button.dataset.act, button.dataset.axis);
        });
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const { mode, level, first } = this.settings;
        const segment = (id, entries, current) => {
            $(id).innerHTML = entries.map(([value, label]) =>
                `<button data-value="${value}" role="radio" aria-checked="${String(value) === String(current)}" class="${String(value) === String(current) ? 'on' : ''}">${label}</button>`).join('');
        };
        segment('#mode', [['solo', 'ひとりで探す'], ['versus', 'CPU と対戦']], mode);
        segment('#level', Object.entries(mode === 'solo' ? SOLO_LEVELS : LEVELS), level);
        segment('#first', [[0, '先に探す'], [1, '先に潜る']], first);
        $('#first-row').hidden = mode !== 'versus';
        $('#level-label').textContent = mode === 'solo' ? '海' : 'CPU';
        segment('#assist', [['on', '塗る'], ['off', '塗らない']], this.assisting() ? 'on' : 'off');
    }

    // 候補の場所を塗るか
    assisting() {
        if (this.settings.assist !== null) return this.settings.assist;
        const controller = this.controller;
        const level = controller ? controller.level ?? controller.lobby?.settings?.level : this.settings.level;
        return level === 'easy';
    }

    // ---- 操作 ----

    canAct() {
        const view = this.view;
        return !!view && view.you !== null && view.turn === view.you;
    }

    pickCell(cell) {
        if (!this.canAct()) return;
        if (this.view.phase === 'move' && !this.view.moves.includes(cell)) {
            music.play('error');
            this.toast('まっすぐ1〜2マス先を選びます');
            return;
        }
        music.play('select');
        this.selected = cell;
        this.renderBoard();
        this.renderActions();
    }

    act(type, axis) {
        if (!this.canAct() || this.selected === null) return;
        const cell = this.selected;
        this.selected = null;
        this.controller.send(axis ? { type, cell, axis } : { type, cell });
    }

    showHint() {
        if (!this.canAct() || this.controller.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        this.selected = command.cell;
        this.renderBoard();
        this.renderActions();
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        const view = this.controller.getView();
        this.view = view;
        const rounds = view.results.length;
        const roundEnded = rounds > this.seen.rounds;
        const newEntry = !roundEnded && view.history.length > this.seen.history;
        const entry = roundEnded ? view.results.at(-1).history.at(-1) : newEntry ? view.history.at(-1) : null;
        if (entry) this.announce(entry);
        this.seen = { history: view.history.length, rounds, mine: this.seen.mine };
        if (roundEnded) this.selected = null;
        this.render();
        if (newEntry && entry.kind !== 'move') this.ping(entry.cell);
        const mine = this.canAct();
        if (mine && !this.seen.mine && view.phase !== 'end') music.play('turn', { delay: 0.2 });
        this.seen.mine = mine;
        if (view.phase === 'end') this.showResult();
        else if (roundEnded) this.showRoundResult();
    }

    announce(entry) {
        if (entry.kind === 'move') {
            music.play('notify');
            $('#announce').textContent = `潜水艦が${DIR_NAMES[entry.dir]}へ動きました`;
            return;
        }
        music.play(entry.answer === 'hit' ? 'gain' : entry.kind === 'charge' ? 'capture' : 'place');
        $('#announce').textContent = `${cellName(this.view.size, entry.cell)}：${answerText(entry)}`;
    }

    ping(cell) {
        if (!Motion.enabled()) return;
        const el = $(`#board [data-cell="${cell}"]`);
        el?.animate([{ boxShadow: '0 0 0 0 rgba(120, 220, 255, .9)' }, { boxShadow: '0 0 0 16px rgba(120, 220, 255, 0)' }], { duration: Motion.ms(700) });
    }

    // ---- 描く ----

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    render() {
        if (!this.view) return;
        const view = this.view;
        $('#round-info').textContent = view.solo ? SOLO_LEVELS[view.difficulty] : `第${view.round + 1}回/2`;
        this.renderStatus();
        this.renderBoard();
        this.renderActions();
        const assist = $('#assist-toggle');
        assist.textContent = this.assisting() ? '候補：塗る' : '候補：塗らない';
        assist.setAttribute('aria-pressed', String(this.assisting()));
    }

    renderStatus() {
        const view = this.view;
        let text;
        if (view.solo) {
            const best = loadJson(BEST_KEY, {})?.[view.difficulty];
            text = `<b>${view.turns}手目</b>${best ? `<span class="muted">最少 ${best}手</span>` : ''}`;
        } else {
            const first = view.results[0];
            const target = first ? `<span class="muted">${escapeHtml(this.nameOf(first.searcher))}は${first.found ? `${first.turns}手` : '見つけられず'}</span>` : '';
            text = `<span>探す：<b>${escapeHtml(this.nameOf(view.searcher))}</b> ${view.turns}/${view.limit}手</span>${target}`;
        }
        $('#status').innerHTML = text;
        const last = view.history.at(-1);
        const query = view.history.findLast(e => e.kind !== 'move');
        const parts = [];
        if (query) parts.push(`${cellName(view.size, query.cell)} → ${answerText(query)}`);
        if (last?.kind === 'move') parts.push(`潜水艦は${DIR_NAMES[last.dir]}へ`);
        $('#last').textContent = parts.join('／') || (view.phase === 'place' ? '潜水艦が潜る場所を決めています' : '升目を選んで、調べ方を押します');
    }

    // 升目に出す印。1人用は潜水艦が動かないので全部、対戦は最後に調べた分だけ
    marks() {
        const view = this.view;
        const entries = view.phase === 'end' && !view.solo ? [] : view.history.filter(e => e.kind !== 'move');
        const shown = view.solo ? entries : entries.slice(-1);
        const marks = new Map();
        for (const e of shown) {
            const text = e.kind === 'sonar' ? (e.answer >= SONAR_FAR ? `${SONAR_FAR}+` : String(e.answer))
                : e.kind === 'bearing' ? ARROWS[e.answer]
                    : { hit: '命中', near: '近', miss: '✕' }[e.answer];
            marks.set(e.cell, { kind: e.kind, text });
        }
        return marks;
    }

    renderBoard() {
        const view = this.view;
        const { size } = view;
        const candidates = this.assisting() && view.phase !== 'end' && view.phase !== 'place' ? beliefOf(size, view.history) : null;
        const marks = this.marks();
        const sonar = view.history.findLast(e => e.kind !== 'move');
        const ring = sonar?.kind === 'sonar' && sonar.answer > 0 ? sonar : null;
        const canAct = this.canAct();
        const hint = this.hint && !this.controller?.isOnline && this.hint.at === this.controller?.game.commands.length ? this.hint.command : null;
        const board = $('#board');
        board.style.setProperty('--size', size);
        let html = '<span></span>' + Array.from({ length: size }, (_, x) => `<span class="axis" aria-hidden="true">${'ABCDEFGH'[x]}</span>`).join('');
        for (let cell = 0; cell < size * size; cell++) {
            if (colOf(size, cell) === 0) html += `<span class="axis" aria-hidden="true">${rowOf(size, cell) + 1}</span>`;
            const classes = ['cell'];
            const labels = [cellName(size, cell)];
            if (candidates && candidates[cell] > 0) { classes.push('cand'); labels.push('候補'); }
            if (ring && ringDistance(size, ring.cell, cell) === ring.answer) classes.push('ring');
            if (view.moves.includes(cell)) { classes.push('dest'); labels.push('進める'); }
            if (view.track.includes(cell)) classes.push('track');
            let content = '';
            const mark = marks.get(cell);
            if (mark) { content = `<span class="mark ${mark.kind}">${mark.text}</span>`; labels.push(mark.text); }
            if (view.sub === cell) { content += '<svg class="boat" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 15c0-2.2 2-4 4.5-4H10V7h4v4h2.5c2.5 0 4.5 1.8 4.5 4s-2 4-4.5 4h-9C5 19 3 17.200 3 15zM12 7V4h3"/></svg>'; labels.push('潜水艦'); }
            if (this.selected === cell && canAct) classes.push('selected');
            if (hint?.cell === cell) classes.push('recommended');
            html += `<button type="button" class="${classes.join(' ')}" data-cell="${cell}" aria-label="${labels.join(' ')}" aria-pressed="${this.selected === cell}">${content}</button>`;
        }
        board.innerHTML = html;
    }

    renderActions() {
        const view = this.view;
        const el = $('#actions');
        const hint = this.hint && !this.controller?.isOnline && this.hint.at === this.controller?.game.commands.length ? this.hint.command : null;
        if (!hint) this.hint = null;
        $('#hint').hidden = Boolean(this.controller?.isOnline);
        $('#hint').disabled = !this.canAct();
        const label = (text) => `<div class="act-label">${text}</div>`;
        const chosen = this.selected === null ? '' : `${cellName(view.size, this.selected)}：`;
        const button = (act, text, axis) => {
            const on = hint && hint.type === act && (!axis || hint.axis === axis);
            return `<button type="button" class="btn ${act === 'charge' || act === 'place' || act === 'move' ? 'primary' : 'secondary'} ${on ? 'recommended' : ''}" data-act="${act}" ${axis ? `data-axis="${axis}"` : ''} ${this.selected === null ? 'disabled' : ''}>${text}</button>`;
        };
        let html;
        if (view.phase === 'end') {
            const again = view.you === null ? '' : '<button type="button" class="btn primary" data-act="again">もう一度</button>';
            html = `${label('')}<div class="act-buttons"><button type="button" class="btn secondary" data-act="result">結果</button>${again}</div>`;
        } else if (!this.canAct()) {
            html = label(`<span class="muted">${view.you === null ? '観戦中：' : ''}${escapeHtml(this.nameOf(view.turn))}の番</span>`);
        } else if (view.phase === 'place') {
            html = `${label(`${chosen}潜る場所を選びます`)}<div class="act-buttons">${button('place', 'ここに潜る')}</div>`;
        } else if (view.phase === 'move') {
            html = `${label(`${chosen}進む先を選びます（点線の升目）`)}<div class="act-buttons">${button('move', 'ここへ進む')}</div>`;
        } else {
            html = `${label(`${chosen || '升目を選んで、'}調べ方を押します`)}<div class="act-buttons tools">${button('sonar', 'ソナー')}${button('bearing', '左右', 'x')}${button('bearing', '上下', 'y')}${button('charge', '爆雷')}</div>`;
        }
        el.innerHTML = html;
    }

    // ---- ダイアログ ----

    showLog() {
        const logs = this.view?.logs ?? [];
        $('#log').innerHTML = logs.map(text => `<li class="${/^第\d+回/.test(text) ? 'head' : ''}">${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    resultText(result) {
        return result.found ? `${result.turns}手で発見` : `${result.turns}手で見つけられず`;
    }

    showRoundResult() {
        const result = this.view.results[0];
        $('#round-title').textContent = '第1回の結果';
        $('#round-summary').textContent = `${this.nameOf(result.searcher)}は${this.resultText(result)}。役を入れ替えます。${result.found ? `次は${result.turns}手以内で見つければ、引き分けか勝ちです` : `次は${VERSUS_LIMIT}手以内で見つければ勝ちです`}`;
        $('#round-result').showModal();
    }

    record() {
        const view = this.view;
        const controller = this.controller;
        if (controller.isOnline) return '';
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recorded?.id === id) return this.recorded.note;
        let note = '';
        if (view.solo) {
            const best = loadJson(BEST_KEY, {}) ?? {};
            const turns = view.turns;
            if (!best[view.difficulty] || turns < best[view.difficulty]) {
                best[view.difficulty] = turns;
                saveJson(BEST_KEY, best);
                note = '最少の手数を更新しました';
            } else note = `最少は${best[view.difficulty]}手`;
            recordResult({ game: GAME, id, outcome: 'win' });
        } else {
            recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, 2) });
        }
        this.recorded = { id, note };
        return note;
    }

    showResult(again = false) {
        const view = this.view;
        const note = this.record();
        if ($('#result').open || (!again && this.shown === this.controller)) return;
        this.shown = this.controller;
        if ($('#round-result').open) $('#round-result').close();
        if (view.solo) {
            $('#result-title').textContent = `${view.turns}手で見つけた`;
            $('#result-summary').textContent = note;
        } else {
            $('#result-title').textContent = view.winners.length > 1 ? '引き分け' : view.you === null ? `${view.players[view.winners[0]].name}の勝ち` : view.winners[0] === view.you ? 'あなたの勝ち' : '相手の勝ち';
            $('#result-summary').innerHTML = view.results.map(r => `<div>${escapeHtml(this.nameOf(r.searcher))}：${this.resultText(r)}</div>`).join('');
        }
        $('#again').hidden = view.you === null;
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}
