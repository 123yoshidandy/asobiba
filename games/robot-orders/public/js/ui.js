/**
 * 画面（タイトル・ゲーム・結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 回が進むと、ビューの lastRound が入れ替わる。開いた札と動きを順に見せてから、次の回の手札を出す（見せている間は操作できない）
 */

import { MIN_PLAYERS, MAX_PLAYERS, REGISTERS, MAX_ROUNDS, CARDS } from './game.js';
import { BOARDS, BOARD_IDS, SIZE, normalizeBoard } from './boards.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { sceneOf, sceneSvg, cardSvg, robotTransform, COLORS } from './board.js';
import { renderHelpPictures } from './help-pictures.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'robot-orders.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const FRAME_MS = 330;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const xy = (cell) => [cell % SIZE, Math.floor(cell / SIZE)];

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    return {
        count: Number.isInteger(saved.count) && saved.count >= MIN_PLAYERS && saved.count <= MAX_PLAYERS ? saved.count : 2,
        level: normalizeLevel(saved.level),
        board: normalizeBoard(saved.board)
    };
}

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.picks = [];        // 手札の何枚目を、何番目に置いたか
        this.play = null;       // 動きを見せている間だけ { last, index }
        this.playTimer = null;
        this.resultTimer = null;
        this.recordedId = null;
        this.online = new NetplayLobby({
            title: '指令ロボレース',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 150,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'board', label: '盤', options: BOARD_IDS.map(value => ({ value, label: BOARDS[value].label })) },
                cpuLevelSetting()
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => this.onError(message),
            onExit: () => {
                this.stopGame();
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
                onError: (message) => this.onError(message)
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

    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.clearTransient();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = controller.getView();
        this.shownRound = this.view.lastRound?.round ?? 0;
        this.shownResult = null;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.buildBoard();
        this.render();
    }

    clearTransient() {
        this.picks = [];
        this.hinted = 0;
        this.play = null;
        clearTimeout(this.playTimer);
        this.playTimer = null;
        clearTimeout(this.resultTimer);
        this.resultTimer = null;
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        this.view = null;
        this.clearTransient();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level, board } = this.settings;
        const players = Array.from({ length: count }, (_, i) => {
            if (i === 0) return { name: currentUser() || 'あなた', isCPU: false };
            return { name: count > 2 ? `CPU${i}` : 'CPU', isCPU: true, cpuLevel: level };
        });
        this.startGame({ players, options: { board, startedAt: Date.now() } });
    }

    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY) };
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    bindStatic() {
        const choose = (selector, key, parse) => $(selector).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveJson(SETTINGS_KEY, this.settings);
            this.renderSetup();
        });
        choose('#count', 'count', Number);
        choose('#cpu-level', 'level', normalizeLevel);
        choose('#board-choice', 'board', normalizeBoard);
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startGame(saved);
            else {
                notifyBrokenSave();
                this.showTitle();
            }
        });
        const again = () => {
            if (this.controller?.isOnline) {
                $('#result').close();
                this.online.rematch();
                return;
            }
            this.playAgain();
        };
        $('#again').addEventListener('click', again);
        $('#result-board').addEventListener('click', () => $('#result').close());
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#result-open').addEventListener('click', () => this.showResult());
        $('#again-board').addEventListener('click', again);
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#hand').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-card]');
            if (button && !button.disabled) this.pickCard(Number(button.dataset.card));
        });
        $('#slots').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-slot]');
            if (!button || !this.canProgram()) return;
            this.picks.splice(Number(button.dataset.slot), 1);
            music.play('select');
            this.render();
        });
        $('#submit').addEventListener('click', () => this.submit());
        $('#skip').addEventListener('click', () => this.finishPlay());
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            dialog.addEventListener('click', event => {
                if (event.target === dialog && dialog.id !== 'result') dialog.close();
            });
        });
    }

    renderSetup() {
        const { count, level, board } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#count', count);
        mark('#cpu-level', level);
        mark('#board-choice', board);
        const scene = sceneOf(BOARDS[board]);
        $('#title-art').innerHTML = sceneSvg(scene, scene.starts.slice(0, count).map(([x, y]) => [x, y, 0]), { label: `${BOARDS[board].label}の盤` });
    }

    // ---- 操作 ----

    canProgram() {
        const v = this.view;
        return Boolean(v) && !this.play && v.phase === 'play' && v.you !== null && !v.yourProgram;
    }

    pickCard(index) {
        if (!this.canProgram() || this.picks.includes(index) || this.picks.length >= REGISTERS) return;
        this.picks.push(index);
        music.play('place');
        this.render();
    }

    submit() {
        if (!this.canProgram() || this.picks.length !== REGISTERS) return;
        const cards = [...this.picks];
        music.play('select');
        this.controller?.send({ type: 'program', cards });
    }

    showHint() {
        if (!this.canProgram() || this.controller?.isOnline) return;
        const command = this.controller.hint();
        if (!command) return;
        music.play('select');
        this.picks = [...command.cards];
        this.hinted = this.view.round;
        this.render();
    }

    onError(message) {
        music.play('error');
        this.toast(message);
    }

    onUpdate() {
        if (!this.controller) return;
        const prev = this.view;
        this.view = this.controller.getView();
        if (prev && prev.round !== this.view.round) this.picks = [];
        const last = this.view.lastRound;
        if (last && last.round > this.shownRound) this.startPlay(last);
        // 最後の動きを見せている途中で抜けても、記録は残す
        if (this.view.phase === 'end') this.record(this.view);
        this.render();
    }

    // ---- 動きを順に見せる ----

    startPlay(last) {
        clearTimeout(this.playTimer);
        this.shownRound = last.round;
        this.picks = [];
        this.play = { last, index: -1 };
        this.playTimer = setTimeout(() => this.stepPlay(), FRAME_MS * 2);
    }

    stepPlay() {
        const play = this.play;
        if (!play) return;
        if (play.index >= play.last.frames.length - 1) return this.finishPlay();
        play.index++;
        const now = play.last.frames[play.index].robots;
        const before = play.index ? play.last.frames[play.index - 1].robots : play.last.before;
        if (now.some((r, i) => before[i][2] && !r[2])) music.play('error', { volume: 0.6 });
        else if (now.some((r, i) => r[3] > before[i][3])) music.play('gain');
        else music.play('place', { volume: 0.5 });
        this.render();
        this.playTimer = setTimeout(() => this.stepPlay(), FRAME_MS);
    }

    finishPlay() {
        clearTimeout(this.playTimer);
        this.playTimer = null;
        this.play = null;
        const view = this.view;
        if (view?.phase === 'end') {
            const won = view.winners.includes(view.you);
            music.play(won && view.winners.length === 1 ? 'win' : won || view.you === null ? 'notify' : 'lose');
            this.record(view);
        }
        this.render();
    }

    // ローカルの CPU 戦の結果を記録に送る。オンラインはサーバーが記録する
    record(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline) return;
        const id = `${GAME}-${controller.game.options.startedAt}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    // ---- 描く ----

    buildBoard() {
        const scene = sceneOf(BOARDS[this.view.board]);
        $('#board').innerHTML = sceneSvg(scene, this.view.players.map(p => [...xy(p.cell), p.dir]), { label: `${BOARDS[this.view.board].label}の盤` });
        this.turns = this.view.players.map(p => p.dir * 90);
    }

    // いま盤に出すロボット：[マス, 向き, いるか, 旗の数]
    robotsNow() {
        const { view, play } = this;
        if (!play) return view.players.map(p => [p.cell, p.dir, p.alive ? 1 : 0, p.flags]);
        return play.index < 0 ? play.last.before : play.last.frames[play.index].robots;
    }

    drawRobots(robots) {
        document.querySelectorAll('#board .robot').forEach((el, seat) => {
            const [cell, dir, alive] = robots[seat];
            // 回る向きは近いほうへ
            const diff = ((dir * 90 - this.turns[seat]) % 360 + 540) % 360 - 180;
            this.turns[seat] += diff;
            el.style.transform = robotTransform(...xy(cell), this.turns[seat]);
            el.classList.toggle('fallen', !alive);
            el.classList.toggle('mine', seat === this.view.you);
        });
    }

    render() {
        const view = this.view;
        if (!view) return;
        const playing = Boolean(this.play);
        const over = view.phase === 'end' && !playing;
        const robots = this.robotsNow();
        const goal = BOARDS[view.board].flags.length;
        const can = this.canProgram();
        const round = playing ? this.play.last.round : view.round;

        $('#round-info').textContent = over ? '対戦終了' : `第${round}回／${MAX_ROUNDS}`;
        $('#players').innerHTML = view.players.map((p, i) => `<div class="player${i === view.you ? ' me' : ''}" style="--c:${COLORS[i]}">
                <span class="chip">${i + 1}</span><span class="name">${escapeHtml(p.name)}</span>
                <span class="state">${playing || over ? '' : p.ready ? '決定' : '考え中'}</span><span class="flags">旗<b>${robots[i][3]}</b>/${goal}</span></div>`).join('');
        this.drawRobots(robots);

        $('#guide').textContent = this.guideText(view, can);
        $('#program').hidden = playing || over || view.you === null;
        $('#reveal').hidden = !playing && !over;
        if (playing || over) this.renderReveal(view);
        else if (view.you !== null) this.renderProgram(view, can);

        $('#hint').hidden = Boolean(this.controller?.isOnline) || view.phase === 'end';
        $('#hint').disabled = !can;
        $('#skip').hidden = !playing;
        $('#again-board').hidden = !over || Boolean(this.controller?.lobby?.spectator);
        $('#result-open').hidden = !over;
        if (over && !$('#result').open && !this.resultTimer && this.shownResult !== this.controller) {
            this.resultTimer = setTimeout(() => {
                this.resultTimer = null;
                this.showResult();
            }, 900);
        }
        if (!over) $('#result').close();
    }

    renderProgram(view, can) {
        const sent = view.yourProgram;
        $('#slots').innerHTML = Array.from({ length: REGISTERS }, (_, k) => {
            const card = sent ? sent[k] : view.hand[this.picks[k]];
            const label = card ? `${k + 1}枚目は${CARDS[card].label}。押すと戻す` : `${k + 1}枚目は未定`;
            return `<button type="button" class="slot${card ? ' filled' : ''}" data-slot="${k}" aria-label="${label}"${can && card ? '' : ' disabled'}><small>${k + 1}</small>${card ? cardSvg(card) : ''}</button>`;
        }).join('');
        $('#hand').innerHTML = view.hand.map((card, i) => {
            const used = !sent && this.picks.includes(i);
            return `<button type="button" class="card${used ? ' used' : ''}" data-card="${i}" aria-label="${CARDS[card].label}"${can && !used && this.picks.length < REGISTERS ? '' : ' disabled'}>${cardSvg(card)}<span>${CARDS[card].short}</span></button>`;
        }).join('');
        $('#submit').disabled = !can || this.picks.length !== REGISTERS;
        $('#submit').classList.toggle('recommended', this.hinted === view.round && this.picks.length === REGISTERS && can);
    }

    // 開いた命令。まだ開いていない札は伏せる
    renderReveal(view) {
        const last = view.lastRound;
        if (!last) {
            $('#reveal').innerHTML = '';
            return;
        }
        const frame = this.play && this.play.index >= 0 ? last.frames[this.play.index] : null;
        const register = !this.play ? REGISTERS : frame ? frame.register : -1;
        $('#reveal').innerHTML = view.players.map((p, i) => `<div class="row" style="--c:${COLORS[i]}"><span class="chip">${i + 1}</span>${last.programs[i].map((card, k) => {
            const open = k <= register;
            const now = k === register && frame?.seat === i;
            return `<span class="mini${open ? '' : ' closed'}${now ? ' now' : ''}" aria-label="${open ? CARDS[card].label : '伏せた札'}">${open ? cardSvg(card) : ''}</span>`;
        }).join('')}</div>`).join('');
    }

    guideText(view, can) {
        if (this.play) {
            const frame = this.play.index >= 0 ? this.play.last.frames[this.play.index] : null;
            return !frame ? 'いっせいに開きます' : `${frame.register + 1}枚目${frame.seat === null ? '：コンベア・旗' : `：${view.players[frame.seat].name}`}`;
        }
        if (view.phase === 'end') return '';
        if (view.you === null) return '観戦中';
        if (view.yourProgram) return 'ほかの人が決めるのを待っています';
        return can && this.picks.length === REGISTERS ? '「決定」で出します' : `命令を順に4枚選ぶ（あと${REGISTERS - this.picks.length}枚）`;
    }

    showResult() {
        const view = this.view;
        if (!view || view.phase !== 'end' || this.play) return;
        this.shownResult = this.controller;
        this.record(view);
        const names = view.winners.map(i => view.players[i].name).join('・');
        $('#result-title').textContent = view.winners.length === view.players.length ? '引き分け'
            : view.winners.length === 1 && view.winners[0] === view.you ? 'あなたの勝ち' : `${names}の勝ち`;
        const order = view.players.map((_, i) => i).sort((a, b) => view.winners.includes(b) - view.winners.includes(a) || view.players[b].flags - view.players[a].flags);
        $('#result-list').innerHTML = order.map(i => `<li class="${view.winners.includes(i) ? 'winner' : ''}" style="--c:${COLORS[i]}">
            <span class="chip">${i + 1}</span><span class="name">${escapeHtml(view.players[i].name)}</span><b>旗${view.players[i].flags}</b></li>`).join('');
        $('#again').hidden = view.you === null;   // 観戦者は再戦できない
        if (!$('#result').open) $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
    }
}

export default UI;
