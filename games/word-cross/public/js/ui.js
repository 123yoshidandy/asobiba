/**
 * 画面の流れ（タイトル・ゲーム・結果）と入力
 */

import {
    MODES, MODE_LABELS, LEVELS, LEVEL_LABELS, createGame, applyCommand, restore, toSave
} from './game.js';
import { wordCells } from './crossword.js';
import { lineCells } from './search.js';
import { COLUMNS, MODIFIERS, keyChar } from './kana.js';
import { addRecent, formatTime, normalizeRecent, normalizeStats, recordSolve, recordText } from './stats.js';
import { renderHelpPictures } from './help-pictures.js';
import { load, save, saveResume } from './storage.js';
import { guardStart } from './safe-storage.js';
import { music } from './music.js';
import { sendResult } from './send-result.js';

const $ = (id) => document.getElementById(id);
const AUTOSAVE_SECONDS = 10;
const RESULT_DELAY_MS = 700;
const DIR_LABELS = { a: 'よこ', d: 'たて' };
const FOUND_COLORS = ['#ff8a3d', '#38b36c', '#4d8ef0', '#d466c9', '#d9a400', '#20aaaa', '#e8566a', '#8a72e8', '#7a9a2a', '#b0744a'];

export const normalizeSettings = (raw) => ({
    mode: MODES.includes(raw?.mode) ? raw.mode : 'cross',
    level: LEVELS.includes(raw?.level) ? raw.level : 'normal'
});

function el(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
}

export default class UI {
    constructor() {
        this.settings = normalizeSettings(load('settings'));
        this.stats = normalizeStats(load('stats'));
        this.state = null;
        this.sel = 0;
        this.dir = 'a';
        this.mod = null;
        this.anchor = null;
        this.drag = null;
        this.cellNodes = [];
        this.resultTimer = 0;
        this.race = null;        // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.buildKeyboard();
        this.bind();
        this.applySettings();
    }

    // ---------- タイトル ----------

    applySettings() {
        const { mode, level } = this.settings;
        document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === mode)));
        document.querySelectorAll('[data-level]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.level === level)));
        $('record').textContent = recordText(this.stats, mode, level);
    }

    setSetting(name, value) {
        this.settings = normalizeSettings({ ...this.settings, [name]: value });
        save('settings', this.settings);
        this.applySettings();
    }

    showScreen(name) {
        $('screen-title').hidden = name !== 'title';
        $('screen-game').hidden = name !== 'game';
    }

    savedGame() {
        return restore(load('save'));
    }

    showTitle() {
        this.persist();
        clearTimeout(this.resultTimer);
        this.state = null;
        this.closeDialogs();
        this.showScreen('title');
        const saved = this.savedGame();
        $('resume').hidden = !saved;
        $('resume').textContent = saved ? `続きから（${MODE_LABELS[saved.mode]}・${LEVEL_LABELS[saved.level]}）` : '続きから';
        $('start').className = `btn ${saved ? 'secondary' : 'primary'}`;
        this.applySettings();
        renderHelpPictures($('help'));
    }

    // ---------- オンライン（同じ問題で競う）。記録・続きからの保存には数えない。記録は race が送る ----------

    beginOnline(game, race) {
        this.race = race;
        this.enter(game);
    }

    endOnline() {
        this.race = null;
        this.state = null;
        this.showTitle();
    }

    // ---------- ゲームの始まり・終わり ----------

    startGame(mode = this.settings.mode, level = this.settings.level) {
        saveResume('save', null);
        const recent = normalizeRecent(load('recent'));
        const state = createGame({ mode, level, avoid: recent.flat() });
        save('recent', addRecent(recent, state.puzzle));
        state.startedAt = Date.now();
        this.enter(state);
    }

    continueGame() {
        const state = this.savedGame();
        if (!state) { this.showTitle(); return; }
        this.enter(state);
    }

    enter(state) {
        clearTimeout(this.resultTimer);
        this.state = state;
        this.mod = null;
        this.anchor = null;
        this.drag = null;
        this.closeDialogs();
        this.showScreen('game');
        const cross = state.mode === 'cross';
        $('mode-label').textContent = `${MODE_LABELS[state.mode]}・${LEVEL_LABELS[state.level]}`;
        for (const id of ['cluebar', 'keys', 'delete', 'undo', 'check', 'clues']) $(id).hidden = !cross;
        $('wordlist').hidden = cross;
        // オンラインは、確かめ・ヒント・待ったを使わない
        $('hint').hidden = this.race !== null;
        if (this.race) $('check').hidden = $('undo').hidden = true;
        if (cross) {
            const first = state.puzzle.words[0];
            this.dir = first.dir;
            this.sel = wordCells(state.puzzle.size, first)[0];
        }
        this.buildBoard();
        this.refresh();
        this.resize();
    }

    // 途中の保存（操作を1つでもした、解き終わっていないゲームだけ）
    persist() {
        const state = this.state;
        if (state && !this.race && !state.done && state.log.length) saveResume('save', toSave(state));
    }

    command(command) {
        const state = this.state;
        if (!state || (this.race && !this.race.canPlay()) || !applyCommand(state, command)) return false;
        if (this.race) {
            this.race.changed();
            if (state.done) this.toast('ほかの人を待っています');
        } else if (state.done) this.finish();
        else this.persist();
        return true;
    }

    // 成績はほかのタブも同じ鍵に書くので、足す直前に読み直して、この1局の分だけを足す
    freshStats() {
        if (!this.unsaved) this.stats = normalizeStats(load('stats'));
        return this.stats;
    }

    // 書けなかった端末では、次からは読み直さずに、画面に持っている値へ足していく
    keepStats() {
        save('stats', this.stats);
        this.unsaved = JSON.stringify(load('stats')) !== JSON.stringify(this.stats);
    }

    finish() {
        const state = this.state;
        this.freshStats();
        const { best } = recordSolve(this.stats, state);
        this.keepStats();
        sendResult(state);
        saveResume('save', null);
        music.play('win');
        this.resultTimer = setTimeout(() => {
            $('result-mode').textContent = `${MODE_LABELS[state.mode]}・${LEVEL_LABELS[state.level]}`;
            $('result-main').textContent = formatTime(state.seconds);
            $('result-note').textContent = state.hints ? `ヒント ${state.hints} 回` : 'ヒントなし';
            $('result-best').textContent = best ? '最短記録です' : recordText(this.stats, state.mode, state.level);
            if (!$('result').open) $('result').showModal();
        }, RESULT_DELAY_MS);
    }

    closeDialogs() {
        document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    }

    tick() {
        const state = this.state;
        if (!state || state.done || document.hidden || document.querySelector('dialog[open]')) return;
        state.seconds++;
        $('time').textContent = formatTime(state.seconds);
        if (state.seconds % AUTOSAVE_SECONDS === 0) this.persist();
    }

    // ---------- 盤 ----------

    buildBoard() {
        const { puzzle, mode } = this.state;
        const n = puzzle.size;
        const board = $('board');
        board.style.setProperty('--n', n);
        const numbers = new Map();
        if (mode === 'cross') puzzle.words.forEach((w) => numbers.set(w.row * n + w.col, w.num));
        this.cellNodes = puzzle.cells.map((ch, i) => {
            if (mode === 'cross' && !ch) return el('span', 'cell black');
            const node = el('button', 'cell');
            node.type = 'button';
            node.dataset.cell = i;
            if (numbers.has(i)) node.append(el('i', 'num', String(numbers.get(i))));
            node.append(el('span', 'ch', mode === 'search' ? ch : ''));
            return node;
        });
        const lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        lines.setAttribute('class', 'lines');
        lines.setAttribute('viewBox', `0 0 ${n} ${n}`);
        lines.setAttribute('aria-hidden', 'true');
        board.replaceChildren(...this.cellNodes, ...(mode === 'search' ? [lines] : []));
        this.lines = mode === 'search' ? lines : null;
    }

    resize() {
        const field = $('field');
        const size = Math.floor(Math.min(field.clientWidth, field.clientHeight, 520));
        if (!this.state || size <= 0) return;
        const board = $('board');
        board.style.width = board.style.height = `${size}px`;
        board.style.setProperty('--cell', `${size / this.state.puzzle.size}px`);
    }

    refresh() {
        const state = this.state;
        if (!state) return;
        $('time').textContent = formatTime(state.seconds);
        if (state.mode === 'cross') this.refreshCross();
        else this.refreshSearch();
    }

    currentWord() {
        const { puzzle } = this.state;
        const at = puzzle.words.filter((w) => wordCells(puzzle.size, w).includes(this.sel));
        return at.find((w) => w.dir === this.dir) ?? at[0];
    }

    refreshCross() {
        const state = this.state;
        const word = this.currentWord();
        this.dir = word.dir;
        const inWord = new Set(wordCells(state.puzzle.size, word));
        this.cellNodes.forEach((node, i) => {
            if (!node.dataset.cell) return;
            node.querySelector('.ch').textContent = state.values[i];
            const n = state.puzzle.size;
            const num = node.querySelector('.num')?.textContent;
            node.setAttribute('aria-label', `${Math.floor(i / n) + 1}行${(i % n) + 1}列${num ? `（番号${num}）` : ''} ${state.values[i] || '空き'}`);
            node.classList.toggle('word', inWord.has(i));
            node.classList.toggle('selected', i === this.sel);
            node.classList.toggle('wrong', state.marks.includes(i));
            node.classList.toggle('revealed', state.revealed.includes(i));
        });
        $('clue-head').textContent = `${DIR_LABELS[word.dir]} ${word.num}（${[...word.word].length}文字）`;
        $('clue-text').textContent = word.clue;
        $('undo').disabled = state.done || !state.history.length;
        document.querySelectorAll('.key').forEach((key) => {
            const { base } = key.dataset;
            if (MODIFIERS.includes(base)) {
                key.setAttribute('aria-pressed', String(this.mod === base));
                return;
            }
            const ch = keyChar(base, this.mod);
            key.textContent = ch ?? base;
            key.disabled = !ch;
        });
    }

    refreshSearch() {
        const state = this.state;
        const { puzzle } = state;
        const n = puzzle.size;
        const found = new Map(state.found.map((f) => [f.index, f]));
        const hinted = new Set(state.hinted.filter((i) => !found.has(i))
            .map((i) => puzzle.words[i].from[0] * n + puzzle.words[i].from[1]));
        this.cellNodes.forEach((node, i) => {
            node.classList.toggle('hinted', hinted.has(i));
            node.classList.toggle('selected', this.anchor === i);
        });
        const line = (from, to, color) => {
            const node = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            const attrs = { x1: from[1] + 0.5, y1: from[0] + 0.5, x2: to[1] + 0.5, y2: to[0] + 0.5, stroke: color };
            Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
            return node;
        };
        const lines = state.found.map((f) => line(f.from, f.to, FOUND_COLORS[f.index % FOUND_COLORS.length]));
        if (this.drag?.to) lines.push(line(this.drag.from, this.drag.to, '#ffcf6a'));
        this.lines.replaceChildren(...lines);
        $('wordlist').replaceChildren(...puzzle.words.map(({ word }, i) => {
            const item = el('li', found.has(i) ? 'found' : '', word);
            if (found.has(i)) item.style.setProperty('--c', FOUND_COLORS[i % FOUND_COLORS.length]);
            return item;
        }));
    }

    // ---------- クロスワードの入力 ----------

    buildKeyboard() {
        const keys = [];
        for (let row = 0; row < 5; row++) {
            for (const column of COLUMNS) {
                const base = column[row];
                const key = el('button', MODIFIERS.includes(base) ? 'key mod' : 'key', base);
                key.type = 'button';
                key.dataset.base = base;
                keys.push(key);
            }
        }
        $('keys').replaceChildren(...keys);
    }

    selectCell(cell) {
        if (!this.state.puzzle.cells[cell]) return;
        if (cell === this.sel) this.dir = this.dir === 'a' ? 'd' : 'a';
        this.sel = cell;
        music.play('select');
        this.refresh();
    }

    // 今の言葉の中で step だけ先のマスへ（端では動かない）
    move(step) {
        const cells = wordCells(this.state.puzzle.size, this.currentWord());
        this.sel = cells[cells.indexOf(this.sel) + step] ?? this.sel;
    }

    pressKey(base) {
        const state = this.state;
        if (!state || state.done) return;
        if (MODIFIERS.includes(base)) {
            this.mod = this.mod === base ? null : base;
            this.refresh();
            return;
        }
        const ch = keyChar(base, this.mod);
        if (!ch) return;
        this.mod = null;
        const same = state.values[this.sel] === ch;
        if (this.command({ type: 'put', cell: this.sel, ch }) || same || state.revealed.includes(this.sel)) {
            music.play('place');
            this.move(1);
        }
        this.warnIfFull();
        this.refresh();
    }

    warnIfFull() {
        const { puzzle, values, done } = this.state;
        if (!done && puzzle.cells.every((c, i) => !c || values[i])) this.toast('どこかがちがいます。「確かめ」で調べられます');
    }

    deleteKey() {
        const state = this.state;
        if (!state || state.done) return;
        const clear = () => this.command({ type: 'put', cell: this.sel, ch: '' });
        if (!clear()) {
            this.move(-1);
            clear();
        }
        this.refresh();
    }

    hint() {
        const state = this.state;
        if (!state || state.done || this.race) return;
        if (state.mode === 'search') {
            if (this.command({ type: 'hint' })) {
                music.play('notify');
                this.toast('光っているマスが、言葉の始まりです');
            } else {
                this.toast('残りの言葉の始まりは、すべて光っています');
            }
        } else {
            // 選んだマスが合っていれば、同じ言葉の次の違うマスを開ける
            const { cells, size } = state.puzzle;
            const target = [this.sel, ...wordCells(size, this.currentWord()), ...cells.map((_, i) => i)]
                .find((i) => cells[i] && state.values[i] !== cells[i]);
            if (target === undefined) return;
            this.sel = target;
            if (this.command({ type: 'hint', cell: target })) music.play('notify');
        }
        this.refresh();
    }

    check() {
        if (!this.command({ type: 'check' })) return;
        const count = this.state.marks.length;
        music.play(count ? 'error' : 'gain');
        this.toast(count ? `まちがいが ${count} マスあります` : '入れた文字に、まちがいはありません');
        this.refresh();
    }

    undo() {
        const last = this.state?.history.at(-1);
        if (!last || !this.command({ type: 'undo' })) return;
        this.sel = last.cell;
        music.play('cancel');
        this.refresh();
    }

    chooseWord(word) {
        const { puzzle, values } = this.state;
        const cells = wordCells(puzzle.size, word);
        this.dir = word.dir;
        this.sel = cells.find((i) => !values[i]) ?? cells[0];
        this.closeDialogs();
        this.refresh();
    }

    // カギを順に切り替える
    stepWord(step) {
        const words = [...this.state.puzzle.words].sort((a, b) => a.dir.localeCompare(b.dir) || a.num - b.num);
        const at = words.indexOf(this.currentWord());
        this.chooseWord(words[(at + step + words.length) % words.length]);
    }

    showClues() {
        const list = (dir) => this.state.puzzle.words.filter((w) => w.dir === dir).map((w) => {
            const button = el('button', 'clue-item', `${w.num}．${w.clue}（${[...w.word].length}）`);
            button.type = 'button';
            button.addEventListener('click', () => this.chooseWord(w));
            return button;
        });
        $('clues-across').replaceChildren(...list('a'));
        $('clues-down').replaceChildren(...list('d'));
        $('clue-dialog').showModal();
    }

    // ---------- 言葉探しの入力 ----------

    pointAt(event) {
        const rect = $('board').getBoundingClientRect();
        const n = this.state.puzzle.size;
        return [(event.clientY - rect.top) / rect.height * n - 0.5, (event.clientX - rect.left) / rect.width * n - 0.5];
    }

    // 指の位置を、始点から縦・横・斜めの直線にそろえたマス
    snap(from, point) {
        const n = this.state.puzzle.size;
        const dr = point[0] - from[0];
        const dc = point[1] - from[1];
        const angle = Math.round(Math.atan2(dr, dc) / (Math.PI / 4));
        const step = [Math.round(Math.sin(angle * Math.PI / 4)), Math.round(Math.cos(angle * Math.PI / 4))];
        let len = Math.round((dr * step[0] + dc * step[1]) / (step[0] ** 2 + step[1] ** 2));
        const inside = (k) => [0, 1].every((a) => from[a] + step[a] * k >= 0 && from[a] + step[a] * k < n);
        while (len > 0 && !inside(len)) len--;
        return [from[0] + step[0] * len, from[1] + step[1] * len];
    }

    find(from, to) {
        const n = this.state.puzzle.size;
        if (this.command({ type: 'find', from, to })) {
            if (!this.state.done) music.play('gain');
        } else if (lineCells(n, from, to)) {
            music.play('cancel');
        }
    }

    bindSearch() {
        const board = $('board');
        const clamp = (v) => Math.max(0, Math.min(this.state.puzzle.size - 1, Math.round(v)));
        board.addEventListener('pointerdown', (event) => {
            if (this.state?.mode !== 'search' || this.state.done) return;
            event.preventDefault();
            board.setPointerCapture?.(event.pointerId);
            this.drag = { from: this.pointAt(event).map(clamp), to: null, id: event.pointerId };
        });
        board.addEventListener('pointermove', (event) => {
            if (!this.drag || event.pointerId !== this.drag.id) return;
            const to = this.snap(this.drag.from, this.pointAt(event));
            if (String(to) === String(this.drag.to)) return;
            this.drag.to = to;
            this.refresh();
        });
        const end = (event, cancel) => {
            const drag = this.drag;
            if (!drag || event.pointerId !== drag.id) return;
            this.drag = null;
            const n = this.state.puzzle.size;
            const cell = drag.from[0] * n + drag.from[1];
            if (!cancel && drag.to && String(drag.to) !== String(drag.from)) {
                this.anchor = null;
                this.find(drag.from, drag.to);
            } else if (!cancel) {
                // なぞらずに押したとき：1回目が始め、2回目が終わり
                if (this.anchor === null) {
                    this.anchor = cell;
                    music.play('select');
                } else {
                    const from = [Math.floor(this.anchor / n), this.anchor % n];
                    this.anchor = null;
                    this.find(from, drag.from);
                }
            }
            this.refresh();
        };
        board.addEventListener('pointerup', (event) => end(event, false));
        board.addEventListener('pointercancel', (event) => end(event, true));
    }

    toast(text) {
        const box = $('toast');
        box.textContent = text;
        box.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => box.classList.remove('show'), 2400);
    }

    // ---------- 操作の受け口 ----------

    bind() {
        document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => this.setSetting('mode', b.dataset.mode)));
        document.querySelectorAll('[data-level]').forEach((b) => b.addEventListener('click', () => this.setSetting('level', b.dataset.level)));
        guardStart($('start'), () => (this.savedGame() ? {} : null), () => this.startGame());
        $('resume').addEventListener('click', () => this.continueGame());
        $('home').addEventListener('click', () => (this.race && this.onlineLeave ? this.onlineLeave() : this.showTitle()));
        $('result-home').addEventListener('click', () => this.showTitle());
        $('again').addEventListener('click', () => this.startGame(this.state.mode, this.state.level));
        for (const id of ['open-help-title', 'open-help-game']) $(id).addEventListener('click', () => $('help').showModal());
        document.querySelectorAll('dialog .close').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
        $('board').addEventListener('click', (event) => {
            const cell = event.target.closest('[data-cell]');
            if (cell && this.state?.mode === 'cross') this.selectCell(Number(cell.dataset.cell));
        });
        $('keys').addEventListener('click', (event) => {
            const key = event.target.closest('.key');
            if (key && !key.disabled) this.pressKey(key.dataset.base);
        });
        $('delete').addEventListener('click', () => this.deleteKey());
        $('hint').addEventListener('click', () => this.hint());
        $('check').addEventListener('click', () => this.check());
        $('undo').addEventListener('click', () => this.undo());
        $('clues').addEventListener('click', () => this.showClues());
        $('clue-main').addEventListener('click', () => this.showClues());
        $('clue-prev').addEventListener('click', () => this.stepWord(-1));
        $('clue-next').addEventListener('click', () => this.stepWord(1));
        this.bindSearch();
        setInterval(() => this.tick(), 1000);
        new ResizeObserver(() => this.resize()).observe($('field'));
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.persist(); });
        window.addEventListener('pagehide', () => this.persist());
    }
}
