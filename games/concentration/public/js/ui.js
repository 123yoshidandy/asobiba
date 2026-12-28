/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * そろったときは「2枚を見せる → 取った人へ集める」、違ったときは「2枚を見せる → 伏せる」の2段に分ける
 * カードの要素は対戦の始めに枚数ぶん作り、位置は変えない（裏返しの動きは CSS）
 */

import { COUNTS, TRIPLE_COUNTS, MAX_PLAYERS, normalizeCount } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, onlineCpuDelay } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, faceHtml, backHtml, cardName } from './art.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'concentration';
const SETTINGS_KEY = 'concentration.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const BEST_KEY = 'concentration.best';
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
// 再生の間（ミリ秒）
const STEP_MS = { flipOwn: 230, flip: 420, match: 520, take: 380, miss: 950, hide: 300, swap: 1100 };
const GAP_PX = 5;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export const formatTime = (ms) => {
    const seconds = Math.floor(ms / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        const players = Number(saved.players);
        return {
            players: Number.isInteger(players) && players >= 1 && players <= MAX_PLAYERS ? players : 2,
            count: normalizeCount(saved.count),
            level: normalizeLevel(saved.level),
            triple: saved.triple === true,
            quad: saved.quad === true && saved.triple !== true,
            swap: saved.swap === true
        };
    } catch {
        return { players: 2, count: normalizeCount(), level: 'normal', triple: false, quad: false, swap: false };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// 1人のときの、枚数ごとの一番よい記録 { [枚数]: { turns, ms } }
function loadBest() {
    try {
        const best = loadJson(BEST_KEY, {});
        return best && typeof best === 'object' ? best : {};
    } catch {
        return {};
    }
}

// ベストは、そろえる枚数と入れ替えのあるなしで分ける（2枚・入れ替えなしは、これまでどおり枚数だけ）
const bestKey = (count, size, swap) => (size > 2 || swap ? `${swap ? 's' : ''}${size === 4 ? 'q' : size === 3 ? 't' : ''}${count}` : count);
const sizeOf = (s) => (s.quad ? 4 : s.triple ? 3 : 2);
// 設定の枚数で実際に並ぶ札の数
const cardsFor = (count, size) => (size === 3 ? TRIPLE_COUNTS[count] : size === 4 && count === 54 ? 52 : count);

// 手数が少ないほうがよい。同じ手数なら、タイムが短いほうがよい
const better = (a, b) => !b || a.turns < b.turns || (a.turns === b.turns && a.ms < b.ms);

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.display = null;    // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];        // まだ再生していないイベント
        this.timer = null;
        this.lastSeq = 0;
        this.cardEls = [];
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: '神経衰弱',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: onlineCpuDelay,
            minPlayers: 2,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'count', label: '枚数', options: COUNTS.map(count => ({ value: count, label: `${count}枚` })) },
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) },
                { key: 'triple', label: 'そろえる数', options: [{ value: false, label: '2枚' }, { value: true, label: '3枚（札は24・30・39）' }, { value: 'quad', label: '4枚（札は24・40・52）' }] },
                { key: 'swap', label: '入れ替え', options: [{ value: false, label: 'なし' }, { value: true, label: '3手ごと' }] }
            ],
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
        $('#symbols').innerHTML = symbolsSvg();
        this.bindStatic();
        this.renderTitleArt();
        renderHelpPictures($('#help'));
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
                onUpdate: () => this.onUpdate(),
                onError: (message) => {
                    music.play('error');
                    this.toast(message);
                }
            });
        } catch (error) {
            // 保存が壊れていたら消して、タイトルに戻る
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        else document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.hint = null;
        this.queue = [];
        this.paused = false;
        this.actor = null;
        this.couldAct = false;
        this.view = this.controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は再生しない
        this.display = this.fromState(this.view);
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.buildBoard();
        this.render();
        this.layoutBoard();
        this.afterIdle();
        clearInterval(this.clock);
        this.clock = setInterval(() => this.renderClock(), 500);
        if (!this.controller.isOnline) this.controller.scheduleCpu();
        this.updatePause();
    }

    // 端末内の対局：遊び方・履歴を開いている間と、画面が隠れている間は、CPU・タイム・再生を止める
    updatePause() {
        const controller = this.controller;
        if (!controller || controller.isOnline) return;
        const paused = document.hidden || $('#help').open || $('#log-dialog').open;
        if (paused === this.paused) return;
        this.paused = paused;
        if (paused) {
            // this.timer は残す（再生の途中のまま。戻ったら、見せていた分をもう一度待つ）
            clearTimeout(this.timer);
            controller.pause();
        } else {
            if (this.timer !== null) {
                Motion.hold(this.delay);
                this.timer = setTimeout(() => this.pump(), this.delay);
            }
            controller.resume();
        }
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { players: count, level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { count: this.settings.count, triple: this.settings.triple, quad: this.settings.quad, swap: this.settings.swap }, level });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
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

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        clearTimeout(this.timer);
        clearInterval(this.clock);
        this.timer = null;
        this.queue = [];
        ['#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const pick = (selector, key, parse) => $(selector).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            music.play('select');
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        pick('#players-select', 'players', Number);
        pick('#count-select', 'count', normalizeCount);
        pick('#level', 'level', normalizeLevel);
        $('#size-select').addEventListener('click', (event) => {
            const value = event.target.closest('button[data-value]')?.dataset.value;
            if (!value) return;
            this.settings.triple = value === '3';
            this.settings.quad = value === '4';
            saveSettings(this.settings);
            this.renderSetup();
        });
        pick('#swap-select', 'swap', value => value === 'on');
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
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        const openHelp = () => {
            $('#help').showModal();
            this.updatePause();
        };
        $('#open-help-title').addEventListener('click', openHelp);
        $('#open-help-game').addEventListener('click', openHelp);
        $('#open-log').addEventListener('click', () => {
            this.renderLog();
            $('#log-dialog').showModal();
            this.updatePause();
        });
        ['#help', '#log-dialog'].forEach(id => $(id).addEventListener('close', () => this.updatePause()));
        document.addEventListener('visibilitychange', () => this.updatePause());

        // ダイアログは外側のタップと「閉じる」で閉じる（結果は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#hint').addEventListener('click', () => this.showHint());
        $('#grid').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-index]');
            if (card) this.flip(Number(card.dataset.index));
        });
        // 盤の大きさが変わったら（画面の回転や、上の欄の高さの変化）、列の数とカードの大きさを決め直す
        new ResizeObserver(() => this.layoutBoard()).observe($('#board'));

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const s = this.settings;
        const segment = (selector, options, current) => {
            $(selector).innerHTML = options.map(([value, label]) =>
                `<button type="button" data-value="${value}" role="radio" aria-checked="${value === current}" class="${value === current ? 'on' : ''}">${label}</button>`).join('');
        };
        segment('#players-select', Array.from({ length: MAX_PLAYERS }, (_, i) => [i + 1, `${i + 1}人`]), s.players);
        const size = sizeOf(s);
        segment('#size-select', [[2, '2枚'], [3, '3枚'], [4, '4枚']], size);
        // 3枚・4枚そろえは、札の数が変わる（54枚はほかと同じになるので出さない）
        const counts = size > 2 ? COUNTS.filter(count => count !== 54) : COUNTS;
        segment('#count-select', counts.map(count => [count, `${cardsFor(count, size)}枚`]), size > 2 && s.count === 54 ? 52 : s.count);
        segment('#swap-select', [['off', 'なし'], ['on', '3手ごと']], s.swap ? 'on' : 'off');
        segment('#level', Object.entries(LEVELS), s.level);
        $('#level-row').hidden = s.players === 1;
        const best = loadBest()[bestKey(cardsFor(s.count, size), size, s.swap)];
        const notes = [s.players === 1
            ? `手数とタイムを競います${best ? `（ベスト ${best.turns}手・${formatTime(best.ms)}）` : ''}`
            : `CPU ${s.players - 1}人と対戦します`];
        if (size > 2) notes.push(`同じ数字を${size}枚そろえます`);
        else if (s.count === 54) notes.push('ジョーカー2枚入り');
        $('#setup-note').textContent = notes.join('・');
    }

    renderTitleArt() {
        $('#title-art').innerHTML = [backHtml('fan fan-0'), faceHtml('7S', 'fan fan-1'), backHtml('fan fan-2'), faceHtml('7H', 'fan fan-3'), backHtml('fan fan-4')].join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping;
    }

    isSolo() {
        return this.view?.players.length === 1;
    }

    canFlip() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.you !== null && view.turn === view.you;
    }

    flip(index) {
        const view = this.view;
        if (!view || view.taken[index] !== null || view.open.some(o => o.index === index)) return;
        if (!this.canFlip() && !this.skipReplay(index)) return;
        this.controller?.send({ type: 'flip', index });
    }

    // 自分の手を見せている間に次の札を押したら、残りの再生を飛ばして受け付ける。飛ばせたら true
    // CPU やほかの人の手を見せている間と、表になっている札を押したとき（二度押し）は飛ばさない
    skipReplay(index) {
        const { view, display } = this;
        const you = view.you;
        if (this.paused || view.phase !== 'play' || you === null || view.turn !== you || this.actor !== you) return false;
        if (this.queue.some(e => (e.seat !== undefined && e.seat !== you) || e.type === 'swap')) return false; // 入れ替わる様子は飛ばさない
        if (display.open.some(o => o.index === index)) return false;
        clearTimeout(this.timer);
        this.timer = null;
        this.queue = [];
        this.display = this.fromState(view);
        this.render();
        return true;
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.queue.push(...fresh);
        if (this.timer === null) this.pump();
    }

    // イベントを1つ再生し、間を置いて次へ。なくなったらビューにそろえる
    pump() {
        this.timer = null;
        if (!this.controller) return;
        if (this.queue.length === 0) {
            this.actor = null;
            this.display = this.fromState(this.view);
            this.render();
            this.afterIdle();
            return;
        }
        const event = this.queue.shift();
        let delay;
        this.stepping = true; // 描いているあいだは、操作を受け付けない見た目にする
        try {
            delay = this.step(event);
        } finally {
            this.stepping = false;
        }
        if (delay === null) return;
        if (delay === 0) return this.pump();
        // めくった札を見せる間は、動きを減らす設定でも縮めない（見えないと覚えられない）
        Motion.hold(delay);
        this.delay = delay;
        this.timer = setTimeout(() => this.pump(), delay);
    }

    // ビューやイベントの状態から、画面に描く状態を作る
    fromState(state) {
        const { phase, count, turn, turns, taken, open, players } = state;
        return structuredClone({ phase, count, turn, turns, taken, open, players, matched: [], missed: [], swapped: [] });
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        const own = event.seat === you;
        if (event.seat !== undefined) this.actor = event.seat; // 「伏せる」は、直前の人のまま
        switch (event.type) {
        case 'flip':
            this.display = this.fromState(event.state);
            this.render();
            if (own) music.play('draw');
            return own && event.first ? STEP_MS.flipOwn : STEP_MS.flip;
        case 'match':
            // 2枚を見せたまま光らせる。続けて、取った人へ集める
            this.display.matched = [...event.indexes];
            this.renderBoard();
            this.renderStatus();
            music.play(own ? 'capture' : 'notify');
            this.queue.unshift({ type: 'take', seat: event.seat, indexes: event.indexes, cards: event.cards, state: event.state });
            return STEP_MS.match;
        case 'take': {
            const rects = event.indexes.map(index => Motion.rectOf(this.cardEls[index]));
            this.display = this.fromState(event.state);
            this.render();
            const chip = this.chipEl(event.seat);
            event.indexes.forEach((index, i) => Motion.fly(rects[i], chip, { content: faceHtml(event.cards[i]), delay: i * 70 }));
            Motion.pulse(chip, { delay: 300 });
            return STEP_MS.take;
        }
        case 'miss':
            // 2枚を見せてから伏せる
            this.display.missed = [...event.indexes];
            this.renderBoard();
            this.renderStatus();
            if (!own) music.play('notify');
            this.queue.unshift({ type: 'hide', state: event.state });
            return STEP_MS.miss;
        case 'hide':
            this.display = this.fromState(event.state);
            this.render();
            return STEP_MS.hide;
        case 'swap': {
            // 入れ替わる2枚を交差させて飛ばす。動きを減らす設定でも分かるように、枠も付ける
            this.display = this.fromState(event.state);
            this.display.swapped = [...event.indexes];
            this.render();
            const els = event.indexes.map(index => this.cardEls[index]);
            const rects = els.map(el => Motion.rectOf(el));
            els.forEach((el, i) => Motion.fly(rects[1 - i], rects[i], { content: backHtml(), duration: 700, hide: el, lift: i === 0 }));
            music.play('notify');
            return STEP_MS.swap;
        }
        case 'end':
            this.display = this.fromState(event.state);
            this.render();
            this.showResult();
            return null;
        default:
            return 0;
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canFlip() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.controller.useHint();
        this.hint = { at: this.controller.game.commands.length, index: command.index };
        this.markHint();
    }

    // おすすめのカードに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canFlip();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || hint.at !== this.controller?.game.commands.length || !can) {
            this.hint = null;
            return;
        }
        this.cardEls[hint.index]?.classList.add('recommended');
    }

    chipEl(seat) {
        return $(`#players .chip[data-seat="${seat}"]`);
    }

    // 再生が終わったあと：自分の番になったら知らせる。終わっていれば結果を出す
    afterIdle() {
        this.renderBoard();
        this.renderStatus();
        const canAct = this.canFlip();
        if (canAct && !this.couldAct && !this.isSolo()) music.play('turn', { delay: 0.1 });
        this.couldAct = canAct;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult();
    }

    // ---- 描く ----

    // カードの要素を枚数ぶん作る
    buildBoard() {
        const count = this.view.count;
        $('#grid').innerHTML = Array.from({ length: count }, (_, i) =>
            `<button type="button" class="card down" data-index="${i}" aria-label="伏せたカード"><span class="inner"><span class="side back-side">${backHtml()}</span><span class="side front-side"></span></span></button>`).join('');
        this.cardEls = [...document.querySelectorAll('#grid .card')];
        this.layoutBoard();
    }

    // 盤の大きさに合わせて、カードが一番大きくなる列の数を選ぶ（カードは縦長か正方形。縦は横の1.4倍まで）
    layoutBoard() {
        const board = $('#board');
        const count = this.cardEls.length;
        if (!count || board.clientWidth === 0) return;
        const width = board.clientWidth;
        const height = board.clientHeight;
        let best = null;
        for (let cols = 2; cols <= count; cols++) {
            const rows = Math.ceil(count / cols);
            const w = Math.floor((width - GAP_PX * (cols - 1)) / cols);
            const h = Math.floor((height - GAP_PX * (rows - 1)) / rows);
            const cw = Math.min(w, h);
            const ch = Math.min(h, Math.floor(cw * 1.4));
            if (cw > 0 && (!best || cw * ch > best.cw * best.ch)) best = { cols, cw, ch };
        }
        if (!best) return;
        const grid = $('#grid');
        grid.style.setProperty('--cols', best.cols);
        grid.style.setProperty('--cw', `${best.cw}px`);
        grid.style.setProperty('--ch', `${best.ch}px`);
    }

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderPlayers();
        this.renderBoard();
        this.renderStatus();
    }

    renderTop() {
        const d = this.display;
        const left = d.taken.filter(by => by === null).length;
        $('#info').innerHTML = this.isSolo()
            ? `<span>手数 <b>${d.turns}</b></span><span id="clock" class="clock"></span>`
            : `<span>残り <b>${left}</b>枚</span>`;
        this.renderClock();
    }

    // 1人のときのタイム（ローカルだけ）
    renderClock() {
        const el = $('#clock');
        if (el && this.controller?.elapsedMs) el.textContent = formatTime(this.controller.elapsedMs());
    }

    renderPlayers() {
        const d = this.display;
        const you = this.view.you;
        $('#players').innerHTML = d.players.map(p => {
            const active = d.phase === 'play' && d.turn === p.id;
            return `<div class="chip ${active ? 'active' : ''} ${p.id === you ? 'mine' : ''}" data-seat="${p.id}">
                <span class="c-name">${escapeHtml(p.name)}</span>
                <span class="c-pairs"><b>${p.pairs}</b>組</span></div>`;
        }).join('');
    }

    renderBoard() {
        const d = this.display;
        if (!d) return;
        const open = new Map(d.open.map(o => [o.index, o.card]));
        const playable = this.canFlip();
        this.cardEls.forEach((el, index) => {
            const state = d.taken[index] !== null ? 'gone' : open.has(index) ? 'up' : 'down';
            const front = el.querySelector('.front-side');
            if (state === 'up') {
                const card = open.get(index);
                if (el.dataset.card !== card) {
                    front.innerHTML = faceHtml(card);
                    el.dataset.card = card;
                    el.setAttribute('aria-label', cardName(card));
                }
            } else if (el.dataset.card) {
                // 伏せ終わってから、表の中身を消す
                delete el.dataset.card;
                el.setAttribute('aria-label', state === 'gone' ? '取られたカード' : '伏せたカード');
                setTimeout(() => { if (!el.dataset.card) front.innerHTML = ''; }, Motion.ms(320));
            }
            el.className = ['card', state,
                d.matched.includes(index) ? 'matched' : '',
                d.missed.includes(index) ? 'missed' : '',
                d.swapped.includes(index) ? 'swapped' : '',
                playable && state === 'down' ? 'playable' : ''].filter(Boolean).join(' ');
            el.disabled = state === 'gone';
        });
        this.markHint();
    }

    renderStatus() {
        const view = this.view;
        const d = this.display;
        if (!view || !d) return;
        let text = '';
        if (d.matched.length > 0) text = 'そろいました';
        else if (d.missed.length > 0) text = 'ちがう数字でした';
        else if (d.swapped.length > 0) text = '札が入れ替わりました';
        else if (d.phase === 'end') text = '終わりです';
        else if (this.canFlip()) text = view.open.length > 0 ? 'もう1枚めくる' : this.isSolo() ? `カードを${view.size}枚めくる` : `あなたの番です。カードを${view.size}枚めくる`;
        else if (d.turn !== view.you) text = `${d.players[d.turn].name}の番`;
        $('#status').textContent = text;
    }

    renderLog() {
        const logs = this.view?.logs ?? [];
        $('#log').innerHTML = logs.length > 0
            ? logs.map(text => `<li>${escapeHtml(text)}</li>`).join('')
            : '<li class="muted">まだ、そろったカードはありません</li>';
    }

    // ---- 結果 ----

    // ローカル対戦（人1人と CPU、または1人）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。1人のときは、そろえ終えたら勝ちとして数える
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        this.newFinish = true; // 結果の窓で、1人の自己ベストを1回だけ更新する
        const outcome = view.players.length === 1 ? 'win' : outcomeFromWinners(view.winners, view.you, view.players.length);
        recordResult({ game: GAME, id, outcome });
    }

    showResult() {
        const view = this.view;
        this.recordLocalResult(view);
        if ($('#result').open) return;
        const first = this.newFinish;
        this.newFinish = false;
        const { players, winners, you } = view;
        const note = $('#result-note');
        if (players.length === 1) {
            // 1人：手数とタイム。一番よい記録を残す
            const mine = { turns: view.turns, ms: Math.round(this.controller.elapsedMs?.() ?? 0) };
            const best = loadBest();
            const hinted = this.controller.hinted === true;
            const key = bestKey(view.count, view.size, view.swap === true);
            const isBest = first && !hinted && better(mine, best[key]);
            if (isBest) {
                best[key] = mine;
                saveJson(BEST_KEY, best);
            }
            const record = best[key];
            $('#result-title').textContent = 'そろいました';
            note.hidden = false;
            note.innerHTML = `<span class="big">手数 <b>${mine.turns}</b>・タイム <b>${formatTime(mine.ms)}</b></span>
                <span>${hinted ? 'ヒントを使ったので、ベストは変わりません' : isBest ? 'ベストを更新しました' : record ? `ベスト ${record.turns}手・${formatTime(record.ms)}` : ''}</span>`;
            $('#result-list').innerHTML = '';
            music.play('win');
        } else {
            const youWon = winners.includes(you);
            $('#result-title').textContent = youWon ? (winners.length > 1 ? (winners.length === players.length ? '引き分け' : '同点で勝ち') : 'あなたの勝ち') : `${winners.map(id => players[id].name).join('と')}の勝ち`;
            note.hidden = true;
            const order = [...players].sort((a, b) => b.pairs - a.pairs || a.id - b.id);
            $('#result-list').innerHTML = order.map(p => `<li class="${winners.includes(p.id) ? 'winner' : ''} ${p.id === you ? 'mine' : ''}">
                <span class="r-name">${escapeHtml(p.name)}</span>
                <b class="r-score">${p.pairs}<small>組</small></b></li>`).join('');
            music.play(you === null ? 'notify' : youWon ? (winners.length === players.length ? 'notify' : 'win') : 'lose');
        }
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
