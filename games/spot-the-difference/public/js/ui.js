/**
 * 画面の流れ（タイトル・ゲーム・結果）と入力
 * 絵は SVG。どちらの絵を押しても同じように判定する。縦持ちは上下、横持ちは左右に2枚を並べる
 * 途中のゲームは、押すたびに保存し、タイトルの「続きから」で戻る
 */

import { say } from './announce.js';
import { W, H, LEVELS, levelOf, createGame, applyCommand, persist, restore } from './game.js';
import { sceneSvg, ringSvg, missSvg } from './render.js';
import { renderHelpPictures } from './help-pictures.js';
import { createSeed } from './random.js';
import { normalizeStats, recordClear, recordText } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { guardStart } from './safe-storage.js';
import { music } from './music.js';
import { sendResult } from './send-result.js';

const MISS_MS = 800;
const RESULT_DELAY_MS = 900;
const ONLINE_MISS_WAIT_MS = 2000; // オンラインは、当てずっぽうに押し続けないように、はずれのあと少し待つ
const $ = (id) => document.getElementById(id);

export default class UI {
    constructor() {
        this.stats = normalizeStats(load('stats'));
        this.level = levelOf(load('settings')?.level);
        this.game = null;
        this.hint = null;      // ヒントで示している違いの番号
        this.miss = null;      // はずれの×の位置 { board, x, y }
        this.log = [];
        this.race = null;        // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.lockedUntil = 0;
        this.bind();
    }

    showScreen(name) {
        $('screen-title').hidden = name !== 'title';
        $('screen-game').hidden = name !== 'game';
    }

    // ---------- オンライン（同じ絵で競う）。記録・続きからの保存には数えない。記録は race が送る ----------

    beginOnline(game, race) {
        this.race = race;
        this.lockedUntil = 0;
        this.enter(game);
    }

    endOnline() {
        this.race = null;
        this.showTitle();
    }

    toast(text) {
        say(text);
    }

    savedGame() {
        return restore(load('save'));
    }

    showTitle() {
        this.clearTimers();
        this.game = null;
        this.closeDialogs();
        this.showScreen('title');
        const saved = this.savedGame();
        $('resume').hidden = !saved;
        $('resume').textContent = saved ? `続きから（${saved.found.length}/${saved.scene.diffs.length}）` : '続きから';
        $('start').className = `btn ${saved ? 'secondary' : 'primary'}`;
        this.renderLevel();
        this.drawTitleArt();
        renderHelpPictures($('help'));
    }

    renderLevel() {
        document.querySelectorAll('#level-select button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.level)));
        $('record').textContent = recordText(this.stats, this.level);
    }

    drawTitleArt() {
        const scene = createGame(7, 'easy').scene;
        $('title-art').innerHTML = `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${sceneSvg(scene.a)}</svg>`;
    }

    startGame() {
        saveResume('save', null);
        this.enter(createGame(createSeed(), this.level));
        this.addLog(`${LEVELS[this.level].name}を始めた`);
    }

    continueGame() {
        const game = this.savedGame();
        if (!game) return this.showTitle();
        this.enter(game);
        this.addLog('続きから始めた');
    }

    enter(game) {
        this.clearTimers();
        this.game = game;
        this.hint = null;
        this.miss = null;
        this.log = [];
        this.closeDialogs();
        this.showScreen('game');
        $('hint').hidden = this.race !== null;
        this.render();
    }

    clearTimers() {
        clearTimeout(this.missTimer);
        clearTimeout(this.resultTimer);
    }

    render() {
        const game = this.game;
        if (!game) return;
        const { scene, found } = game;
        const rings = found.flatMap(i => scene.diffs[i].regions.map(box => ringSvg(box))).join('');
        const hint = this.hint !== null && !found.includes(this.hint) ? scene.diffs[this.hint].regions.map(box => ringSvg(box, 'hint')).join('') : '';
        ['a', 'b'].forEach(key => {
            const cross = this.miss?.board === key ? missSvg(this.miss.x, this.miss.y) : '';
            $(`board-${key}`).innerHTML = sceneSvg(scene[key]) + hint + rings + cross;
        });
        $('found').textContent = `${found.length} / ${scene.diffs.length}`;
        $('misses').textContent = `はずれ ${game.misses}`;
        $('hint').disabled = game.phase !== 'play';
    }

    // 画面の点を、絵の中の位置にする（絵の外なら null）
    pointOn(svg, event) {
        const matrix = svg.getScreenCTM?.();
        if (!matrix) return null;
        const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
        return p.x >= 0 && p.y >= 0 && p.x <= W && p.y <= H ? { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 } : null;
    }

    tap(board, event) {
        const game = this.game;
        if (!game || game.phase !== 'play') return;
        if (this.race && (!this.race.canPlay() || Date.now() < this.lockedUntil)) return;
        const point = this.pointOn($(`board-${board}`), event);
        if (!point) return;
        const result = applyCommand(game, { type: 'tap', ...point });
        if (!result || result.type === 'again') return;
        if (result.type === 'miss') {
            music.play('error');
            this.miss = { board, ...point };
            clearTimeout(this.missTimer);
            this.missTimer = setTimeout(() => { this.miss = null; this.render(); }, MISS_MS);
            this.addLog('はずれ');
            if (this.race) this.lockedUntil = Date.now() + ONLINE_MISS_WAIT_MS;
        } else {
            music.play('place');
            this.miss = null;
            this.addLog(`違いを見つけた（${game.found.length}こめ）`);
        }
        this.persist();
        this.render();
        this.race?.changed();
        if (game.phase === 'clear' && !this.race) this.clear();
    }

    showHint() {
        const game = this.game;
        if (!game || this.race) return;
        const result = applyCommand(game, { type: 'hint' });
        if (!result) return;
        music.play('select');
        this.hint = result.index;
        this.addLog('ヒントを見た');
        this.persist();
        this.render();
    }

    persist() {
        const game = this.game;
        if (!game || this.race) return;
        saveResume('save', game.phase === 'play' && game.log.length ? persist(game) : null);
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

    clear() {
        const game = this.game;
        this.freshStats();
        const { perfect } = recordClear(this.stats, game);
        this.keepStats();
        sendResult(game);
        saveResume('save', null);
        this.resultTimer = setTimeout(() => {
            music.play('win');
            $('result-title').textContent = perfect ? 'パーフェクト！' : '全部見つけた！';
            $('result-main').textContent = `${LEVELS[game.level].name}・違い ${game.scene.diffs.length}か所`;
            $('result-detail').textContent = `はずれ ${game.misses}回・ヒント ${game.hinted.length}回`;
            this.openDialog($('result'));
        }, RESULT_DELAY_MS);
    }

    addLog(value) {
        this.log.push(value);
        // 読み上げは、押した結果がすぐ分かるように残りの数を添える
        const left = value.startsWith('違いを見つけた') && this.game ? this.game.scene.diffs.length - this.game.found.length : 0;
        say(left ? `${value}。あと${left}か所` : value);
        if (this.log.length > 60) this.log.shift();
    }

    openDialog(dialog) {
        if (dialog.open) return;
        try { dialog.showModal(); } catch { dialog.setAttribute('open', ''); }
        dialog.querySelector('h2')?.focus();
    }

    closeDialogs() {
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bind() {
        ['a', 'b'].forEach(key => $(`board-${key}`).addEventListener('click', (event) => this.tap(key, event)));
        $('level-select').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-level]');
            if (!button) return;
            this.level = levelOf(button.dataset.level);
            save('settings', { level: this.level });
            music.play('select');
            this.renderLevel();
        });
        guardStart($('start'), () => (this.savedGame() ? {} : null), () => this.startGame());
        $('resume').addEventListener('click', () => this.continueGame());
        $('again').addEventListener('click', () => {
            $('result').close();
            this.level = this.game?.level ?? this.level;
            this.startGame();
        });
        $('result-board').addEventListener('click', () => $('result').close());
        $('result-home').addEventListener('click', () => this.showTitle());
        $('home').addEventListener('click', () => (this.race && this.onlineLeave ? this.onlineLeave() : this.showTitle()));
        $('hint').addEventListener('click', () => this.showHint());
        $('open-log').addEventListener('click', () => {
            $('log').innerHTML = [...this.log].reverse().map(line => `<li>${line}</li>`).join('');
            this.openDialog($('log-dialog'));
        });
        $('open-help-title').addEventListener('click', () => this.openDialog($('help')));
        $('open-help-game').addEventListener('click', () => this.openDialog($('help')));
        document.querySelectorAll('dialog .close').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
    }
}
