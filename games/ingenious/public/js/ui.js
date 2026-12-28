/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 置き方：手札のタイルを押して選び（もう一度押すと上下が入れ替わる）、盤のマスを押すと、そこに上の記号、となりに下の記号の下書きが出る。
 * となりのマスを押すか回転のボタンで向きを変え、「置く」で決める。盤のマスが小さいときは、最初のタップでその辺りを大きく出す
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import { COLORS, COLOR_ORDER } from './colors.js';
import { CELLS, CELL_COUNT, NEIGHBORS, START_SYMBOLS } from './board.js';
import { symbolsSvg, hexPoints, symbolUse, symbolIcon, tileSvg, icon } from './art.js';
import * as Motion from './motion/motion.js';
import { renderHelpPictures } from './help-pictures.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'ingenious.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const RESULT_DELAY_MS = 1200;
const S = 10;                           // マスの中心から角まで（盤の座標）
const H = Math.sqrt(3) * S;             // マスの高さ
const ROTATE_ORDER = [2, 1, 0, 5, 4, 3]; // 画面で時計回りの向き（上・右上・右下・下・左下・左上）
const MIN_CELL_PX = 30;                 // これより小さく描かれるときは、タップで大きくする
const ZOOM = 2.5;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const center = (cell) => {
    const { q, r } = CELLS[cell];
    return { x: 1.5 * S * q, y: H * (r + q / 2) };
};

const PRESS_GUARD_MS = 450; // 「置く」の二度押しで、同じ所に出る取り替えの答えを押さないように待つ

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return {
            count: [1, 2, 3, 4].includes(saved.count) ? saved.count : 2,
            team: !!saved.team,
            level: normalizeLevel(saved.level)
        };
    } catch {
        return { count: 2, team: false, level: 'normal' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// a に color を置いたときの点（b の向きは数えない）
function linePoints(board, a, b, color) {
    let points = 0;
    for (let d = 0; d < 6; d++) {
        let c = NEIGHBORS[a][d];
        if (c === b) continue;
        while (c >= 0 && board[c] === color) {
            points++;
            c = NEIGHBORS[c][d];
        }
    }
    return points;
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.lastSeq = 0;
        this.sel = null;     // 置こうとしているもの { index, flip, anchor, dir }
        this.zoom = null;    // 大きく出している中心 { x, y }
        this.resultTimer = null;
        this.prevTiles = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'インジーニアス',
            game: 'ingenious',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: 2,
            maxPlayers: 4,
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
        this.bindStatic();
        // 動きの速さ：CSS の動きの長さに倍率を掛け、「なし」なら動かさない
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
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

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        else document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.hint = null;
        this.view = null;
        this.sel = null;
        this.lastDir = null;
        this.guardUntil = 0;
        this.zoom = null;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        const view = this.controller.getView();
        this.lastSeq = view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は動かさない
        this.prevTiles = view.tiles.length;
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
        const { count, level, team } = this.settings;
        const players = [{ name: 'あなた', isCPU: false },
            ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true, cpuLevel: level }))];
        const mode = count === 1 ? 'solo' : count === 4 && team ? 'team' : 'standard';
        this.startGame({ players, options: { mode } });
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
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        const segment = (selector, attr, apply) => $(selector).addEventListener('click', (event) => {
            const button = event.target.closest(`button[${attr}]`);
            if (!button) return;
            apply(button.getAttribute(attr));
            saveSettings(this.settings);
            this.renderSetup();
        });
        segment('#player-count', 'data-count', (v) => { this.settings.count = Number(v); });
        segment('#team-mode', 'data-team', (v) => { this.settings.team = v === '1'; });
        segment('#cpu-level', 'data-level', (v) => { this.settings.level = v; });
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

        $('#hand').addEventListener('click', (event) => {
            const b = event.target.closest('[data-index]');
            if (!b || !this.myTurn('place')) return;
            const index = Number(b.dataset.index);
            music.play('select');
            if (this.sel?.index === index) this.sel.flip = !this.sel.flip;
            else this.sel = { index, flip: false, anchor: this.sel?.anchor ?? null, dir: this.sel?.dir ?? this.lastDir ?? 5 };
            this.render();
        });
        $('#board').addEventListener('click', (event) => this.tapBoard(event));
        $('#act').addEventListener('click', (event) => {
            const b = event.target.closest('button[data-act]');
            if (!b || b.disabled) return;
            const act = b.dataset.act;
            if (act === 'hint') this.showHint();
            else if (act === 'rotate') this.rotate();
            else if (act === 'place') this.confirm();
            else if (act === 'zoom-out') {
                this.zoom = null;
                this.render();
            } else if (act === 'swap' || act === 'keep') {
                // キーボードからの操作（detail が 0）は、二度押しにならないので待たせない
                if (event.detail > 0 && performance.now() < this.guardUntil) return;
                this.send({ type: act });
            }
        });
    }

    send(command) {
        return this.controller?.send(command) ?? false;
    }

    // おすすめの手を示す。置く手は、タイルと向き・2マスを選んでおき「置く」を光らせる
    showHint() {
        const v = this.view;
        const command = this.controller?.isOnline ? null : this.controller?.suggest();
        if (!v || !command) return;
        music.play('select');
        this.hint = { command };
        if (command.type === 'place') {
            const hand = v.players[v.you].hand;
            const [a, b] = command.cells;
            let index = hand.findIndex(t => t[0] === command.tile[0] && t[1] === command.tile[1]);
            let flip = false;
            if (index < 0) {
                index = hand.findIndex(t => t[1] === command.tile[0] && t[0] === command.tile[1]);
                flip = true;
            }
            this.sel = { index, flip, anchor: a, dir: NEIGHBORS[a].indexOf(b) };
        }
        this.render();
    }

    // 1つの更新に1つの音。自分の手は置く（インジーニアスは gain）、相手の手は notify、自分の番になったら turn
    playSound(view, fresh) {
        const end = fresh.find(e => e.type === 'end');
        if (end) return music.play(end.winners.includes(view.players[view.you]?.side) ? 'win' : 'lose');
        const acts = fresh.filter(e => ['place', 'ingenious', 'swap'].includes(e.type));
        const last = acts.at(-1);
        if (!last) return;
        if (last.seat === view.you) {
            if (acts.some(e => e.type === 'ingenious')) return music.play('gain');
            if (last.type === 'swap') return music.play('shuffle');
            return music.play('place');
        }
        music.play(view.answering.includes(view.you) ? 'turn' : 'notify');
    }

    myTurn(phase) {
        const v = this.view;
        return !!v && v.phase === phase && v.answering.includes(v.you);
    }

    // ---- 置く ----

    selectedColors() {
        const t = this.view.players[this.view.you].hand[this.sel.index];
        return this.sel.flip ? [t[1], t[0]] : [t[0], t[1]];
    }

    open(cell) {
        const v = this.view;
        return cell >= 0 && CELLS[cell].ring <= v.radius && v.board[cell] === null;
    }

    // 最初の手番の決まりに合うか
    firstOk(cells) {
        const v = this.view;
        if (v.players[v.you].placed > 0 || !v.freeSymbols.length) return true;
        return v.freeSymbols.some(s => cells.some(c => NEIGHBORS[s].includes(c)));
    }

    validPair(a, b) {
        return this.open(a) && this.open(b) && this.firstOk([a, b]);
    }

    // anchor から、向き dir を起点に時計回りで、置ける向きを探す
    findDir(anchor, from) {
        const start = ROTATE_ORDER.indexOf(from);
        for (let k = 0; k < 6; k++) {
            const d = ROTATE_ORDER[(start + k) % 6];
            if (this.validPair(anchor, NEIGHBORS[anchor][d])) return d;
        }
        for (let k = 0; k < 6; k++) {
            const d = ROTATE_ORDER[(start + k) % 6];
            if (this.open(NEIGHBORS[anchor][d])) return d;
        }
        return from;
    }

    tapBoard(event) {
        if (!this.myTurn('place')) return;
        const el = event.target.closest('[data-cell]');
        // 小さく描かれているときは、まずその辺りを大きく出す
        if (!this.zoom && this.cellPx() < MIN_CELL_PX) {
            const p = this.toBoard(event);
            if (p) {
                this.zoom = p;
                this.render();
            }
            return;
        }
        if (!el) {
            // 印刷の記号と、埋まったマス
            if (event.target.closest('#cells > g, #placed .tile')) {
                music.play('error');
                this.toast('そこには置けません');
            }
            return;
        }
        const cell = Number(el.dataset.cell);
        if (!this.sel) {
            music.play('error');
            this.toast('手札のタイルを選んでください');
            return;
        }
        const { anchor } = this.sel;
        if (anchor !== null && cell === anchor) {
            this.sel.flip = !this.sel.flip; // 同じマスをもう一度押したら、上下を入れ替える
        } else if (anchor !== null && NEIGHBORS[anchor].includes(cell) && this.open(cell)) {
            this.sel.dir = NEIGHBORS[anchor].indexOf(cell);
        } else if (this.open(cell)) {
            this.sel.anchor = cell;
            this.sel.dir = this.findDir(cell, this.sel.dir ?? 5);
        } else {
            return;
        }
        music.play('select');
        this.render();
    }

    rotate() {
        if (!this.sel || this.sel.anchor === null) return;
        music.play('select');
        const next = ROTATE_ORDER[(ROTATE_ORDER.indexOf(this.sel.dir) + 1) % 6];
        this.sel.dir = this.findDir(this.sel.anchor, next);
        this.render();
    }

    pending() {
        if (!this.sel || this.sel.anchor === null || !this.view.players[this.view.you].hand[this.sel.index]) return null;
        const a = this.sel.anchor;
        const b = NEIGHBORS[a][this.sel.dir];
        return { cells: [a, b], colors: this.selectedColors(), ok: this.validPair(a, b) };
    }

    confirm() {
        const p = this.pending();
        if (!p?.ok) return;
        // 置く前の手札の位置を覚え、置いたあとでそこから盤へ飛ばす
        const from = Motion.rectOf(document.querySelector(`#hand [data-index="${this.sel.index}"]`));
        const sel = this.sel;
        this.lastDir = sel.dir;
        this.sel = null;
        if (!this.send({ type: 'place', tile: p.colors, cells: p.cells })) {
            this.sel = sel;
            this.render();
            return;
        }
        if (this.controller?.isOnline) this.render(); // 返事を待つ間も、下書きを消しておく
        const placed = document.querySelectorAll('#placed .tile.drop');
        const tile = placed[placed.length - 1];
        if (from && tile) Motion.fly(from, tile, { hide: tile });
    }

    // ---- 盤の座標 ----

    baseBox() {
        const R = this.view?.radius ?? 5;
        const w = 2 * (1.5 * S * R + S) + 4;
        const h = 2 * (H * R + H / 2) + 4;
        return { x: -w / 2, y: -h / 2, w, h };
    }

    viewBox() {
        const b = this.baseBox();
        if (!this.zoom) return b;
        const w = b.w / ZOOM;
        const h = b.h / ZOOM;
        const x = Math.min(b.x + b.w - w, Math.max(b.x, this.zoom.x - w / 2));
        const y = Math.min(b.y + b.h - h, Math.max(b.y, this.zoom.y - h / 2));
        return { x, y, w, h };
    }

    // 1マスの高さが画面で何ピクセルか（大きくしていないとき）
    cellPx() {
        const svg = $('#board');
        const b = this.baseBox();
        const scale = Math.min(svg.clientWidth / b.w, svg.clientHeight / b.h);
        return H * scale;
    }

    toBoard(event) {
        const svg = $('#board');
        const m = svg.getScreenCTM();
        if (!m) return null;
        const pt = new DOMPoint(event.clientX, event.clientY).matrixTransform(m.inverse());
        return { x: pt.x, y: pt.y };
    }

    // ---- タイトル ----

    renderSetup() {
        const s = this.settings;
        document.querySelectorAll('#player-count button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === s.count)));
        document.querySelectorAll('#team-mode button').forEach(b => b.setAttribute('aria-checked', String((b.dataset.team === '1') === s.team)));
        document.querySelectorAll('#cpu-level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === s.level)));
        $('#row-team').hidden = s.count !== 4;
        $('#row-level').hidden = s.count === 1;
    }

    // 盤の一部：記号が並んだタイル
    renderTitleArt() {
        const tiles = [
            [[0, 0], [0, 1], 'red', 'blue'], [[1, 0], [1, 1], 'red', 'green'], [[-1, 1], [-1, 2], 'yellow', 'blue'],
            [[1, -1], [2, -1], 'purple', 'orange'], [[-1, 0], [-2, 1], 'purple', 'yellow'], [[2, 0], [2, 1], 'orange', 'green']
        ];
        const body = tiles.map(([a, b, ca, cb]) => [[a, ca], [b, cb]].map(([[q, r], color]) => {
            const x = 1.5 * S * q;
            const y = H * (r + q / 2);
            return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><polygon class="tile-hex" points="${hexPoints(S * 0.96)}"/>${symbolUse(color, 12)}</g>`;
        }).join('')).join('');
        $('#title-art').innerHTML = `<svg viewBox="-42 -19 84 64">${body}</svg>`;
    }

    renderHelp() {
        $('#help-colors').innerHTML = COLOR_ORDER.map(c => `<span class="help-color">${symbolIcon(c)}${COLORS[c].name}・${COLORS[c].shape}</span>`).join('');
        // 置いたタイル（赤と青）から、赤が2、青が1
        const cells = [
            [[0, 0], 'red', true], [[0, 1], 'blue', true], [[1, -1], 'red'], [[2, -2], 'red'], [[0, 2], 'blue'], [[-1, 0], 'green'],
            [[-1, 1], null], [[1, 0], null], [[1, 1], null], [[-1, 2], null], [[0, -1], null], [[2, -1], 'purple']
        ];
        const body = cells.map(([[q, r], color, fresh]) => {
            const x = 1.5 * S * q;
            const y = H * (r + q / 2);
            const hex = color ? `<polygon class="tile-hex ${fresh ? 'fresh' : ''}" points="${hexPoints(S * 0.96)}"/>${symbolUse(color, 12)}` : `<polygon class="cell" points="${hexPoints(S * 0.96)}"/>`;
            return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">${hex}</g>`;
        }).join('');
        $('#help-diagram').innerHTML = `<svg viewBox="-27 -28 68 73">${body}</svg>
            <p class="caption">光るタイルを置くと、赤は右上へ2つで2点、青は下へ1つで1点</p>`;
        renderHelpPictures($('#help'));
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const wasSwap = this.myTurn('swap');
        this.view = view;
        if (!wasSwap && this.myTurn('swap')) this.guardUntil = performance.now() + PRESS_GUARD_MS;
        if (!this.myTurn('place')) {
            this.sel = null;
            this.zoom = null;
        } else if (this.sel && !view.players[view.you].hand[this.sel.index]) {
            this.sel = null;
        }
        if (this.sel?.anchor !== null && this.sel?.anchor !== undefined && !this.open(this.sel.anchor)) this.sel.anchor = null;
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = view.events.at(-1)?.seq ?? this.lastSeq;
        this.renderStatus(view);
        this.renderScores(view, fresh);
        this.renderBoard(view);
        // 置いたタイルが落ちる動き（.tile.drop .35s）が終わるまで、CPU の手を待たせる
        if (fresh.some(e => e.type === 'place')) Motion.hold(350);
        this.renderHand(view);
        this.renderAct(view);
        this.renderNote(view);
        this.playSound(view, fresh);
        const reached = fresh.filter(e => e.type === 'ingenious');
        if (view.phase !== 'end' && reached.length) {
            const { seat } = reached.at(-1);
            const who = seat === view.you ? '' : `${view.players[seat].name}：`;
            const colors = reached.filter(e => e.seat === seat).map(e => COLORS[e.color].name).join('・');
            const more = view.current === seat && view.phase === 'place' ? (view.bonus > 0 ? `あと${view.bonus + 1}枚` : 'もう1枚') : '';
            this.toast(`${who}インジーニアス！（${colors}）${more}`);
        }
        if ($('#log').open) this.renderLog();
        if (view.phase === 'end' && !$('#result').open && !this.resultTimer) {
            if (fresh.some(e => e.type === 'end')) this.recordLocalResult(view);
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // ローカル対戦（人1人と CPU、または1人用）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。1人用は勝ち負けがないので、回数だけ数える
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        const outcome = view.mode === 'solo' ? null : outcomeFromWinners(view.winners, view.players[view.you].side, view.sides.length);
        recordResult({ game: 'ingenious', id: `ingenious-${controller.game.options.seed}`, outcome });
    }

    sideName(view, i) {
        return view.sides[i].members.map(id => (id === view.you ? 'あなた' : view.players[id].name)).join('・');
    }

    renderStatus(view) {
        let text = '';
        if (view.phase !== 'end' && view.mode !== 'solo') text = view.current === view.you ? 'あなたの番' : `${escapeHtml(view.players[view.current].name)}の番`;
        $('#status').innerHTML = `${text}<span class="bag">袋 ${view.bagCount}</span>`;
    }

    renderScores(view, fresh) {
        const raised = new Map();
        fresh.filter(e => e.type === 'place').forEach(e => {
            const side = view.players[e.seat].side;
            Object.entries(e.gains).forEach(([c, v]) => { if (v > 0) raised.set(`${side}:${c}`, true); });
        });
        const currentSide = view.phase === 'end' ? -1 : view.players[view.current].side;
        $('#scores').dataset.rows = String(view.sides.length);
        $('#scores').innerHTML = view.sides.map((s, i) => {
            const low = Math.min(...COLOR_ORDER.map(c => s.scores[c]));
            const chips = COLOR_ORDER.map(c => {
                const cls = [s.scores[c] === low ? 'low' : '', s.scores[c] >= view.maxScore ? 'max' : '', raised.has(`${i}:${c}`) ? 'up' : ''].join(' ');
                return `<span class="chip ${cls}">${symbolIcon(c)}<b>${s.scores[c]}</b></span>`;
            }).join('');
            return `<div class="score-row side${i} ${i === currentSide ? 'current' : ''}"><span class="who">${escapeHtml(this.sideName(view, i))}</span><span class="chips">${chips}</span></div>`;
        }).join('');
        // 上がった得点のチップを目立たせる
        document.querySelectorAll('#scores .chip.up').forEach(el => Motion.pulse(el));
    }

    renderBoard(view) {
        const box = this.viewBox();
        $('#board').setAttribute('viewBox', `${box.x.toFixed(1)} ${box.y.toFixed(1)} ${box.w.toFixed(1)} ${box.h.toFixed(1)}`);
        const tileCells = new Set(view.tiles.flatMap(t => t.cells));
        const mine = this.myTurn('place');
        const hints = new Set();
        if (mine && view.players[view.you].placed === 0) {
            view.freeSymbols.forEach(s => NEIGHBORS[s].forEach(c => { if (this.open(c)) hints.add(c); }));
        }
        let cells = '';
        for (let c = 0; c < CELL_COUNT; c++) {
            if (CELLS[c].ring > view.radius || tileCells.has(c)) continue;
            const { x, y } = center(c);
            const t = `transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"`;
            if (START_SYMBOLS.has(c)) {
                cells += `<g ${t}><polygon class="printed" points="${hexPoints(S * 0.96)}"/>${symbolUse(START_SYMBOLS.get(c), 12)}</g>`;
            } else {
                cells += `<polygon class="cell ${hints.has(c) ? 'hint' : ''}" data-cell="${c}" points="${hexPoints(S * 0.96)}" ${t}/>`;
            }
        }
        $('#cells').innerHTML = cells;
        // 置いたタイル（2つの六角をつなぐ帯の上に描く）。この手番に置いたものは縁を光らせ、新しいものは落とす
        const lastTurn = this.lastTurnTiles(view);
        $('#placed').innerHTML = view.tiles.map((tile, i) => {
            const [p, q] = tile.cells.map(center);
            const cls = [lastTurn.has(i) ? `last side${view.players[tile.seat].side}` : '', i >= this.prevTiles ? 'drop' : ''].join(' ');
            const hexes = tile.cells.map((c, k) => {
                const { x, y } = center(c);
                return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><polygon class="tile-hex" points="${hexPoints(S * 0.96)}"/>${symbolUse(tile.colors[k], 12)}</g>`;
            }).join('');
            return `<g class="tile ${cls}"><line class="bridge" x1="${p.x.toFixed(1)}" y1="${p.y.toFixed(1)}" x2="${q.x.toFixed(1)}" y2="${q.y.toFixed(1)}"/>${hexes}</g>`;
        }).join('');
        this.prevTiles = view.tiles.length;
        // 下書き
        const p = mine ? this.pending() : null;
        $('#preview').innerHTML = p ? p.cells.map((c, k) => {
            if (c < 0) return '';
            const { x, y } = center(c);
            return `<g class="ghost ${p.ok ? '' : 'bad'}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><polygon class="tile-hex" points="${hexPoints(S * 0.96)}"/>${symbolUse(p.colors[k], 12)}</g>`;
        }).join('') : '';
    }

    // 光らせるタイル：自分の前の番より後の、ほかの人の分。まだなければ、最後の手番に置いた分
    lastTurnTiles(view) {
        const set = new Set();
        if (!view.tiles.length) return set;
        if (view.mode === 'solo') return new Set([view.tiles.length - 1]); // 1人用は、いつも同じ人なので最後の1枚だけ
        const mine = view.tiles.findLastIndex(t => t.seat === view.you);
        for (let i = mine + 1; mine >= 0 && i < view.tiles.length; i++) set.add(i);
        if (set.size) return set;
        const seat = view.tiles.at(-1).seat;
        for (let i = view.tiles.length - 1; i >= 0 && view.tiles[i].seat === seat; i--) set.add(i);
        return set;
    }

    renderHand(view) {
        const me = view.players[view.you];
        const mine = this.myTurn('place');
        $('#hand').innerHTML = (me.hand ?? []).map((t, i) => {
            const selected = this.sel?.index === i;
            const colors = selected && this.sel.flip ? [t[1], t[0]] : t;
            return `<button class="tile-btn ${selected ? 'selected' : ''}" data-index="${i}" ${mine ? '' : 'disabled'}>${tileSvg(colors)}</button>`;
        }).join('');
    }

    renderAct(view) {
        let html = '';
        if (this.myTurn('place')) {
            const p = this.pending();
            html = `${this.zoom ? `<button class="icon-btn" data-act="zoom-out" aria-label="小さく" title="小さく">${icon('zoomOut')}</button>` : ''}
                <button class="icon-btn" data-act="rotate" aria-label="向きを変える" title="向きを変える" ${p ? '' : 'disabled'}>${icon('rotate')}</button>
                <button class="btn primary small" data-act="place" ${p?.ok ? '' : 'disabled'}>置く</button>`;
        } else if (this.myTurn('swap')) {
            html = '<button class="btn primary small" data-act="swap">取り替え</button><button class="btn secondary small" data-act="keep">そのまま</button>';
        }
        // ヒントはローカル対戦だけ
        if (html && !this.controller?.isOnline) html = `<button type="button" id="hint" class="icon-btn" data-act="hint" aria-label="ヒント" title="おすすめの手"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/></svg></button>${html}`;
        $('#act').innerHTML = html;
        // ヒント：同じ場面のうちだけ、選んだ手のボタンを光らせる
        const c = this.hint?.command;
        if (c && (c.type === 'place' ? this.myTurn('place') && this.pending()?.cells.join() === c.cells.join() && this.pending()?.colors.join() === c.tile.join() : this.myTurn('swap'))) {
            $(`#act [data-act="${c.type}"]`)?.classList.add('suggested');
        } else this.hint = null;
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
        $('#note').innerHTML = `<span class="end-actions"><button type="button" class="btn secondary small" data-end="result">結果</button>${again}</span>`;
        return true;
    }

    renderNote(view) {
        if (this.renderEndActions()) return;
        let text = '';
        if (view.phase === 'end') text = '';
        else if (this.myTurn('swap')) {
            const s = view.sides[view.players[view.you].side].scores;
            const low = Math.min(...COLOR_ORDER.map(c => s[c]));
            text = `手札に${COLOR_ORDER.filter(c => s[c] === low).map(c => symbolIcon(c)).join('')}がありません。取り替えますか`;
        } else if (this.myTurn('place')) {
            const p = this.pending();
            const bonus = view.bonus > 0 ? `あと${view.bonus + 1}枚：` : this.bonusTurn(view) ? 'もう1枚：' : '';
            if (!this.sel) text = `${bonus}手札のタイルを選ぶ`;
            else if (!p) text = this.zoom || this.cellPx() >= MIN_CELL_PX ? `${bonus}置くマスを選ぶ` : `${bonus}置く辺りを押す`;
            else if (!p.ok) text = view.players[view.you].placed === 0 ? '最初は光る記号のとなりに' : 'そこには置けません';
            else text = this.gainText(view, p) || '得点なし';
        } else if (view.mode !== 'solo') {
            text = `${escapeHtml(view.players[view.current].name)}が考えています`;
        }
        $('#note').innerHTML = text;
    }

    // 続けて置いている（インジーニアスのあと）
    bonusTurn(view) {
        const last = view.tiles.at(-1);
        return !!last && last.seat === view.you && view.current === view.you && view.events.at(-1)?.type !== 'turn';
    }

    gainText(view, p) {
        const [a, b] = p.cells;
        const gains = {};
        gains[p.colors[0]] = (gains[p.colors[0]] ?? 0) + linePoints(view.board, a, b, p.colors[0]);
        gains[p.colors[1]] = (gains[p.colors[1]] ?? 0) + linePoints(view.board, b, a, p.colors[1]);
        return Object.entries(gains).filter(([, v]) => v > 0).map(([c, v]) => `<span class="gain">${symbolIcon(c)}+${v}</span>`).join('');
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

    // 終わった理由と、いちばん低い色が同じときの決め手（order は点の順の単位の番号）
    resultReason(v, order) {
        if (v.instantWin) return `6色とも${v.maxScore}になり、その場で勝ち`;
        const ended = v.players.every(p => p.handCount === 0) ? '手札がなくなりました' : '置ける所がなくなりました';
        if (v.mode === 'solo' || v.winners.length > 1 || order.length < 2) return ended;
        const sorted = (i) => COLOR_ORDER.map(c => v.sides[i].scores[c]).sort((p, q) => p - q);
        const [a, b] = [sorted(order[0]), sorted(order[1])];
        const k = a.findIndex((x, i) => x !== b[i]);
        if (k <= 0) return ended;
        return `${ended}。いちばん低い色が同じ（${a[0]}点）。${k === 1 ? '次の色' : `${k + 1}番目に低い色`} ${a[k]} 対 ${b[k]} で${this.sideName(v, order[0])}の勝ち`;
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        const v = this.view;
        if (!v || v.phase !== 'end') return;
        const final = (s) => Math.min(...COLOR_ORDER.map(c => s.scores[c]));
        if (v.mode === 'solo') {
            $('#result-title').textContent = `いちばん低い色は ${final(v.sides[0])} 点`;
        } else {
            const mySide = v.players[v.you]?.side ?? null; // 観戦は組なし
            const names = v.winners.map(i => this.sideName(v, i));
            $('#result-title').textContent = v.winners.length > 1 ? (v.winners.length === v.sides.length ? `${names.join('と')}の引き分け` : v.winners.includes(mySide) ? '同点で1位' : `${names.join('と')}の勝ち`)
                : v.winners[0] === mySide ? (v.mode === 'team' ? 'あなたの組の勝ち' : 'あなたの勝ち') : `${names[0]}の勝ち`;
        }
        const order = v.sides.map((s, i) => i).sort((x, y) => {
            const a = COLOR_ORDER.map(c => v.sides[x].scores[c]).sort((p, q) => p - q);
            const b = COLOR_ORDER.map(c => v.sides[y].scores[c]).sort((p, q) => p - q);
            for (let k = 0; k < 6; k++) if (a[k] !== b[k]) return b[k] - a[k];
            return x - y;
        });
        $('#result-list').innerHTML = order.map(i => {
            const s = v.sides[i];
            const low = final(s);
            const chips = COLOR_ORDER.map(c => `<span class="chip ${s.scores[c] === low ? 'low' : ''}">${symbolIcon(c)}<b>${s.scores[c]}</b></span>`).join('');
            return `<li class="${v.winners.includes(i) && v.mode !== 'solo' ? 'winner' : ''}"><span class="name">${escapeHtml(this.sideName(v, i))}</span><b class="final">${low}</b><span class="chips">${chips}</span></li>`;
        }).join('');
        $('#result-reason').textContent = this.resultReason(v, order);
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.innerHTML = escapeHtml(message);
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
    }
}
