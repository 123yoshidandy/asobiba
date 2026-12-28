/**
 * 画面（タイトル・対局・結果・記録・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 自分の面を大きく、相棒の面を小さく出す。小さい面を押すと入れ替わる
 */

import { PLAYERS, SEATS, seatName, BOARD_NAMES } from './game.js';
import { indexOf } from './game-view.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { loadRecords } from './records.js';
import { pieceSvg, PIECE_NAME } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'tandem-chess.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1400;
const HAND = ['p', 'n', 'b', 'r', 'q'];
const FILES = 'abcdefgh';

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const nameOfSquare = (index) => FILES[index % 8] + (8 - Math.floor(index / 8));

const loadSettings = (key = SETTINGS_KEY) => ({ level: normalizeLevel(loadJson(key, {})?.level) });

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.lastSeq = 0;
        this.focus = 0;            // 大きく出している面
        this.selected = null;      // 選んでいる駒（升の名前か 'N@'）
        this.hintCommand = null;
        this.resultTimer = null;
        this.resultClosed = false;
        this.bindStatic();
        this.online = new NetplayLobby({
            title: 'タンデムチェス',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
            minPlayers: PLAYERS,
            maxPlayers: PLAYERS,
            settings: [{ key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }],
            onStart: (controller) => this.begin(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => this.showTitle()
        });
        renderHelpPictures($('#help'));
        $('#title-art').innerHTML = `<span>${pieceSvg('N')}</span><i>⇄</i><span>${pieceSvg('n')}</span>`;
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
        this.begin(controller);
    }

    begin(controller) {
        if (this.controller !== controller) this.stopGame();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0;
        this.focus = SEATS[this.view.you ?? 0].board;
        this.selected = null;
        this.hintCommand = null;
        this.resultClosed = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.afterRender();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { level } = this.settings;
        const cpu = (name) => ({ name, isCPU: true, cpuLevel: level });
        this.startGame({ players: [{ name: currentUser() || 'あなた', isCPU: false }, cpu('CPU1'), cpu('相棒CPU'), cpu('CPU2')] });
    }

    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = loadSettings(START_KEY);
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        this.resultTimer?.();
        this.resultTimer = null;
        this.resultClosed = false;
        if ($('#result').open) $('#result').close();
    }

    bindStatic() {
        $('#level').addEventListener('click', (event) => {
            const level = event.target.closest('button[data-level]')?.dataset.level;
            if (!level) return;
            this.settings = { level };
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
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result').addEventListener('close', () => {
            if (!this.controller || $('#result').open || this.view?.phase !== 'end') return;
            this.resultClosed = true;
            this.renderStatus();
        });
        $('#again').addEventListener('click', () => this.again());
        $('#status').addEventListener('click', (event) => {
            const act = event.target.closest('[data-end]')?.dataset.end;
            if (act === 'result') $('#result').showModal();
            else if (act === 'again') this.again();
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-records').addEventListener('click', () => this.showRecords());
        $('#open-log').addEventListener('click', () => this.showLog());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#undo').addEventListener('click', () => {
            this.selected = null;
            this.hintCommand = null;
            this.controller?.undo?.();
        });
        $('#mini').addEventListener('click', () => {
            this.focus = 1 - this.focus;
            this.selected = null;
            this.render();
        });
        $('#board').addEventListener('click', (event) => {
            const square = event.target.closest('[data-sq]')?.dataset.sq;
            if (square) this.tapSquare(square);
        });
        $('#hand-mine').addEventListener('click', (event) => {
            const type = event.target.closest('button[data-hand]')?.dataset.hand;
            if (!type || !this.canActHere()) return;
            const from = `${type.toUpperCase()}@`;
            this.selected = this.selected === from ? null : from;
            this.render();
        });
        $('#promotion').addEventListener('click', (event) => {
            const promo = event.target.closest('button[data-promo]')?.dataset.promo;
            const pending = this.pending;
            this.pending = null;
            $('#promotion').close();
            if (promo && pending) this.controller?.send({ type: 'move', ...pending, promo });
        });
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    again() {
        if (!this.controller?.isOnline) return this.playAgain();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.online.rematch();
    }

    renderSetup() {
        const { level } = this.settings;
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) =>
            `<button type="button" data-level="${key}" role="radio" aria-checked="${key === level}" class="${key === level ? 'on' : ''}">${label}</button>`).join('');
        const record = loadRecords()[level];
        $('#best-line').textContent = record.plays === 0 ? '' : `${record.wins}勝 / ${record.plays}回`;
    }

    // ---- 操作 ----

    myTurn() {
        const view = this.view;
        return !!view && view.phase !== 'end' && view.you !== null && view.turn === view.you;
    }

    // 大きく出している面が自分の面で、自分の番
    canActHere() {
        return this.myTurn() && SEATS[this.view.you].board === this.focus;
    }

    movesFrom(from) {
        return this.view.legal.filter(uci => uci.startsWith(from));
    }

    tapSquare(square) {
        if (!this.canActHere()) return;
        if (this.selected) {
            const found = this.movesFrom(this.selected).filter(uci => uci.slice(2, 4) === square);
            if (found.length > 0) {
                const command = { from: this.selected, to: square };
                this.selected = null;
                this.hintCommand = null;
                if (found.length > 1) return this.askPromotion(command);
                return this.controller.send({ type: 'move', ...command, ...(found[0][4] ? { promo: found[0][4] } : {}) });
            }
        }
        this.selected = this.selected !== square && this.movesFrom(square).length ? square : null;
        this.render();
    }

    askPromotion(command) {
        this.pending = command;
        const white = SEATS[this.view.you].color === 0;
        $('#promotion-list').innerHTML = ['q', 'r', 'b', 'n'].map(p =>
            `<button type="button" data-promo="${p}" aria-label="${PIECE_NAME[p]}">${pieceSvg(white ? p.toUpperCase() : p)}</button>`).join('');
        this.render();
        $('#promotion').showModal();
    }

    showHint() {
        const command = this.controller?.hint();
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintCommand = command;
        this.focus = SEATS[this.view.you].board;
        this.selected = command.from;
        this.render();
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        const before = this.view;
        this.view = this.controller.getView();
        const view = this.view;
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = view.events.at(-1)?.seq ?? 0;
        this.selected = null;
        this.hintCommand = null;
        this.pending = null;
        if ($('#promotion').open) $('#promotion').close();
        if (view.phase !== 'end') this.resultClosed = false;
        // 自分の番が来たら、自分の面に戻す
        if (this.myTurn() && before?.turn !== view.turn) this.focus = SEATS[view.you].board;
        this.sounds(fresh);
        this.render();
        this.afterRender();
    }

    sounds(events) {
        const view = this.view;
        const move = events.filter(e => e.type === 'move').at(-1);
        if (move) {
            music.play(move.check ? 'notify' : move.given ? 'capture' : 'place');
            if (move.given && move.seat % 2 === (view.you ?? 0) % 2) this.toast(`${this.nameOf((move.seat + 2) % PLAYERS)}に${PIECE_NAME[move.given]}が渡った`);
        }
        const waiting = events.find(e => e.type === 'wait');
        if (waiting) this.toast(`${this.nameOf(waiting.seat)}は駒を待つ`);
        const end = events.find(e => e.type === 'end');
        if (end) music.play(view.winners.includes(view.you) ? 'win' : 'lose');
        else if (this.myTurn()) music.play('turn');
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat]?.name ?? '';
    }

    afterRender() {
        if (this.view.phase === 'end' && !$('#result').open && !this.resultClosed) {
            this.recordLocalResult(this.view);
            this.resultTimer?.();
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // ---- 描く ----

    // 面 index を、大きく（interactive）か小さく出す
    boardHtml(index, interactive) {
        const view = this.view;
        const board = view.boards[index];
        // 自分の組の色を下にする
        const flip = this.bottomColor(index) === 1;
        const targets = interactive && this.selected ? this.movesFrom(this.selected).map(uci => indexOf(uci.slice(2, 4))) : [];
        const selected = interactive && this.selected && this.selected[1] !== '@' ? indexOf(this.selected) : null;
        const hintTo = interactive && this.hintCommand ? indexOf(this.hintCommand.to) : null;
        let html = '';
        for (let n = 0; n < 64; n++) {
            const i = flip ? 63 - n : n;
            const code = board.cells[i];
            const cls = ['sq', (Math.floor(i / 8) + (i % 8)) % 2 ? 'dark' : 'light'];
            if (board.last && (board.last.from === i || board.last.to === i)) cls.push('last');
            if (board.check === i) cls.push('check');
            if (selected === i) cls.push('selected');
            if (targets.includes(i)) cls.push(code ? 'take' : 'target');
            if (hintTo === i) cls.push('recommended');
            const piece = code ? pieceSvg(code) : '';
            const label = `${nameOfSquare(i)}${code ? ` ${code === code.toUpperCase() ? '白' : '黒'}の${PIECE_NAME[code.toLowerCase()]}` : ''}`;
            html += interactive
                ? `<button type="button" class="${cls.join(' ')}" data-sq="${nameOfSquare(i)}" aria-label="${label}">${piece}</button>`
                : `<span class="${cls.join(' ')}">${piece}</span>`;
        }
        return html;
    }

    bottomColor(index) {
        const team = (this.view.you ?? 0) % 2;
        return SEATS[team].board === index ? SEATS[team].color : SEATS[team + 2].color;
    }

    seatAt(board, color) {
        return SEATS.findIndex(s => s.board === board && s.color === color);
    }

    handHtml(board, color, interactive) {
        const counts = this.view.boards[board].pockets[color];
        return HAND.map((type, i) => {
            const n = counts[i];
            if (n === 0) return '';
            const code = color === 0 ? type.toUpperCase() : type;
            const on = interactive && this.selected === `${type.toUpperCase()}@`;
            const hint = interactive && this.hintCommand?.from === `${type.toUpperCase()}@`;
            const inner = `${pieceSvg(code)}${n > 1 ? `<b>${n}</b>` : ''}`;
            return interactive
                ? `<button type="button" class="hand-piece${on ? ' selected' : ''}${hint ? ' recommended' : ''}" data-hand="${type}" aria-label="持ち駒の${PIECE_NAME[type]}${n}枚">${inner}</button>`
                : `<span class="hand-piece" aria-label="${PIECE_NAME[type]}${n}枚">${inner}</span>`;
        }).join('');
    }

    tagHtml(seat) {
        const view = this.view;
        const p = view.players[seat];
        const mate = seat % 2 === (view.you ?? 0) % 2;
        return `<span class="tag${view.turn === seat ? ' cur' : ''}${mate ? ' team' : ''}"><i class="dot c${SEATS[seat].color}"></i><span class="tag-name">${escapeHtml(p.name)}</span></span>`;
    }

    render() {
        const view = this.view;
        if (!view) return;
        const local = !this.controller?.isOnline;
        $('#hint').hidden = !local;
        $('#undo').hidden = !local;
        $('#undo').disabled = !this.controller?.canUndo?.();
        $('#move-count').innerHTML = view.phase === 'end' ? '<b>終了</b>' : `<b>${view.moveCount}</b><small>／${view.maxMoves}手</small>`;
        const big = this.focus;
        const small = 1 - big;
        const bottom = this.bottomColor(big);
        $('#board').innerHTML = this.boardHtml(big, true);
        $('#board').setAttribute('aria-label', `${BOARD_NAMES[big]}面`);
        $('#name-top').innerHTML = this.tagHtml(this.seatAt(big, 1 - bottom));
        $('#name-bottom').innerHTML = this.tagHtml(this.seatAt(big, bottom));
        $('#hand-theirs').innerHTML = this.handHtml(big, 1 - bottom, false);
        $('#hand-mine').innerHTML = this.handHtml(big, bottom, this.canActHere() && SEATS[view.you].color === bottom);
        const smallBottom = this.bottomColor(small);
        $('#mini-board').innerHTML = this.boardHtml(small, false);
        $('#mini').setAttribute('aria-label', `${BOARD_NAMES[small]}面を大きく出す`);
        $('#mini').classList.toggle('cur', view.turn !== null && SEATS[view.turn].board === small);
        const side = (color) => `<div class="side">${this.tagHtml(this.seatAt(small, color))}<span class="mini-hand">${this.handHtml(small, color, false)}</span></div>`;
        $('#mini-info').innerHTML = `<b class="mini-title">${BOARD_NAMES[small]}面<small>押すと入れ替え</small></b>${side(1 - smallBottom)}${side(smallBottom)}`;
        this.renderStatus();
    }

    renderStatus() {
        const view = this.view;
        const el = $('#status');
        if (view.phase === 'end') {
            const spectator = view.you === null;
            el.innerHTML = this.resultClosed
                ? `<button type="button" class="btn secondary" data-end="result">結果</button>${spectator ? '' : '<button type="button" class="btn primary" data-end="again">もう一度</button>'}`
                : '';
            return;
        }
        let text = `${this.nameOf(view.turn)}の番（${seatName(view.turn)}）`;
        if (this.myTurn()) {
            const own = SEATS[view.you].board;
            const check = view.boards[own].check !== null;
            text = this.focus !== own ? `あなたの番（小さい${BOARD_NAMES[own]}面を押して戻る）` : check ? '王手！あなたの番' : `あなたの番（${seatName(view.you)}）`;
        }
        el.textContent = text;
    }

    // ---- 結果と記録 ----

    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !controller.game) return;
        recordResult({
            game: GAME,
            id: `${GAME}-${controller.game.options.seed}`,
            outcome: outcomeFromWinners(view.winners, view.you, view.players.length)
        });
    }

    reasonText(view) {
        if (view.reason === 'mate') return `${BOARD_NAMES[view.endBoard]}面で詰み`;
        if (view.reason === 'stale') return `${BOARD_NAMES[view.endBoard]}面で指す手がなくなった`;
        return '手数の上限。駒の点で決めた';
    }

    showResult() {
        const view = this.view;
        if (!view || view.phase !== 'end' || $('#result').open || this.resultClosed) return;
        const team = view.winnerTeam;
        $('#result-title').textContent = team === null ? '引き分け' : view.winners.includes(view.you) ? 'あなたの組の勝ち！' : view.you === null ? `${view.players[team].name}の組の勝ち` : '相手の組の勝ち';
        $('#result-reason').textContent = this.reasonText(view);
        $('#again').hidden = view.you === null;   // 観戦者は再戦できない
        $('#result-list').innerHTML = [0, 1].map(t => `<li class="${team === t ? 'winner' : ''}">
            <span class="r-rank">${team === null ? '分' : team === t ? '勝' : '負'}</span>
            <span class="r-name">${[t, t + 2].map(s => escapeHtml(view.players[s].name)).join('・')}</span></li>`).join('');
        $('#result').showModal();
    }

    showRecords() {
        const records = loadRecords();
        $('#records-list').innerHTML = Object.entries(LEVELS).map(([key, label]) =>
            `<li><b>${label}</b><span>${records[key].wins}勝 / ${records[key].plays}回</span></li>`).join('');
        $('#records').showModal();
    }

    showLog() {
        const list = $('#log');
        list.innerHTML = this.view.logs.map(line => `<li>${escapeHtml(line)}</li>`).join('') || '<li>まだ手がありません</li>';
        $('#log-dialog').showModal();
        list.scrollTop = list.scrollHeight;
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}
