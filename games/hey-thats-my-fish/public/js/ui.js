/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 盤は1つの SVG。氷は毎回描き直し、ペンギンは同じ要素を動かして（CSS の transition で）滑らせる
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, reviewStepOf, reviewButtonHtml, reviewLabel } from './review-kit.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import { MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { recentMoves, retireMessage, tapReason, tieNote } from './game-view.js';
import { CELLS, CELL_COUNT, ROWS } from './board.js';
import * as Motion from './motion/motion.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, iceTile, penguinUse, penguinIcon, fishIcon, hexPoints, HEX_W, HEX_H, PLAYER_COLORS } from './art.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'hey-thats-my-fish.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const RESULT_DELAY_MS = 1200;
const PENGUIN_SCALE = 0.86;
// 動き（普通の速さでの長さ。CSS の動きと合わせる）
const SINK_MS = 600;     // 取った氷が沈む
const DROP_MS = 400;     // ペンギンを置く
const SLIDE_MS = 450;    // ペンギンが動く

const GUARD_MS = 450; // 仮の印を出した直後の二度押しで、そのまま決まらないように待つ

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// マスの中心（盤の座標）
const MARGIN = 6;
const center = (cell) => {
    const { x, y } = CELLS[cell];
    return { cx: MARGIN + HEX_W / 2 + x * HEX_W / 2, cy: MARGIN + 16 + HEX_H / 2 + y * HEX_H * 0.75 };
};
const BOARD_W = MARGIN * 2 + HEX_W * Math.max(...ROWS);
const BOARD_H = MARGIN * 2 + 16 + HEX_H + (ROWS.length - 1) * HEX_H * 0.75;

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return {
            count: [2, 3, 4].includes(saved.count) ? saved.count : 2,
            level: normalizeLevel(saved.level)
        };
    } catch {
        return { count: 2, level: 'normal' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        // 終局のあとの見返し（番の段階は、終局のままにする）
        this.review = createReview({ fields: ['players', 'fish', 'penguins', 'events', 'commandCount'], plyOf: (view) => view.commandCount });
        this.lastSeq = 0;
        this.selected = null;   // 選んでいるペンギン（番号）
        this.pendingCell = null; // オンラインで、1回目の押しで仮に選んだ氷
        this.guardUntil = 0;
        this.cancelResult = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'それはオレの魚だ！',
            game: 'hey-thats-my-fish',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [cpuLevelSetting()],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.render(),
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
        $('#board').setAttribute('viewBox', `0 0 ${BOARD_W.toFixed(1)} ${BOARD_H.toFixed(1)}`);
        this.bindStatic();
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
                onUpdate: () => this.render(),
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

    // 待った（CPU 戦だけ）：直前の自分の手の前に戻して、画面を描き直す
    undo() {
        if (this.controller?.isOnline || !this.controller?.undo()) return;
        this.cancelResult?.();
        this.cancelResult = null;
        this.beginGame(this.controller);
        music.play('cancel');
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        else document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.hint = null;
        this.view = null;
        this.review.reset();
        this.selected = null;
        this.pendingCell = null;
        this.guardUntil = 0;
        $('#pens').innerHTML = '';
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は動かさない
        this.render();
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false },
            ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true, cpuLevel: level }))];
        this.startGame({ players, options: {} });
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
        this.review.reset();
        this.controller?.stop();
        this.controller = null;
        this.cancelResult?.();
        this.cancelResult = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        $('#screen-game').addEventListener('click', (event) => {
            const delta = reviewStepOf(event);
            if (delta) this.stepReview(delta);
        });
        $('#player-count').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-count]');
            if (!button) return;
            this.settings.count = Number(button.dataset.count);
            saveSettings(this.settings);
            this.renderSetup();
        });
        $('#cpu-level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-level]');
            if (!button) return;
            this.settings.level = button.dataset.level;
            saveSettings(this.settings);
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
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        // 結果の窓は、閉じても（盤を見る・Esc・戻る）、操作の欄から開き直せる
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result').addEventListener('close', () => {
            const view = this.view;
            if ($('#result').open || !view || view.phase !== 'end') return;
            this.lookedAt = this.controller;
            this.renderEndActions();
        });
        $('#note').addEventListener('click', (event) => {
            const act = event.target.closest('[data-end]')?.dataset.end;
            if (act === 'result') $('#result').showModal();
            if (act === 'again') $('#again').click();
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => this.showLog());

        // ダイアログは外側のタップと「閉じる」で閉じる（終わりは、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        // 盤のタップ：ペンギンを押したら、そのペンギンのいるマスとして扱う
        $('#undo').addEventListener('click', () => this.undo());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#board').addEventListener('click', (event) => {
            const el = event.target.closest('[data-cell]');
            this.tapCell(el ? Number(el.dataset.cell) : null, event.detail);
        });
    }

    send(command) {
        this.controller?.send(command);
    }

    myTurn() {
        const v = this.view;
        return !!v && v.answering.includes(v.you);
    }

    tapCell(cell, detail = 0) {
        const v = this.view;
        if (!v) return;
        const why = tapReason(v, cell, this.selected);
        if (why) this.toast(why);
        if (!this.myTurn()) return;
        if (v.phase === 'place') {
            if (v.placeable.includes(cell) && this.confirmCell(cell, detail)) this.send({ type: 'place', cell });
            return;
        }
        const pick = v.penguins.findIndex(p => p.cell === cell);
        if (pick >= 0 && v.moves[pick]) {
            music.play(this.selected === pick ? 'cancel' : 'select');
            this.selected = this.selected === pick && this.movable(v).length > 1 ? null : pick;
            this.pendingCell = null;
            this.render();
            return;
        }
        if (this.selected !== null && v.moves[this.selected]?.includes(cell)) {
            if (!this.confirmCell(cell, detail)) return;
            const penguin = this.selected;
            this.selected = null;
            this.send({ type: 'move', penguin, to: cell });
            return;
        }
        // 盤の外や行けないマスを押したら、選び直す
        if (this.movable(v).length > 1) {
            this.selected = null;
            this.pendingCell = null;
            this.render();
        }
    }

    // この氷に決めてよいか。オンラインは待ったがないので、1回目は仮の印を出し、同じ氷をもう一度押して決める
    confirmCell(cell, detail) {
        if (!this.controller?.isOnline) return true;
        if (this.pendingCell !== cell) {
            this.pendingCell = cell;
            this.guardUntil = performance.now() + GUARD_MS;
            music.play('select');
            this.render();
            return false;
        }
        // キーボードからの操作（detail が 0）は、二度押しにならないので待たせない
        if (detail > 0 && performance.now() < this.guardUntil) return false;
        this.pendingCell = null;
        return true;
    }

    movable(view) {
        return Object.keys(view.moves).map(Number);
    }

    // ---- タイトル ----

    renderSetup() {
        document.querySelectorAll('#player-count button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === this.settings.count)));
        document.querySelectorAll('#cpu-level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
    }

    // 氷の上のペンギンたち（横一列の氷）
    renderTitleArt() {
        const tiles = [[0, 0, 3, 0], [1, 0, 1, 1], [2, 0, 2, 2], [0.5, 1, 2, null], [1.5, 1, 3, 3]];
        const body = tiles.map(([col, row, fish, owner]) => {
            const cx = 30 + col * HEX_W;
            const cy = 34 + row * HEX_H * 0.75;
            const pg = owner === null ? '' : `<g style="color:${PLAYER_COLORS[owner]}" transform="translate(0 6)">${penguinUse(0.95)}</g>`;
            return `<g transform="translate(${cx} ${cy})">${iceTile(fish)}${pg}</g>`;
        }).join('');
        $('#title-art').innerHTML = `<svg viewBox="0 0 140 92">${body}</svg>`;
    }

    // 遊び方の図：まっすぐ進めるのは、穴やペンギンの手前まで
    renderHelp() {
        const row = [1, 2, 1, 3, 1, 2];
        const hole = 4;
        const tiles = row.map((fish, i) => {
            const cx = 24 + i * HEX_W;
            if (i === hole) return `<g transform="translate(${cx} 30)"><polygon class="hole" points="${hexPoints(0.93)}"/></g>`;
            const ok = i >= 1 && i < hole;
            const mark = i === 0 ? '' : ok ? `<polygon class="dest-ring" points="${hexPoints(0.8)}"/>` : '<path class="ng" d="M-5 -5l10 10M5 -5l-10 10"/>';
            return `<g transform="translate(${cx} 30)">${iceTile(fish)}${mark}</g>`;
        }).join('');
        const pg = `<g style="color:${PLAYER_COLORS[0]}" transform="translate(24 36)">${penguinUse(0.8)}</g>`;
        $('#help-diagram').innerHTML = `<svg viewBox="0 0 256 58">${tiles}${pg}</svg>
            <p class="caption">金の縁まで行ける。穴の先（×）へは行けない</p>`;
        renderHelpPictures($('#help'));
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const prev = this.view;
        const view = this.controller.getView();
        this.view = view;
        // 選んでいるペンギンが動けなくなったら外す。動けるペンギンが1羽だけなら、選んでおく
        if (!this.myTurn() || view.phase !== 'move' || !view.moves[this.selected]) this.selected = null;
        const movable = this.movable(view);
        if (this.myTurn() && view.phase === 'move' && movable.length === 1) this.selected = movable[0];
        if (!this.myTurn()) this.pendingCell = null;
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        // 待ったで最初まで戻すと events が空になるので 0 に戻す（オンラインは待ったがないので、前の番号を残す）
        this.lastSeq = view.events.at(-1)?.seq ?? (this.controller?.isOnline ? this.lastSeq : 0);
        this.review.record(this.reviewable(view));
        const shown = this.review.apply(this.reviewable(view));   // 見返しの間は、過去の局面
        this.renderScores(shown);
        this.renderTiles(shown, prev ? fresh : []);
        this.renderMarks(shown);
        this.renderPenguins(shown);
        this.renderNote(view);
        if (prev) this.announce(view, fresh);
        if (prev) this.playSound(view, fresh);
        if (fresh.some(e => e.type === 'end')) this.recordLocalResult(view);
        if ($('#log').open) this.renderLog();
        if (view.phase === 'end' && !$('#result').open && !this.cancelResult) {
            this.cancelResult = Motion.afterIdle(() => {
                this.cancelResult = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({
            game: 'hey-thats-my-fish',
            id: `hey-thats-my-fish-${controller.game.options.seed}`,
            outcome: outcomeFromWinners(view.winners, view.you, view.players.length)
        });
    }

    // 見返しの部品に渡す形（終局したかを over で伝える）
    reviewable(view) {
        return { ...view, over: view.phase === 'end' };
    }

    // delta 手進む（負なら戻る）。表示だけを変え、音や演出は出し直さない
    stepReview(delta) {
        const controller = this.controller;
        if (!controller || this.view?.phase !== 'end') return;
        this.review.step(delta, controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => this.reviewable(createGameView(game, null))));
        this.cancelResult?.();
        this.cancelResult = null;
        this.render();
    }

    renderScores(view) {
        $('#scores').innerHTML = view.players.map(p => {
            const me = p.id === view.you;
            const cls = [p.id === view.current && view.phase !== 'end' ? 'current' : '', p.out ? 'out' : '', me ? 'me' : ''].join(' ');
            return `<span class="score ${cls}" title="${escapeHtml(p.name)}">${penguinIcon(PLAYER_COLORS[p.id])}<span class="score-text">
                <span class="score-name">${me ? '自分' : escapeHtml(p.name)}</span>
                <span><b>${p.fish}</b><small class="score-tiles">氷${p.tiles}</small></span></span></span>`;
        }).join('');
    }

    renderTiles(view, fresh) {
        const sinking = new Map(fresh.filter(e => e.type === 'move').map(e => [e.from, e.fish]));
        fresh.filter(e => e.type === 'retire').forEach(e => e.cells.forEach(c => sinking.set(c, 1)));
        if (sinking.size > 0) Motion.hold(SINK_MS);
        let html = '';
        for (let c = 0; c < CELL_COUNT; c++) {
            const { cx, cy } = center(c);
            if (view.fish[c] > 0) html += `<g class="tile" data-cell="${c}" transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)})">${iceTile(view.fish[c])}</g>`;
            else if (sinking.has(c)) html += `<g class="tile sinking" transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)})"><g class="sink">${iceTile(sinking.get(c))}</g></g>`;
        }
        $('#tiles').innerHTML = html;
    }

    // 置ける氷・選べるペンギン・行き先の印
    renderMarks(view) {
        let html = '';
        const mine = this.myTurn();
        const ring = (c, cls) => {
            const { cx, cy } = center(c);
            return `<polygon class="${cls}" data-cell="${c}" points="${hexPoints(0.93)}" transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)})"/>`;
        };
        if (mine && view.phase === 'place') view.placeable.forEach(c => { html += ring(c, 'can-place'); });
        if (mine && view.phase === 'move') {
            this.movable(view).forEach(i => { html += ring(view.penguins[i].cell, i === this.selected ? 'chosen' : 'can-pick'); });
            if (this.selected !== null) {
                view.moves[this.selected].forEach(c => {
                    const { cx, cy } = center(c);
                    html += `<g class="dest-mark" data-cell="${c}" transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)})">
                        <polygon class="dest-area" points="${hexPoints(0.93)}"/><polygon class="dest-ring" points="${hexPoints(0.8)}"/></g>`;
                });
            }
        }
        // 直前のほかの人の手：出発した穴に取った魚の数、着いた先に輪
        recentMoves(view.events, view.you, view.players.length).forEach(move => {
            const from = center(move.from);
            const to = center(move.to);
            const color = PLAYER_COLORS[move.seat];
            html += `<g class="last-move" style="color:${color}"><polygon class="last-from" points="${hexPoints(0.8)}" transform="translate(${from.cx.toFixed(1)} ${from.cy.toFixed(1)})"/>
                <text class="last-fish" x="${from.cx.toFixed(1)}" y="${from.cy.toFixed(1)}">+${move.fish}</text>
                <polygon class="last-to" points="${hexPoints(0.93)}" transform="translate(${to.cx.toFixed(1)} ${to.cy.toFixed(1)})"/></g>`;
        });
        if (mine && this.pendingCell !== null) html += ring(this.pendingCell, 'pending-cell');
        const hinted = this.hintCell();
        if (hinted !== null) html += ring(hinted, 'recommended');
        $('#undo').disabled = !view.canUndo;
        $('#undo').hidden = Boolean(this.controller?.isOnline); // 待ったはローカル対戦だけ
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !mine;
        $('#marks').innerHTML = html;
    }

    // ペンギンは同じ要素を使い続け、位置だけを変えて滑らせる
    renderPenguins(view) {
        const layer = $('#pens');
        view.penguins.forEach((p, i) => {
            let el = layer.querySelector(`[data-penguin="${i}"]`);
            if (p.cell === null) {
                if (el) el.remove();
                return;
            }
            const { cx, cy } = center(p.cell);
            if (!el) {
                el = document.createElementNS('http://www.w3.org/2000/svg', 'g');
                el.setAttribute('class', 'pen entering');
                el.dataset.penguin = String(i);
                el.style.color = PLAYER_COLORS[p.owner];
                el.innerHTML = `<g class="pen-body">${penguinUse(PENGUIN_SCALE)}</g>`;
                layer.appendChild(el);
                Motion.hold(DROP_MS);
                setTimeout(() => el.classList.remove('entering'), Motion.ms(500));
            }
            if (el.classList.contains('entering')) el.style.transition = 'none';
            else el.style.transition = '';
            if (el.dataset.cell !== undefined && el.dataset.cell !== String(p.cell)) Motion.hold(SLIDE_MS);
            el.dataset.cell = String(p.cell);
            el.style.transform = `translate(${cx.toFixed(1)}px, ${(cy + 7).toFixed(1)}px)`;
            el.classList.toggle('selected', i === this.selected);
        });
    }

    // 終局して結果の窓を閉じたあと（盤を見る）は、操作の欄に「結果」と「もう一度」を出す。出したら true
    renderEndActions() {
        const view = this.view;
        if (!view || view.phase !== 'end') {
            this.lookedAt = null;
            return false;
        }
        if (!this.lookedAt || this.lookedAt !== this.controller) return false;
        const again = view.you === null ? '' : '<button type="button" class="btn primary small" data-end="again">もう一度</button>';
        const status = this.review.status(this.reviewable(view), !this.controller?.isOnline);
        const nav = (delta) => (status ? reviewButtonHtml(delta, status) : '');
        // 見返している間は、「もう一度」の代わりに手数を出す
        const middle = status?.reviewing ? `<span>${reviewLabel(status)}</span>` : again;
        $('#note').innerHTML = `<span class="end-actions">${nav(-1)}<button type="button" class="btn secondary small" data-end="result">結果</button>${middle}${nav(1)}</span>`;
        return true;
    }

    renderNote(view) {
        if (this.renderEndActions()) return;
        const name = (seat) => (seat === view.you ? escapeHtml(currentUser() || 'あなた') : escapeHtml(view.players[seat].name));
        const who = `${penguinIcon(PLAYER_COLORS[view.current])}`;
        let text = '';
        if (view.phase === 'end') text = '';
        else if (!this.myTurn()) text = `${who}${name(view.current)}の番`;
        else if (view.phase === 'place') text = `${who}魚1匹の氷にペンギンを置く`;
        else if (this.selected === null) text = `${who}動かすペンギンを選ぶ`;
        else text = `${who}行き先を選ぶ`;
        if (this.myTurn() && this.pendingCell !== null) text = `${who}同じ氷をもう一度押して決める`;
        $('#note').innerHTML = text;
    }

    // 抜けた人を知らせる
    announce(view, fresh) {
        if (view.phase === 'end') return; // 終わったときは、結果の画面で分かる
        const message = retireMessage(fresh, view.players, view.you);
        if (message) this.toast(message);
    }

    // 1つの更新に1つの音。自分は置く・魚を得る、ほかの人の手は notify、自分の番になったら turn
    playSound(view, fresh) {
        const end = fresh.find(e => e.type === 'end');
        if (end) return music.play(end.winners.includes(view.you) ? 'win' : 'lose');
        const last = fresh.filter(e => e.type === 'place' || e.type === 'move').at(-1);
        if (!last) return;
        if (last.seat === view.you) return music.play(last.type === 'move' ? 'gain' : 'place');
        music.play(this.myTurn() ? 'turn' : 'notify');
    }

    // ---- ヒント ----

    showHint() {
        if (!this.myTurn() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        if (command.type === 'move') this.selected = command.penguin;
        this.render();
    }

    // おすすめの手のマス（置く先・動かす先）。盤面が進んだら消す
    hintCell() {
        if (this.hint && (this.controller?.isOnline || this.hint.at !== this.controller?.game.commands.length || !this.myTurn())) this.hint = null;
        const c = this.hint?.command;
        if (!c || (c.type === 'move' && this.selected !== c.penguin)) return null;
        return c.type === 'place' ? c.cell : c.to;
    }

    // ---- 記録・終わり ----

    showLog() {
        if (!this.view) return;
        this.renderLog();
        $('#log').showModal();
        const list = $('#log-list');
        list.scrollTop = list.scrollHeight;
    }

    renderLog() {
        $('#log-list').innerHTML = this.view.logs.slice(-200).map(text => `<li>${escapeHtml(text)}</li>`).join('');
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        const v = this.view;
        if (!v || v.phase !== 'end') return;
        const names = v.winners.map(id => (id === v.you ? (currentUser() || 'あなた') : v.players[id].name));
        $('#result-title').textContent = v.winners.length > 1
            ? (v.winners.length === v.players.length ? `${names.join('と')}の引き分け` : v.winners.includes(v.you) ? '同点で1位' : `${names.join('と')}の勝ち`)
            : v.winners[0] === v.you ? 'あなたの勝ち' : `${names[0]}の勝ち`;
        const ranked = [...v.players].sort((a, b) => b.fish - a.fish || b.tiles - a.tiles || a.id - b.id);
        $('#result-list').innerHTML = ranked.map(p => `
            <li class="${v.winners.includes(p.id) ? 'winner' : ''}">${penguinIcon(PLAYER_COLORS[p.id])}<span class="name">${escapeHtml(p.name)}</span>
                <span class="pts">${fishIcon()}<b>${p.fish}</b></span><span class="tiles">氷${p.tiles}枚</span></li>`).join('');
        const note = tieNote(v.players, v.winners);
        $('#result-note').textContent = note;
        $('#result-note').hidden = !note;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
    }
}
