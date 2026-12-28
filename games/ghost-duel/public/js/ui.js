/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 並べる：手前の8体を押して、良いおばけを4体選び、「この並びで始める」
 * - 対戦：自分のおばけを押すと動ける先が光る。出口の良いおばけは、選ぶと「出口から出す」が出る
 * 席1の人には、盤を180度回して見せる（いつも自分が下）
 */

import { CELLS, SIDE, EACH, GOODS, GOOD, BAD, EXITS, zoneOf, cellName } from './rules.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, ghostSvg, typeName, miniBoard } from './art.js';
import { pic } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const GAME = 'ghost-duel';

const SETTINGS_KEY = 'ghost-duel.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1100;
const SLIDE_MS = 320;
const REASON_TEXT = {
    goods: (winner, loser) => `${winner}が、良いおばけを4体とも取りました`,
    bads: (winner, loser) => `${loser}が、悪いおばけを4体とも取ってしまいました`,
    exit: (winner) => `${winner}の良いおばけが、出口から出ました`,
    limit: () => '200手で決まりませんでした'
};

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { level: normalizeLevel(saved.level ?? 'normal') };
    } catch {
        return { level: 'normal' };
    }
}

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hint = null;       // ヒントの操作（画面だけ。記録には入れない）
        this.selected = null;   // 選んだおばけのマス
        this.picks = new Set(); // 並べるときに、良いおばけにした番号（0〜7）
        this.view = null;
        this.lastSeq = 0;
        this.anim = null;       // 直前に動いたおばけ { from, to }
        this.resultTimer = null;
        this.resultShown = false;
        this.review = createReview({ fields: ['pieces', 'board', 'history', 'lost', 'ply', 'phase', 'current'] });   // 終局のあとの見返し
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'ガイスター',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 750,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [clockSetting(FISCHER_PRESETS), cpuLevelSetting()],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => {
                this.stopGame();
                this.showTitle();
            }
        });
        this.bindStatic();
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
                onUpdate: () => this.onControllerUpdate(),
                onError: (message) => this.onControllerError(message)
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

    onControllerUpdate() {
        this.hint = null;
        this.render();
    }

    onControllerError(message) {
        music.play('error');
        this.toast(message);
    }

    // ローカル対戦の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !controller.game.options.startedAt) return;
        const outcome = view.winner === null ? 'draw' : view.winner === view.you ? 'win' : 'loss';
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.startedAt}`, outcome });
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.clearTransient();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.review.reset();
        this.anim = null;
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    clearTransient() {
        this.hint = null;
        this.selected = null;
        this.picks = new Set();
        this.resultTimer?.();
        this.resultTimer = null;
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: this.settings.level }];
        this.startGame({ players, options: { startedAt: Date.now() } });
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
        this.clearTransient();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        $('#screen-game').addEventListener('click', (event) => {
            const delta = reviewStepOf(event);
            if (delta) this.stepReview(delta);
        });
        $('#cpu-level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings.level = button.dataset.value;
            saveJson(SETTINGS_KEY, this.settings);
            this.renderSetup();
        });
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startGame(saved);
            else {
                notifyBrokenSave();
                this.showTitle();
            }
        });
        $('#again').addEventListener('click', () => {
            if (this.controller?.isOnline) {
                $('#result').close();
                this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
                return;
            }
            this.playAgain();
        });
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#result-board').addEventListener('click', () => $('#result').close());
        $('#again-board').addEventListener('click', () => $('#again').click());
        $('#result-open').addEventListener('click', () => this.showResult());
        // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#hint').addEventListener('click', () => this.showHint());
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            dialog.addEventListener('click', event => {
                if (event.target !== dialog) return;
                const box = dialog.getBoundingClientRect();
                if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
            });
        });
        $('#board').addEventListener('click', (event) => {
            const cell = event.target.closest('[data-cell]');
            if (cell) this.onCell(Number(cell.dataset.cell));
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (button) this.onAction(button.dataset.act);
        });
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn;
    }

    onCell(cell) {
        const v = this.view;
        if (!v || v.over) return undefined;
        if (v.phase === 'setup') return this.onSetupCell(cell);
        if (!this.myTurn()) return undefined;
        const { moves } = v;
        if (this.selected !== null && moves.some(m => m.from === this.selected && m.to === cell)) {
            return this.act({ type: 'move', from: this.selected, to: cell });
        }
        const id = v.board[cell];
        if (id >= 0 && v.pieces[id].seat === v.you) {
            if (!moves.some(m => m.from === cell)) return this.refuse('そのおばけは動かせません');
            this.selected = this.selected === cell ? null : cell;
            this.hint = null;
            music.play('select');
            this.render();
            return undefined;
        }
        if (this.selected === null) return this.refuse('先に、動かすおばけを選んでください');
        this.selected = null;
        this.render();
        return this.refuse('縦か横の、隣のマスへだけ動かせます');
    }

    // 並べる：手前の8体を押すたびに、良い ⇔ 悪い
    onSetupCell(cell) {
        const v = this.view;
        if (!v.canSetup) return undefined;
        const i = zoneOf(v.you).indexOf(cell);
        if (i < 0) return this.refuse('手前の8体から選んでください');
        if (this.picks.has(i)) this.picks.delete(i);
        else if (this.picks.size < GOODS) this.picks.add(i);
        else return this.refuse(`良いおばけは${GOODS}体までです。外すときは、もう一度押してください`);
        this.hint = null;
        music.play('select');
        this.render();
        return undefined;
    }

    onAction(act) {
        const v = this.view;
        if (!v || v.over) return;
        if (act === 'random' && v.canSetup) {
            // 画面の上の操作だけで、ルールの乱数は使わない
            const rest = Array.from({ length: EACH }, (_, i) => i);
            this.picks = new Set(Array.from({ length: GOODS }, () => rest.splice(crypto.getRandomValues(new Uint32Array(1))[0] % rest.length, 1)[0]));
            music.play('select');
            this.render();
        } else if (act === 'ready' && v.canSetup && this.picks.size === GOODS) {
            this.act({ type: 'setup', good: [...this.picks].sort((a, b) => a - b) });
        } else if (act === 'exit' && this.myTurn() && this.selected !== null) {
            this.act({ type: 'move', from: this.selected, to: -1 });
        }
    }

    act(command) {
        this.hint = null;
        this.selected = null;
        this.controller?.send(command);
    }

    refuse(message) {
        music.play('error');
        this.toast(message);
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        document.querySelectorAll('#cpu-level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === this.settings.level)));
    }

    renderTitleArt() {
        const ghosts = { 7: [null, 1], 8: [null, 1], 10: [null, 1], 15: [null, 1], 20: [BAD, 0], 26: [GOOD, 0], 27: [BAD, 0], 0: [GOOD, 0] };
        $('#title-art').innerHTML = miniBoard({ ghosts, cls: 'big' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3 data-tab="目的">目的</h3>
            <p>6×6 の盤で、2人がおばけを8体ずつ動かします。8体のうち4体は<b>良いおばけ</b>、4体は<b>悪いおばけ</b>。相手の良いおばけを全部取るか、自分の悪いおばけを全部取らせるか、良いおばけを出口から出せば勝ちです。相手には、どれがどちらか分かりません。終わったあとは、‹ › で1手ずつ見返せます（正体も開きます）。</p>
            ${pic('types')}
            <h3 data-tab="準備">並べる</h3>
            <p>はじめは8体とも悪いおばけです。押した4体が良いおばけになり、もう一度押すと悪いに戻ります。「おまかせ」でも選べます。持ち時間を選んでいても、並べる間は時計は動きません。</p>
            ${pic('setup')}
            <h3 data-tab="進め方">動かす</h3>
            ${pic('move')}
            <h3 data-tab="勝ち">取って決まる</h3>
            ${pic('take')}
            <h3 data-tab="勝ち">出口から出る</h3>
            ${pic('exit')}
            <p>200手で決まらなければ、引き分けです。</p>
            <h3 data-tab="操作">操作</h3>
            <p>おばけを押すと、動ける先が光ります。出口の良いおばけを選ぶと、下に「出口から出す」が出ます。電球で、おすすめの手を出せます。正体を隠すゲームなので、待ったはありません。</p>
            <h3 data-tab="操作">CPU の強さ</h3>
            <p>やさしいは、ほぼでたらめに動きます。ふつうは、1手先の損得で動きます。つよいは、あなたの動かし方から正体を推し量り、数手先まで読みます。どれも、あなたのおばけの正体は見ていません。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        if (!this.myTurn()) this.selected = null;
        this.review.record(view);
        this.playEvents(view, prev);
        const shown = this.shownView(view);
        this.renderPlayers(shown);
        this.renderGuide(shown);
        this.renderBoard(shown);
        this.renderActions(shown);
        const review = this.review.status(view, !this.controller.isOnline);
        paintReviewButtons($('#screen-game'), review);
        if (review?.reviewing) $('#guide').innerHTML = `<span class="msg">${reviewLabel(review)}</span>`;
        const canHint = !view.over && (view.myTurn || view.canSetup);
        $('#hint').hidden = Boolean(this.controller.isOnline) || view.over;
        $('#hint').disabled = !canHint;
        $('#again-board').hidden = !view.over || Boolean(this.controller.lobby?.spectator);
        $('#result-open').hidden = !view.over;
        if (!view.over) this.resultShown = false;
        if (view.over && !$('#result').open && !this.resultTimer && !this.resultShown) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // 見返しの間は、過去の局面。終局しているので、隠していた駒の種類は開いて見せる
    shownView(view) {
        const past = this.review.apply(view);
        if (past === view) return view;
        return { ...past, pieces: past.pieces.map(p => ({ ...p, type: view.pieces[p.id].type })) };
    }

    // delta 手進む（負なら戻る）。盤などの表示だけを変え、音や演出は出し直さない
    stepReview(delta) {
        const controller = this.controller;
        if (!controller || !this.view?.over) return;
        this.review.step(delta, controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null)));
        // 見返し始めたら、結果の窓はあとから出さない
        this.resultTimer?.();
        this.resultTimer = null;
        this.resultShown = true;
        this.hint = null;
        this.render();
    }

    // 下に見せる席（自分。観戦者は席0）
    bottomSeat(view) {
        return view.you ?? 0;
    }

    nameOf(seat) {
        return this.view.players[seat].name;
    }

    // 上が相手。それぞれ、取った数（良・悪）を出す
    renderPlayers(view) {
        const bottom = this.bottomSeat(view);
        $('#players').innerHTML = [bottom, 1 - bottom].map(seat => {
            const active = !view.over && view.phase === 'play' && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            const taken = view.lost[1 - seat];
            const mine = Boolean(this.controller?.isOnline) && view.you === seat;
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                <span class="face">${ghostSvg(null, seat === bottom ? 0 : 1)}</span>
                <span class="detail"><span class="name">${mine ? 'あなた・' : ''}${escapeHtml(this.nameOf(seat))}</span>
                <span class="stock" aria-label="取った数 良い${taken.good} 悪い${taken.bad}">取った <b class="good">良${taken.good}</b> <b class="bad">悪${taken.bad}</b></span></span></div>`;
        }).join('');
    }

    renderGuide(view) {
        const el = $('#guide');
        if (view.over) {
            el.innerHTML = '<span class="msg">対局終了。正体をすべて見せています</span>';
            return;
        }
        let text;
        if (view.phase === 'setup') text = view.canSetup ? `良いおばけを${GOODS}体選んでください（${this.picks.size}/${GOODS}）` : '相手が並べるのを待っています';
        else if (this.myTurn()) text = this.selected === null ? '動かすおばけを選んでください' : '行き先を選んでください';
        else {
            const who = view.players[view.current];
            text = who.isCPU ? 'CPU が考えています' : `${escapeHtml(who.name)}の番です`;
        }
        const notice = this.notice(view);
        el.innerHTML = `<span class="msg">${notice ? `<span class="main">${text}</span><span class="warn">${notice}</span>` : text}</span>`;
    }

    // 気をつけることの知らせ
    notice(view) {
        if (view.over || view.phase !== 'play' || view.you === null) return '';
        // 出口に着いた良いおばけは、選ぶまでボタンが出ないので、知らせる
        if (view.myTurn && view.moves.some(m => m.to < 0)) return '出口の良いおばけを選ぶと、外へ出せます';
        const foeExit = EXITS[1 - view.you].some(c => view.board[c] >= 0 && view.pieces[view.board[c]].seat !== view.you);
        if (foeExit) return '相手が、こちらの角の出口にいます';
        if (view.lost[1 - view.you].bad === GOODS - 1) return 'あと1体、悪いおばけを取ると負けです';
        return '';
    }

    renderBoard(view) {
        const bottom = this.bottomSeat(view);
        const moves = this.myTurn() ? view.moves : [];
        const sel = this.selected;
        const movable = new Set(moves.map(m => m.from));
        const dest = new Set(moves.filter(m => m.from === sel && m.to >= 0).map(m => m.to));
        const hint = this.hint?.type === 'move' ? this.hint : null;
        const hinted = new Set(hint ? [hint.from, hint.to] : []);
        if (this.hint?.type === 'setup') this.hint.good.forEach(i => hinted.add(zoneOf(view.you)[i]));
        const last = view.history.at(-1);
        const anim = this.anim;
        // 並べる段階は、決まった場所に8体ずつ
        const setupGhosts = new Map();
        if (view.phase === 'setup') {
            [0, 1].forEach(seat => zoneOf(seat).forEach((c, i) => {
                // 終局のあとの見返しでは、相手の正体も開く
                let type = this.view.over ? this.view.pieces[seat * EACH + i]?.type ?? null : null;
                if (seat === view.you) {
                    const good = view.setup ? view.setup.includes(i) : this.picks.has(i);
                    type = good ? GOOD : BAD;
                }
                setupGhosts.set(c, { seat, type });
            }));
        }
        let html = '';
        for (let n = 0; n < CELLS; n++) {
            const cell = bottom === 0 ? n : CELLS - 1 - n;
            const id = view.board[cell];
            const piece = view.phase === 'setup' ? setupGhosts.get(cell) : id >= 0 ? view.pieces[id] : null;
            const classes = ['cell', (cell + Math.floor(cell / SIDE)) % 2 ? 'odd' : ''];
            const exitSeat = EXITS.findIndex(list => list.includes(cell));
            if (exitSeat >= 0) classes.push('exit', exitSeat === bottom ? 'mine-exit' : 'foe-exit');
            let inner = '';
            let aria = cellName(n);
            if (exitSeat >= 0) aria += exitSeat === bottom ? '・あなたの出口' : '・相手の出口';
            if (piece) {
                const side = piece.seat === bottom ? 0 : 1;
                let cls = '';
                let style = '';
                if (anim && anim.to === cell) {
                    const from = bottom === 0 ? anim.from : CELLS - 1 - anim.from;
                    cls = 'slide';
                    style = ` style="--dx:${(from % SIDE) - (n % SIDE)};--dy:${Math.floor(from / SIDE) - Math.floor(n / SIDE)}"`;
                }
                inner += `<span class="piece ${cls}"${style}>${ghostSvg(piece.type, side)}</span>`;
                aria += `・${side === 0 ? '手前' : '奥'}の${typeName(piece.type)}`;
                if (movable.has(cell)) classes.push('movable');
                if (cell === sel) classes.push('selected');
            }
            if (dest.has(cell)) {
                classes.push('target');
                aria += '（動かせる）';
            }
            if (last && (last.to === cell || last.from === cell)) classes.push('last');
            if (hinted.has(cell)) {
                classes.push('recommended');
                inner += '<span class="rec" aria-hidden="true">★</span>';
            }
            html += `<button type="button" class="${classes.join(' ')}" data-cell="${cell}" aria-label="${aria}">${inner}</button>`;
        }
        $('#board').innerHTML = html;
        $('#board').classList.toggle('mine', moves.length > 0 || view.canSetup);
        this.anim = null;
    }

    // 盤の下：並べるときのボタン、出口のボタン、取ったおばけ
    renderActions(view) {
        let html = '';
        if (!view.over && view.canSetup) {
            html = `<button type="button" class="btn secondary" data-act="random">おまかせ</button>
                <button type="button" class="btn primary" data-act="ready" ${this.picks.size === GOODS ? '' : 'disabled'}>この並びで始める</button>`;
        } else if (this.myTurn() && this.selected !== null && view.moves.some(m => m.from === this.selected && m.to < 0)) {
            const recommended = this.hint?.type === 'move' && this.hint.to < 0 ? ' recommended' : '';
            html = `<button type="button" class="btn primary${recommended}" data-act="exit">出口から出す（勝ち）</button>`;
        } else if (view.phase !== 'setup') {
            // 取ったおばけ（奥の相手から取ったもの ｜ 取られたもの）
            const bottom = this.bottomSeat(view);
            const row = (seat) => view.pieces.filter(p => p.seat === seat && !p.alive && !p.escaped)
                .map(p => ghostSvg(p.type, seat === bottom ? 0 : 1)).join('');
            html = `<span class="taken" aria-label="取ったおばけ"><i>取った</i>${row(1 - bottom)}</span><span class="taken" aria-label="取られたおばけ"><i>取られた</i>${row(bottom)}</span>`;
        }
        $('#actions').innerHTML = html;
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = view.events.at(-1)?.seq ?? this.lastSeq;
        if (!prev || !fresh.length) return;
        const moved = fresh.findLast(e => e.type === 'move');
        if (moved) {
            if (moved.to >= 0 && !reduceMotion()) {
                this.anim = { from: moved.from, to: moved.to };
                Motion.hold(SLIDE_MS + 120);
            }
            if (moved.captured !== null) {
                // 観戦している人には、だれが取ったかを言う
                const got = view.you === null ? `${view.players[moved.seat].name}が${typeName(moved.capturedType)}を取りました`
                    : `${typeName(moved.capturedType)}を${moved.seat === view.you ? '取りました' : '取られました'}`;
                this.toast(got);
            }
        }
        const last = fresh.at(-1);
        if (view.over && !prev.over) {
            music.play(view.winner === null ? 'notify' : view.winner === view.you ? 'win' : 'lose');
            this.recordLocalResult(view);
        } else if (moved && moved.captured !== null) music.play('notify');
        else if (moved && moved.seat !== view.you && this.myTurn()) music.play('turn');
        else if (last.type !== 'setup' || last.seat !== view.you) music.play('place');
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const title = v.winner === null ? '引き分け' : v.winner === v.you ? 'あなたの勝ち' : this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
        $('#result-title').textContent = title;
        const winner = v.winner === null ? '' : escapeHtml(this.nameOf(v.winner));
        const loser = v.winner === null ? '' : escapeHtml(this.nameOf(1 - v.winner));
        $('#result-text').innerHTML = `<small>${(REASON_TEXT[v.reason] ?? (() => ''))(winner, loser)}</small>`;
        // 観戦している人には「もう一度」を出さない
        $('#again').hidden = Boolean(this.controller?.lobby?.spectator);
        $('#result').showModal();
    }

    // ---- ヒント ----

    // おすすめの手に印を付ける（画面だけ。記録には入れず、自分が打ったら消す）
    showHint() {
        const v = this.view;
        const command = v && !v.over && (v.myTurn || v.canSetup) ? this.controller?.hint() : null;
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hint = command;
        if (command.type === 'setup') this.picks = new Set(command.good);
        else this.selected = command.from;
        music.play('select');
        this.render();
        if (command.type === 'setup') return this.toast('おすすめの並びにしました');
        // 盤を回して見せている人には、回した座標で言う
        const name = (c) => cellName(this.bottomSeat(v) === 0 ? c : CELLS - 1 - c);
        return this.toast(command.to < 0 ? 'おすすめ：出口から出す' : `おすすめ：${name(command.from)}→${name(command.to)}`);
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        // 盤（とヒントの印）を隠さないように、盤のすぐ上に出す
        const board = $('#board').getBoundingClientRect();
        el.style.top = board.height ? `${Math.max(8, board.top - el.offsetHeight - 8)}px` : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
    }
}

// 持ち時間の選択・対局の時計・時間切れの表示・遊び方は clock-ui.js
export default withClockUI(UI, { game: 'ghost-duel', notify: () => music.play('notify') });
