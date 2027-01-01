/**
 * 画面（タイトル・ゲーム・結果・遊び方）
 * 字はなぞるか、順に押して「決定」。時間ありは、ゲーム画面を見ている間だけ時間が進む
 */

import {
    createGame, applyCommand, suggest, totalOf, wordOf, validPath, keyOf, normalizeSize, normalizeMode,
    SIZE_LABELS, TIMED_MS, MIN_LENGTH
} from './game.js';
import { neighbors } from './puzzle.js';
import { music } from './music.js';
import { saveSlot, toSession, loadSettings, saveSettings, bestOf, updateBest } from './storage.js';
import { sendResult } from './send-result.js';
import { renderHelpPictures } from './help-pictures.js';
import { notifyBrokenSave, guardStart } from './safe-storage.js';

const CONFIRM_GUARD_MS = 450; // 確かめに替わった直後の、指やマウスの押し直しは受け付けない（キーボードと読み上げは通す）
const $ = (selector) => document.querySelector(selector);
const TICK_MS = 250;

const clock = (ms) => {
    const sec = Math.ceil(Math.max(0, ms) / 1000);
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

class UI {
    constructor() {
        this.settings = loadSettings();
        this.session = null;    // { game, mode, elapsed, startedAt, online }
        this.race = null;
        this.path = [];
        this.drag = null;       // なぞっている間だけ { id, moved }
        this.shown = null;      // 一覧で押して、盤に出している言葉の道
        this.hint = [];
        this.reveal = false;    // オンラインの対戦が終わったら、答えを見せる
        this.message = '';
        this.lastTick = Date.now();
        this.bind();
        renderHelpPictures($('#help'));
        setInterval(() => this.tick(), TICK_MS);
    }

    get isOnline() {
        return Boolean(this.session?.online);
    }

    get over() {
        return Boolean(this.session) && (this.session.game.done || this.reveal);
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.persist();
        this.session = null;
        this.race = null;
        this.closeDialogs();
        $('#screen-game').hidden = true;
        $('#screen-title').hidden = false;
        const resume = Boolean(saveSlot.peek());
        $('#resume').hidden = !resume;
        $('#start').className = resume ? 'btn secondary' : 'btn primary';
        this.renderSetup();
    }

    renderSetup() {
        const { mode, size } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === value)));
        mark('#mode', mode);
        mark('#size', size);
        const best = bestOf(mode, size);
        $('#best').textContent = best ? `いちばん多く見つけた数：${best}語` : ' ';
    }

    open(session) {
        this.session = session;
        this.path = [];
        this.shown = null;
        this.hint = [];
        this.reveal = false;
        this.message = '';
        this.lastTick = Date.now();
        this.disarmFinish();
        this.closeDialogs();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.buildBoard();
        this.render();
    }

    // 「終わる」の1回目を取り消す（次の対局に残すと、1回押しただけで終わる）
    disarmFinish() {
        if (!this.armed) return;
        clearTimeout(this.armed);
        this.armed = null;
        $('#finish').textContent = '終わる';
    }

    // 「もう一度」は、遊んだ回と同じ大きさと遊び方で（続きからの回は、タイトルの設定と違うことがある）
    again() {
        if (!this.session) return this.newGame();
        this.newGame({ size: this.session.game.size, mode: this.session.mode });
    }

    newGame({ size, mode } = this.settings) {
        this.open({ game: createGame({ size }), mode, elapsed: 0, startedAt: Date.now() });
        this.persist();
    }

    resume() {
        const saved = saveSlot.load();
        if (saved) this.open(toSession(saved));
        else {
            notifyBrokenSave();
            this.showTitle();
        }
    }

    persist() {
        if (this.session && !this.session.online && !this.session.game.done) saveSlot.save(this.session);
    }

    // ---- オンライン（online.js から呼ぶ） ----

    beginOnline(game, race) {
        this.persist();
        this.race = race;
        this.open({ game, mode: 'race', elapsed: 0, startedAt: 0, online: true });
    }

    raceEnded() {
        this.closeDialogs();
        this.reveal = true;
        this.path = [];
        this.render();
    }

    endOnline() {
        this.session = null;
        this.showTitle();
    }

    closeDialogs() {
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    // ---- 時間 ----

    tick() {
        const now = Date.now();
        const passed = now - this.lastTick;
        this.lastTick = now;
        const session = this.session;
        if (!session || session.online || session.game.done || session.mode !== 'timed') return;
        if (document.hidden || document.querySelector('dialog[open]')) return;
        session.elapsed += passed;
        if (session.elapsed >= TIMED_MS) return this.finish();
        this.renderInfo();
    }

    // ---- 操作 ----

    canPlay() {
        const session = this.session;
        if (!session || this.over) return false;
        return session.online ? Boolean(this.race?.canPlay()) : true;
    }

    submit() {
        const path = this.path;
        this.path = [];
        if (!path.length || !this.canPlay()) return this.renderBoard();
        const result = applyCommand(this.session.game, { type: 'find', path });
        this.hint = [];
        if (result.ok) {
            this.message = `「${result.word}」`;
            music.play(path.length >= 5 ? 'gain' : 'place');
        } else {
            this.message = result.error;
            music.play('error', { volume: 0.6 });
        }
        if (result.ok) {
            if (this.session.online) this.race.changed();
            else if (this.session.game.done) this.finished();
            else this.persist();
        }
        this.render();
    }

    finish() {
        if (!this.session || this.session.online || this.session.game.done) return;
        applyCommand(this.session.game, { type: 'finish' });
        this.path = [];
        this.drag = null;
        this.finished();
        this.render();
    }

    // 1人の回が終わった
    finished() {
        const { game, mode } = this.session;
        saveSlot.clear();
        const count = game.found.length;
        const best = mode === 'timed' && updateBest(mode, game.size, count);
        const free = mode === 'free' && updateBest(mode, game.size, count);
        if (mode === 'timed') sendResult(this.session);
        music.play(best || free || count === totalOf(game) ? 'win' : 'notify');
        this.closeDialogs();
        $('#result-title').textContent = count === totalOf(game) ? '全部見つけた！' : mode === 'timed' && this.session.elapsed >= TIMED_MS ? '時間です' : '答え合わせ';
        $('#result-score').textContent = `${count}語／${totalOf(game)}語`;
        $('#result-note').textContent = best || free ? '自己最多です' : '';
        $('#result').showModal();
    }

    showHint() {
        if (!this.canPlay() || this.session.online) return;
        const command = suggest(this.session.game);
        if (!command) return;
        this.hint = command.path.slice(0, 2);
        this.path = [];
        this.message = `${command.path.length}文字の言葉があります`;
        music.play('select');
        this.render();
    }

    // ---- 盤 ----

    buildBoard() {
        const { n, cells } = this.session.game;
        $('#board').style.setProperty('--n', n);
        $('#cells').innerHTML = cells.map((ch, i) => `<button type="button" class="cell" data-cell="${i}">${ch}</button>`).join('');
        $('#line').setAttribute('viewBox', `0 0 ${n} ${n}`);
    }

    // 画面の位置から、マスの番号。なぞっている途中は、角を通るななめの指が隣のマスを拾わないように、まんなか寄りだけを当たりにする
    cellAt(event, strict) {
        const box = $('#board').getBoundingClientRect();
        const { n } = this.session.game;
        const x = ((event.clientX - box.left) / box.width) * n;
        const y = ((event.clientY - box.top) / box.height) * n;
        if (x < 0 || y < 0 || x >= n || y >= n) return null;
        if (strict && Math.hypot((x % 1) - 0.5, (y % 1) - 0.5) > 0.42) return null;
        return Math.floor(y) * n + Math.floor(x);
    }

    // 道をのばす。1つ前に戻ったら縮める
    extend(cell) {
        const { n } = this.session.game;
        const path = this.path;
        if (path.length > 1 && path[path.length - 2] === cell) path.pop();
        else if (!path.includes(cell) && (!path.length || neighbors(n)[path.at(-1)].includes(cell))) path.push(cell);
        else return false;
        return true;
    }

    bindBoard() {
        const board = $('#board');
        board.addEventListener('pointerdown', (event) => {
            if (!this.canPlay()) return;
            const cell = this.cellAt(event, false);
            if (cell === null) return;
            event.preventDefault();
            board.setPointerCapture?.(event.pointerId);
            this.shown = null;
            this.message = '';
            // 押して選んでいる途中なら続きに足す。つながらないマスは、そこから始め直す
            const tapped = this.path.length > 0;
            this.drag = { id: event.pointerId, start: cell, moved: false, tapped };
            if (!tapped) this.path = [cell];
            this.renderBoard();
        });
        board.addEventListener('pointermove', (event) => {
            const drag = this.drag;
            if (!drag || drag.id !== event.pointerId) return;
            const cell = this.cellAt(event, true);
            if (cell === null || cell === drag.start && !drag.moved) return;
            if (!drag.moved) {
                drag.moved = true;
                this.path = [drag.start];
            }
            if (this.extend(cell)) this.renderBoard();
        });
        const end = (event) => {
            const drag = this.drag;
            if (!drag || drag.id !== event.pointerId) return;
            this.drag = null;
            if (event.type === 'pointercancel') this.path = [];
            else if (drag.moved) return this.submit();
            else if (drag.tapped) this.tap(drag.start);
            this.renderBoard();
        };
        board.addEventListener('pointerup', end);
        board.addEventListener('pointercancel', end);
        // キーボードや読み上げで押したとき（指やマウスは pointer の側で扱う）
        board.addEventListener('click', (event) => {
            const button = event.target.closest('button[data-cell]');
            if (!button || event.detail !== 0 || !this.canPlay()) return;
            this.tap(Number(button.dataset.cell));
            this.renderBoard();
        });
    }

    tap(cell) {
        if (this.path.at(-1) === cell) this.path.pop();
        else if (!this.extend(cell)) this.path = [cell];
    }

    bind() {
        const choose = (selector, key, parse) => $(selector).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        choose('#mode', 'mode', normalizeMode);
        choose('#size', 'size', normalizeSize);
        guardStart($('#start'), () => saveSlot.peek(), () => this.newGame());
        $('#resume').addEventListener('click', () => this.resume());
        const home = () => (this.isOnline && this.onlineLeave ? this.onlineLeave() : this.showTitle());
        $('#home').addEventListener('click', home);
        $('#result-home').addEventListener('click', home);
        $('#result-answers').addEventListener('click', () => $('#result').close());
        $('#again').addEventListener('click', () => this.again());
        $('#again-board').addEventListener('click', () => this.again());
        this.bindBoard();
        $('#clear').addEventListener('click', () => {
            this.path = [];
            this.message = '';
            this.renderBoard();
        });
        $('#submit').addEventListener('click', () => this.submit());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#finish').addEventListener('click', (event) => {
            if (this.armed) {
                if (event.detail > 0 && performance.now() < this.finishGuardUntil) return;
                this.disarmFinish();
                this.finish();
                return;
            }
            $('#finish').textContent = 'もう一度押す';
            this.finishGuardUntil = performance.now() + CONFIRM_GUARD_MS;
            this.armed = setTimeout(() => this.disarmFinish(), 2500);
        });
        $('#words').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-key]');
            if (!button) return;
            this.shown = this.session.game.answers[button.dataset.key] ?? null;
            this.path = [];
            this.message = `「${wordOf(button.dataset.key)}」`;
            this.renderBoard();
        });
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            dialog.addEventListener('click', event => {
                if (event.target === dialog && dialog.id !== 'result') dialog.close();
            });
        });
        const leave = () => this.persist();
        window.addEventListener('pagehide', leave);
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) leave();
            this.lastTick = Date.now();
        });
    }

    // ---- 描く ----

    render() {
        if (!this.session) return;
        this.renderInfo();
        this.renderBoard();
        this.renderWords();
    }

    renderInfo() {
        const { game, mode, elapsed, online } = this.session;
        const time = mode === 'timed' && !game.done ? `残り${clock(TIMED_MS - elapsed)}` : SIZE_LABELS[game.size];
        $('#round-info').textContent = online ? SIZE_LABELS[game.size] : time;
        $('#count').textContent = `${game.found.length}／${totalOf(game)}語`;
        $('#hint').hidden = Boolean(online);
        $('#hint').disabled = this.over;
        $('#finish').hidden = Boolean(online) || game.done;
        $('#again-board').hidden = Boolean(online) || !game.done;
        $('#submit').hidden = this.over;
        $('#clear').hidden = this.over;
    }

    renderBoard() {
        if (!this.session) return;
        const { game } = this.session;
        const path = this.shown ?? this.path;
        document.querySelectorAll('#cells .cell').forEach((el, i) => {
            el.classList.toggle('on', path.includes(i));
            el.classList.toggle('head', path.at(-1) === i);
            el.classList.toggle('recommended', this.hint.includes(i));
        });
        const n = game.n;
        const points = path.map(i => `${(i % n) + 0.5},${Math.floor(i / n) + 0.5}`).join(' ');
        $('#line').innerHTML = path.length > 1 ? `<polyline points="${points}"/>` : '';
        const typed = this.path.length && validPath(n, this.path) ? keyOf(game, this.path) : '';
        $('#current').textContent = typed || this.message || (this.over ? '言葉を押すと、盤に道が出ます' : `${MIN_LENGTH}文字以上の言葉をなぞる`);
        $('#current').classList.toggle('typing', Boolean(typed));
        $('#submit').disabled = this.path.length < MIN_LENGTH || !this.canPlay();
        $('#clear').disabled = !this.path.length;
    }

    // 遊んでいる間は見つけた言葉（新しい順）、終わったら答えの全部（長い順）
    renderWords() {
        const { game } = this.session;
        const chip = (key, found) => `<button type="button" class="word${found ? '' : ' missed'}" data-key="${key}">${wordOf(key)}</button>`;
        let keys;
        if (this.over) keys = Object.keys(game.answers).sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
        else keys = [...game.found].reverse();
        const found = new Set(game.found);
        $('#words').innerHTML = keys.map(key => chip(key, found.has(key))).join('');
        $('#words').classList.toggle('answers', this.over);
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
