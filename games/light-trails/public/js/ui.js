/**
 * 画面（タイトル・ゲーム・結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 回が終わると、ビューの lastRound が入れ替わる。その盤と結果を出して、「次の回へ」で次の盤へ移る（操作はこの画面の中だけ）
 */

import { MIN_PLAYERS, MAX_PLAYERS, SIZES, WIN_CHOICES, DIRS, DIR_NAMES, DEFAULT_WINS, normalizeSize, normalizeWins, normalizeObstacles, reverseOf } from './game.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { boardSvg, sampleSvg, COLORS } from './board.js';
import { renderHelpPictures } from './help-pictures.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting } from './cpu-levels.js';

const SETTINGS_KEY = 'light-trails.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const SIZE_LABELS = { small: '9マス', standard: '13マス', large: '17マス' };
const OBSTACLE_LABELS = { none: '障害物なし', some: '障害物あり' };
const HANDOVER_LOCK_MS = 400; // 1台で2人：番が替わった直後の連打で、次の人の向きを決めない

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    return {
        count: Number.isInteger(saved.count) && saved.count >= MIN_PLAYERS && saved.count <= MAX_PLAYERS ? saved.count : 2,
        mode: saved.mode === 'two' ? 'two' : 'cpu',
        level: normalizeLevel(saved.level),
        size: normalizeSize(saved.size),
        obstacles: normalizeObstacles(saved.obstacles),
        wins: saved.wins === undefined ? DEFAULT_WINS : normalizeWins(saved.wins)
    };
}

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.ack = 0;           // 結果を見終えた回
        this.hint = null;
        this.resultTimer = null;
        this.lockedUntil = 0;
        this.recordedId = null;
        this.online = new NetplayLobby({
            title: '光の跡',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 150,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'size', label: '盤の大きさ', options: Object.keys(SIZES).map(value => ({ value, label: SIZE_LABELS[value] })) },
                { key: 'obstacles', label: '障害物', options: [{ value: 'none', label: 'なし' }, { value: 'some', label: 'あり' }] },
                { key: 'wins', label: '勝ち数', options: WIN_CHOICES.map(value => ({ value, label: `${value}勝` })) },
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
        $('#title-art').innerHTML = sampleSvg(9, [
            { path: [[1, 6], [2, 6], [3, 6], [3, 5], [3, 4], [2, 4], [2, 3], [2, 2], [3, 2], [4, 2]] },
            { path: [[7, 2], [6, 2], [6, 3], [6, 4], [5, 4], [5, 5], [5, 6], [6, 6], [7, 6], [7, 5]] }
        ], { label: '光の跡の盤' });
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
        this.ack = this.view.phase === 'end' ? 0 : this.view.lastRound?.round ?? 0;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
    }

    clearTransient() {
        this.hint = null;
        this.pending = null;
        this.lockedUntil = 0;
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
        const { count, mode, level, size, obstacles, wins } = this.settings;
        const humans = mode === 'two' ? 2 : 1;
        const players = Array.from({ length: count }, (_, i) => {
            if (i >= humans) return { name: count - humans > 1 ? `CPU${i - humans + 1}` : 'CPU', isCPU: true, cpuLevel: level };
            return { name: humans > 1 ? `プレイヤー${i + 1}` : currentUser() || 'あなた', isCPU: false };
        });
        this.startGame({ players, options: { size, obstacles, wins, startedAt: Date.now() } });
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
        choose('#mode', 'mode', String);
        choose('#cpu-level', 'level', normalizeLevel);
        choose('#size', 'size', normalizeSize);
        choose('#obstacles', 'obstacles', normalizeObstacles);
        choose('#wins', 'wins', normalizeWins);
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
        $('#pad').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-dir]');
            if (button && !button.disabled) this.aim(Number(button.dataset.dir));
        });
        $('#board').addEventListener('click', (event) => {
            const target = event.target.closest('[data-cell]');
            if (target) this.chooseCell(Number(target.dataset.cell));
        });
        $('#next-round').addEventListener('click', () => {
            if (!this.view?.lastRound) return;
            this.ack = this.view.lastRound.round;
            music.play('select');
            this.render();
        });
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            dialog.addEventListener('click', event => {
                if (event.target === dialog && dialog.id !== 'result') dialog.close();
            });
        });
    }

    renderSetup() {
        const { count, mode, level, size, obstacles, wins } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#count', count);
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#size', size);
        mark('#obstacles', obstacles);
        mark('#wins', wins);
        $('#cpu-level').classList.toggle('off', mode === 'two' && count === 2);
    }

    // ---- 操作 ----

    // 回の結果を出している
    reviewing() {
        const last = this.view?.lastRound;
        return Boolean(last) && this.view.phase !== 'end' && last.round > this.ack;
    }

    canChoose() {
        const v = this.view;
        if (!v || v.phase !== 'play' || v.you === null || this.reviewing()) return false;
        const me = v.players[v.you];
        return me.alive && !me.decided;
    }

    // 自分の頭の隣のマス（盤の外は null）
    neighbor(dir) {
        const v = this.view;
        const head = v.players[v.you].path.at(-1);
        const x = (head % v.n) + DIRS[dir][0];
        const y = Math.floor(head / v.n) + DIRS[dir][1];
        return x < 0 || y < 0 || x >= v.n || y >= v.n ? null : y * v.n + x;
    }

    openDirs() {
        const me = this.view.players[this.view.you];
        return [0, 1, 2, 3].filter(d => d !== reverseOf(me.dir));
    }

    blockedCell(cell) {
        return cell === null || this.view.walls.includes(cell) || this.view.players.some(p => p.path.includes(cell));
    }

    // 1回目は向きの下見。同じ向きをもう一度押すと決まる（別の向きを押すと、下見が移る）
    aim(dir) {
        if (!this.canChoose() || Date.now() < this.lockedUntil) return;
        const { ply, you } = this.view;
        const p = this.pending;
        if (p && p.ply === ply && p.you === you && p.dir === dir) {
            this.choose(dir);
            return;
        }
        this.pending = { ply, you, dir };
        music.play('select');
        this.render();
    }

    choose(dir) {
        if (!this.canChoose() || Date.now() < this.lockedUntil) return;
        this.hint = null;
        this.pending = null;
        music.play('place');
        const you = this.view.you;
        this.controller?.send({ type: 'move', dir });
        if (!this.controller?.isOnline && this.view && this.view.you !== you) this.lockedUntil = Date.now() + HANDOVER_LOCK_MS;
    }

    chooseCell(cell) {
        if (!this.canChoose()) return;
        const dir = this.openDirs().find(d => this.neighbor(d) === cell);
        if (dir !== undefined) this.aim(dir);
    }

    showHint() {
        if (!this.canChoose() || this.controller?.isOnline) return;
        const command = this.controller.hint();
        if (!command) return;
        music.play('select');
        this.hint = { ply: this.view.ply, you: this.view.you, dir: command.dir };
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
        this.playSound(prev, this.view);
        this.render();
    }

    playSound(prev, view) {
        if (!prev || view.ply === prev.ply) return;
        const hotseat = !this.controller.isOnline && view.players.filter(p => !p.isCPU).length > 1;
        if (view.phase === 'end') {
            music.play(view.winners.length !== 1 ? 'notify' : hotseat || view.winners[0] === view.you ? 'win' : 'lose');
            this.record(view);
            return;
        }
        if (view.round !== prev.round) {
            const { winner } = view.lastRound;
            music.play(winner === null ? 'notify' : hotseat || winner === view.you ? 'gain' : 'pay');
            return;
        }
        const crashed = view.players.some((p, i) => prev.players[i].alive && !p.alive);
        music.play(crashed ? 'error' : 'place', { volume: 0.6 });
    }

    // ローカルの CPU 戦（人1人）の結果を記録に送る。オンラインはサーバーが記録する
    record(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || view.players.filter(p => !p.isCPU).length !== 1) return;
        const id = `${GAME}-${controller.game.options.startedAt}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    // ---- 描く ----

    render() {
        const view = this.view;
        if (!view) return;
        const over = view.phase === 'end';
        const reviewing = this.reviewing();
        const last = over || reviewing ? view.lastRound : null;
        const riders = last ? last.riders : view.players;
        const walls = last ? last.walls : view.walls;
        const can = this.canChoose();
        if (this.hint && (this.hint.ply !== view.ply || this.hint.you !== view.you)) this.hint = null;

        // 番が移ったり手が進んだりしたら、下見はやめる
        if (this.pending && (!can || this.pending.ply !== view.ply || this.pending.you !== view.you)) this.pending = null;
        const aimed = this.pending?.dir ?? null;

        $('#round-info').textContent = over ? '対戦終了' : `第${last ? last.round : view.round}回・${view.target}勝で勝ち`;
        const roster = $('#players');
        roster.classList.toggle('many', view.players.length > 2);
        roster.innerHTML = view.players.map((p, i) => {
            const alive = riders[i].alive;
            const state = !alive ? '脱落' : over || reviewing ? '' : p.decided ? '決めた' : '選択中';
            return `<div class="player${alive ? '' : ' out'}${i === view.you && can ? ' active' : ''}" style="--c:${COLORS[i]}">
                <span class="chip">${i + 1}</span><span class="name">${escapeHtml(p.name)}</span>
                <span class="state">${state}</span><span class="wins"><b>${p.wins}</b>勝</span></div>`;
        }).join('');

        const cells = can ? this.openDirs().map(d => this.neighbor(d)).filter(c => c !== null && !this.blockedCell(c)) : [];
        const me = view.you === null ? null : view.players[view.you];
        const chosen = !last && me && view.yourDir !== null && this.controller?.isOnline ? this.neighbor(view.yourDir) : null;
        const aimedCell = aimed === null ? null : this.neighbor(aimed); // 盤の外に向けた下見は、ボタンの枠だけで示す
        const nextCell = aimedCell ?? chosen;
        $('#board').innerHTML = boardSvg({ n: view.n, walls, riders }, {
            cells, hint: this.hint ? this.neighbor(this.hint.dir) : null,
            next: nextCell === null ? null : { seat: view.you, cell: nextCell, dir: aimedCell === null ? view.yourDir : aimed }
        });

        $('#guide').textContent = this.guideText(view, can, reviewing);
        const banner = $('#round-banner');
        banner.hidden = !reviewing;
        if (reviewing) {
            $('#banner-text').textContent = last.winner === null ? '引き分け（全員脱落）' : `${view.players[last.winner].name}の勝ち`;
        }

        const pad = $('#pad');
        pad.style.setProperty('--c', can ? COLORS[view.you] : '#8d96c4');
        pad.querySelectorAll('button[data-dir]').forEach(button => {
            const dir = Number(button.dataset.dir);
            const usable = can && this.openDirs().includes(dir);
            button.disabled = !usable;
            button.classList.toggle('danger', usable && this.blockedCell(this.neighbor(dir)));
            button.classList.toggle('recommended', this.hint?.dir === dir);
            button.classList.toggle('preview', aimed === dir);
        });
        pad.hidden = over || view.you === null;

        $('#hint').hidden = Boolean(this.controller?.isOnline) || over;
        $('#hint').disabled = !can;
        $('#again-board').hidden = !over || Boolean(this.controller?.lobby?.spectator);
        $('#result-open').hidden = !over;
        if (over && !$('#result').open && !this.resultTimer && this.shownResult !== this.controller) {
            this.resultTimer = setTimeout(() => {
                this.resultTimer = null;
                this.showResult();
            }, 1200);
        }
        if (!over) {
            this.shownResult = null;
            $('#result').close();
        }
    }

    guideText(view, can, reviewing) {
        if (view.phase === 'end' || reviewing) return '';
        if (can) {
            const humans = view.players.filter(p => !p.isCPU).length;
            const who = !this.controller?.isOnline && humans > 1 ? `${view.players[view.you].name}の番：` : '';
            if (this.pending) return `${who}もう一度押すと、${DIR_NAMES[this.pending.dir]}へ進みます`;
            return this.hint ? `${who}おすすめは${DIR_NAMES[this.hint.dir]}` : `${who}進む向きを選ぶ`;
        }
        if (view.you === null) return '観戦中';
        if (!view.players[view.you].alive) return '脱落しました。残りの勝負を見ています';
        return 'ほかの人が選ぶのを待っています';
    }

    showResult() {
        const view = this.view;
        if (!view || view.phase !== 'end') return;
        this.shownResult = this.controller;
        this.record(view);
        const hotseat = !this.controller.isOnline && view.players.filter(p => !p.isCPU).length > 1;
        const names = view.winners.map(i => view.players[i].name).join('・');
        $('#result-title').textContent = view.winners.length !== 1 ? `引き分け（${names}）`
            : !hotseat && view.winners[0] === view.you ? 'あなたの勝ち' : `${names}の勝ち`;
        $('#result-list').innerHTML = view.players.map((p, i) => `<li class="${view.winners.includes(i) ? 'winner' : ''}" style="--c:${COLORS[i]}">
            <span class="chip">${i + 1}</span><span class="name">${escapeHtml(p.name)}</span><b>${p.wins}勝</b></li>`).join('');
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
