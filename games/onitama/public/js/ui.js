/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 自分の駒を押すと、動ける先のマスが光る。光るマスを押すと動く
 * - 先に手札のカードを押すと、そのカードの動きだけが光る（もう一度押すと外れる）
 * - 2枚のどちらでも行けるマスを押したときは、使うカードを選ぶ（カードが光る）
 * - 動けないときは、カードを押すと脇のカードと入れ替える
 * 自分は下。オンラインで朱の席のときは、盤を180度回して描く
 */

import { CARDS, CARD_IDS, TEMPLE, seatOf, isMaster, legalMoves } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { normalizeLevel } from './rules.js';
import { symbolsSvg, pieceSvg, templeSvg, cardHtml, gridSvg, SEAT_NAME } from './art.js';
import { pic } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'onitama.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 900;
const LEVEL_NAMES = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 速さが「なし」（動きを減らす設定を含む）

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { level: normalizeLevel(saved.level), cards: saved.cards === 'hidden' ? 'hidden' : 'open' };
    } catch {
        return { level: 'normal', cards: 'open' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.lastSeq = 0;
        this.review = createReview({ fields: ['board', 'current', 'lastMove', 'ply', 'hands', 'side', 'repeat', 'mustPass'] });
        this.selPiece = null;   // 選んだ自分の駒のマス
        this.selCard = null;    // 絞り込みに選んだカード
        this.pendingTo = null;  // 2枚のどちらでも行けるマス（カードを選んでもらう）
        this.slide = null;      // 駒の動きの演出 { from, to }
        this.resultTimer = null;
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'オニタマ',
            game: 'onitama',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [
                { key: 'cards', label: '相手の札', options: [{ value: 'open', label: '見える' }, { value: 'hidden', label: '隠す' }] },
                clockSetting(FISCHER_PRESETS), cpuLevelSetting()
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.render(),
            onError: (message) => this.onControllerError(message),
            onExit: () => {
                this.stopGame();
                this.showTitle();
            }
        });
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

    onControllerError(message) {
        music.play('error');
        this.toast(message);
    }

    // 待った（CPU 戦だけ）：直前の自分の手の前に戻して、画面を描き直す
    undo() {
        if (this.controller?.isOnline || !this.controller?.undo()) return;
        this.beginGame(this.controller);
        music.play('cancel');
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.review.reset();
        this.clearSelection();
        this.peek = null;      // 届くマスを見ている、相手のカード
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const level = this.settings.level;
        const options = this.settings.cards === 'hidden' ? { hidden: true } : {};
        this.startGame({ players: [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU1', isCPU: true, cpuLevel: level }], options });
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
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        $('#screen-game').addEventListener('click', (event) => {
            const delta = reviewStepOf(event);
            if (delta) this.stepReview(delta);
        });
        $('#cpu-level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-level]');
            if (!button) return;
            this.settings.level = button.dataset.level;
            saveSettings(this.settings);
            this.renderSetup();
        });
        $('#cards').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-cards]');
            if (!button) return;
            this.settings.cards = button.dataset.cards;
            saveSettings(this.settings);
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
        // 盤の画面の「もう一度」は、結果の窓のボタンと同じ処理
        $('#again-board').addEventListener('click', () => $('#again').click());
        $('#result-open').addEventListener('click', () => this.showResult());
        // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#undo').addEventListener('click', () => this.undo());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => this.showLog());
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            // 窓の中の余白では閉じない。外側（背景）を押したときだけ閉じる
            dialog.addEventListener('click', event => {
                if (event.target !== dialog) return;
                const box = dialog.getBoundingClientRect();
                if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
            });
        });
        $('#board').addEventListener('click', (event) => {
            const cell = event.target.closest('[data-sq]');
            if (cell) this.onCell(Number(cell.dataset.sq));
        });
        $('#row-top').addEventListener('click', (event) => {
            const card = event.target.closest('button.card[data-card]:not(.side)');
            if (card) this.onPeek(card.dataset.card);
        });
        $('#row-bottom').addEventListener('click', (event) => {
            const card = event.target.closest('button.card[data-card]');
            if (card) this.onCard(card.dataset.card);
        });
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.current === v.you;
    }

    // おすすめの手を示す。駒と行き先を選んでおき、使うカードを光らせる（カードを押せば動く）
    showHint() {
        if (!this.myTurn()) return;
        const command = this.controller?.suggest();
        if (!command) return;
        this.clearSelection();
        if (command.type === 'move') {
            this.selPiece = command.from;
            this.pendingTo = command.to;
        }
        this.hint = command;
        music.play('select');
        this.render();
    }

    clearSelection() {
        this.hint = null;
        this.selPiece = null;
        this.selCard = null;
        this.pendingTo = null;
    }

    // 今の選び方で行けるマス
    targets() {
        if (!this.myTurn() || this.selPiece === null) return [];
        return this.view.moves.filter(m => m.from === this.selPiece && (!this.selCard || m.card === this.selCard)).map(m => m.to);
    }

    onCell(sq) {
        const v = this.view;
        if (!this.myTurn() || v.mustPass) return;
        this.hint = null;
        if (seatOf(v.board[sq]) === v.you) {
            this.selPiece = this.selPiece === sq ? null : sq;
            this.pendingTo = null;
            music.play(this.selPiece === null ? 'cancel' : 'select');
            this.render();
            if (this.selPiece !== null && !this.targets().length) {
                this.toast(this.selCard ? 'この駒は、そのカードでは動けません' : 'この駒は動けません');
            }
            return;
        }
        if (this.selPiece === null || !this.targets().includes(sq)) {
            // 駒の選びだけを外す（選んだカードは残す）
            this.selPiece = null;
            this.pendingTo = null;
            return this.render();
        }
        const cards = [...new Set(v.moves.filter(m => m.from === this.selPiece && m.to === sq && (!this.selCard || m.card === this.selCard)).map(m => m.card))];
        if (cards.length === 1) return this.send({ type: 'move', card: cards[0], from: this.selPiece, to: sq });
        this.pendingTo = sq;
        music.play('select');
        this.render();
    }

    // 相手のカードを押すと、そのカードで相手の駒が届くマスを出す（もう一度押すと消す）
    onPeek(card) {
        this.peek = this.peek === card ? null : card;
        music.play(this.peek ? 'select' : 'cancel');
        this.render();
        if (this.peek) this.toast(`赤い印：相手が${CARDS[card].name}で届くマス`);
    }

    // 相手が this.peek で届くマス（手札になくなったら消える）
    threats(view) {
        const them = 1 - (view.you ?? 0);
        if (!this.peek || view.over || !view.hands[them].includes(this.peek)) return new Set();
        const hands = [[], []];
        hands[them] = [this.peek];
        return new Set(legalMoves({ board: view.board, hands }, them).map(m => m.to));
    }

    onCard(card) {
        const v = this.view;
        if (!this.myTurn() || !v.hands[v.you].includes(card)) return;
        if (v.mustPass) return this.send({ type: 'pass', card });
        if (this.pendingTo !== null) {
            const ok = v.moves.some(m => m.card === card && m.from === this.selPiece && m.to === this.pendingTo);
            if (ok) return this.send({ type: 'move', card, from: this.selPiece, to: this.pendingTo });
        }
        this.selCard = this.selCard === card ? null : card;
        this.pendingTo = null;
        music.play(this.selCard === null ? 'cancel' : 'select');
        this.render();
    }

    send(command) {
        const ok = this.controller?.send(command);
        if (ok) this.clearSelection();
        else this.render();
        return ok;
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        document.querySelectorAll('#cpu-level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
        document.querySelectorAll('#cards button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.cards === this.settings.cards)));
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['tiger', 'dragon', 'crane'].map((card, i) => `<span class="fan" style="--i:${i - 1}">${cardHtml(card)}</span>`).join('');
    }

    renderHelp() {
        const cards = CARD_IDS.map(id => `<li>${gridSvg(id, { cls: 'mini' })}<span>${CARDS[id].name}<small>${CARDS[id].stamp === 'blue' ? '藍' : '朱'}</small></span></li>`).join('');
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>5×5 の盤で、師匠1つと弟子4つを動かします。相手の師匠を取るか（石の道）、自分の師匠を相手の神殿の門（相手の師匠が最初にいたマス）に入れたら（川の道）勝ちです。</p>
            ${pic('stone')}
            ${pic('stream')}
            <h3>はじめに</h3>
            <p>動きのカード16枚から5枚を使います。各自2枚を手札にし、1枚を脇に置きます。脇のカードの右上の印の色（藍か朱）の人が先手です。</p>
            <h3>手番</h3>
            <ul class="help-list">
                <li><strong>動く</strong><span>手札のカード1枚を選び、自分の駒1つを、カードの図の色の付いたマスへ動かす。真ん中の黒いマスが駒。図は自分から見た向き</span></li>
                <li><strong>取る</strong><span>相手の駒のマスに動いたら、その駒を取る。ほかの駒は飛び越えてよい。盤の外と自分の駒のマスには動けない</span></li>
                <li><strong>入れ替える</strong><span>使ったカードを、相手の向きに回して脇に置き、脇にあったカードを手札に入れる</span></li>
            </ul>
            ${pic('move')}
            ${pic('swap')}
            <p>動ける手があれば必ず動きます。どのカードでも動けないときだけ、駒を動かさずにカード1枚を脇と入れ替えます。</p>
            <h3>札を隠す遊び方</h3>
            <p>「相手の札：隠す」を選ぶと、相手の手札は裏向きになります。一度脇に出たカードは、相手の手に渡ったあとも見えます。CPU にも、あなたの伏せた札は分かりません。終局のあとは、すべて見えます。</p>
            <h3>引き分け</h3>
            <p>同じ局面（盤・手札・脇・手番）が3回目に現れたら千日手で引き分け。300手で決着がつかないときも引き分けです。</p>
            <h3>操作</h3>
            <p>相手のカードを押すと、そのカードで相手の駒が届くマスに赤い印が出ます。自分の駒を押すと、行ける先が光ります。光るマスを押すと動きます。先にカードを押すと、そのカードの動きだけが光ります。2枚のどちらでも行けるマスでは、使うカードを押して選びます。上の帯の矢印で1手戻せます（待った。CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。</p>
            <p>終局のあとは、右下の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。</p>
            <h3 data-tab="動きのカード">動きのカード（16枚）</h3>
            <ul class="card-list">${cards}</ul>`;
    }

    // ---- ゲーム画面 ----

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。
    recordLocalResult(winners) {
        const controller = this.controller;
        if (!controller || controller.isOnline || this.recordedController === controller) return;
        this.recordedController = controller;
        recordResult({
            game: GAME,
            id: `${GAME}-${controller.game.options.seed}`,
            outcome: outcomeFromWinners(winners, controller.humanSeat, controller.game.players.length)
        });
    }

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        this.review.record(view);
        if (!this.myTurn()) this.clearSelection();
        $('#hint').disabled = !this.myTurn();
        $('#undo').disabled = !view.canUndo;
        $('#undo').hidden = Boolean(this.controller?.isOnline); // 待ったはローカル対戦だけ
        $('#hint').hidden = Boolean(this.controller?.isOnline) || view.over; // ヒントはローカル対戦だけ
        // 終局のあとは、使えなくなるヒントの代わりに「もう一度」「結果」を出す（結果を閉じて盤を見ても戻れる）
        $('#again-board').hidden = !view.over || Boolean(this.controller.lobby?.spectator);
        $('#result-open').hidden = !view.over;
        this.playEvents(view, prev);
        this.renderStatus(view);
        this.renderBoard(view);
        this.renderRows(view);
        if ($('#log').open) this.renderLog();
        if (view.over) this.recordLocalResult(view.winner === null ? [0, 1] : [view.winner]); // 引き分けは両方の席を勝ちとして渡す
        if (view.over && !$('#result').open && !this.resultTimer && !this.resultShown) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
        // 終局のあとの見返し
        const review = this.review.status(view, !this.controller.isOnline);
        paintReviewButtons($('#screen-game'), review);
        if (review?.reviewing) $('#status').textContent = reviewLabel(review);
    }

    // delta 手進む（負なら戻る）。盤などの表示だけを変え、音や演出は出し直さない
    stepReview(delta) {
        const controller = this.controller;
        if (!controller || !this.view?.over) return;
        this.review.step(delta, controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null, { reveal: true })));
        // 見返し始めたら、結果の窓はあとから出さない
        this.resultTimer?.();
        this.resultTimer = null;
        this.resultShown = true;
        this.hint = null;
        this.render();
    }

    statusText(view) {
        if (view.over) {
            if (view.winner === null) return '引き分け';
            return view.winner === view.you ? 'あなたの勝ち' : '相手の勝ち';
        }
        if (!this.myTurn()) return '相手の番';
        if (view.mustPass) return '動けない。カードを1枚脇へ';
        if (this.pendingTo !== null) return 'カードを選ぶ';
        return 'あなたの番';
    }

    renderStatus(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const seat = view.current;
        const dot = view.over ? '' : `<span class="dot s${seat}"></span>`;
        const repeat = !view.over && view.repeat >= 2 ? `<span class="repeat" title="同じ局面が3回目で引き分け">同じ局面 ${view.repeat}回目</span>` : '';
        $('#status').innerHTML = `${dot}<span>${escapeHtml(this.statusText(view))}</span>${repeat}`;
    }

    // 盤は、自分が下になる向きで描く
    displaySq(i) {
        return this.view.you === 1 ? 24 - i : i;
    }

    renderBoard(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const targets = new Set(this.targets());
        const last = view.lastMove && !view.lastMove.pass ? view.lastMove : null;
        const mine = this.myTurn() && !view.mustPass;
        const threats = this.threats(view);
        const cells = [];
        for (let i = 0; i < 25; i++) {
            const sq = this.displaySq(i);
            const p = view.board[sq];
            const s = seatOf(p);
            const cls = [
                'cell',
                (Math.floor(i / 5) + i) % 2 ? 'alt' : '',
                targets.has(sq) ? 'target' : '',
                this.pendingTo === sq ? 'pending' : '',
                this.selPiece === sq ? 'selected' : '',
                mine && s === view.you && view.moves.some(m => m.from === sq) && this.selPiece === null ? 'can' : '',
                last?.to === sq ? 'last' : '',
                last?.from === sq ? 'last-from' : '',
                threats.has(sq) ? 'threat' : ''
            ].join(' ');
            const temple = TEMPLE.includes(sq) ? `<span class="temple-mark t${TEMPLE.indexOf(sq)}">${templeSvg()}</span>` : '';
            const piece = p ? `<span class="piece-wrap ${this.slide?.to === sq ? 'slide' : ''}" ${this.slide?.to === sq ? `style="--dx:${this.slide.dx};--dy:${this.slide.dy}"` : ''}>${pieceSvg(s, isMaster(p))}</span>` : '';
            cells.push(`<button class="${cls}" data-sq="${sq}" aria-label="マス${sq}">${temple}${piece}${targets.has(sq) && p ? '<span class="hit"></span>' : ''}</button>`);
        }
        $('#board').innerHTML = cells.join('');
        this.slide = null;
    }

    renderRows(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const online = Boolean(this.controller?.isOnline);
        const me = view.you ?? 0;
        const them = 1 - me;
        const sideRow = view.over ? null : view.current;
        const row = (seat, bottom) => {
            const hand = view.hands[seat].map(card => {
                if (!card) return '<div class="card back" role="img" aria-label="伏せたカード"></div>';
                const cls = [];
                if (bottom && this.myTurn()) {
                    if (view.mustPass) cls.push('choose');
                    else if (this.pendingTo !== null) {
                        if (view.moves.some(m => m.card === card && m.from === this.selPiece && m.to === this.pendingTo)) cls.push('choose');
                    } else if (this.selCard === card) cls.push('picked');
                    if (this.hint?.card === card) cls.push('suggested');
                    else if (this.selCard) cls.push('dim');
                }
                const peek = !bottom && !view.over;
                if (peek && this.peek === card) cls.push('peeking');
                const attrs = bottom ? 'type="button"' : peek ? `type="button" aria-pressed="${this.peek === card}"` : '';
                return cardHtml(card, { flip: !bottom, cls: cls.join(' '), tag: bottom || peek ? 'button' : 'div', attrs });
            }).join('');
            const side = sideRow === seat
                ? `<div class="side-slot"><span class="side-label">次</span>${cardHtml(view.side, { flip: !bottom, cls: `side compact ${this.freshSide ? 'fresh' : ''}` })}</div>`
                : `<div class="side-slot empty"><span class="who s${seat}">${SEAT_NAME[seat]}</span></div>`;
            // オンラインでは、両方の行に色と名前を出し、自分の行に「あなた」を付ける（観戦は you が null）
            const tag = online
                ? `<span class="row-tag"><span class="dot s${seat}"></span><span>${SEAT_NAME[seat]}</span>${view.you === seat ? '<b>あなた</b>' : ''}<span class="row-name">${escapeHtml(view.players[seat].name)}</span></span>`
                : '';
            return `${hand}${side}${tag}`;
        };
        $('#row-top').classList.toggle('online', online);
        $('#row-bottom').classList.toggle('online', online);
        $('#row-top').dataset.seat = them;
        $('#row-bottom').dataset.seat = me;
        $('#row-top').innerHTML = row(them, false);
        $('#row-bottom').innerHTML = row(me, true);
        $('#row-bottom').classList.toggle('active', this.myTurn());
        this.freshSide = false;
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        // 待ったで最初まで戻すと events が空になるので 0 に戻す（オンラインは待ったがないので、前の番号を残す）
        this.lastSeq = view.events.at(-1)?.seq ?? (this.controller?.isOnline ? this.lastSeq : 0);
        if (!prev || !fresh.length) return;
        const move = [...fresh].reverse().find(e => e.type === 'move');
        // 音：終わったら勝ち負け、自分の手は置く・取る、相手の手のあとは自分の番
        if (view.over && !prev.over) music.play(view.winner === null ? 'notify' : view.winner === view.you ? 'win' : 'lose');
        else if (move?.seat === view.you) music.play(move.captured ? 'capture' : 'place');
        else if (move) music.play(this.myTurn() ? 'turn' : 'notify');
        if (!move) return;
        this.freshSide = true;
        if (move.pass || reduceMotion()) return;
        // 駒が元のマスから滑ってくる（表示の向きでの差）
        const pos = (sq) => {
            const i = view.you === 1 ? 24 - sq : sq;
            return [i % 5, Math.floor(i / 5)];
        };
        const [fc, fr] = pos(move.from);
        const [tc, tr] = pos(move.to);
        this.slide = { to: move.to, dx: fc - tc, dy: fr - tr };
        // 駒の滑りが終わるまで、CPU の手を待たせる
        Motion.hold(320);
        if (view.you !== null && move.seat !== view.you && !view.over) {
            const name = CARDS[move.card].name;
            const taken = move.captured ? `、${isMaster(move.captured) ? '師匠' : '弟子'}を取られました` : '';
            this.toast(move.pass ? `相手は動けず、${name}を脇へ` : `相手は${name}で動きました${taken}`);
        } else if (move.captured && move.seat !== view.you) this.toast(isMaster(move.captured) ? '師匠を取られました' : '弟子を取られました');
    }

    // ---- ダイアログ ----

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
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const lost = v.you !== null && v.winner !== v.you;
        const way = {
            stone: v.you === null ? '石の道：師匠を取った' : lost ? '石の道：あなたの師匠を取られた' : '石の道：相手の師匠を取った',
            stream: lost ? '川の道：相手の師匠が、あなたの神殿の門に入った' : '川の道：師匠が相手の神殿の門に入った',
            repetition: '千日手：同じ局面が3回目', limit: '300手で決着がつかない'
        }[v.result];
        $('#result-title').textContent = v.winner === null ? '引き分け' : v.you === null ? `${v.players[v.winner].name}の勝ち` : (v.winner === v.you ? 'あなたの勝ち' : '相手の勝ち');
        $('#result-text').textContent = `${way}（${v.ply}手）`;
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        // 盤（とヒントの印）を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('#board').getBoundingClientRect();
        el.style.top = board.height ? `${Math.max(8, board.top - el.offsetHeight - 8)}px` : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2000);
    }
}

// 持ち時間の選択・対局の時計・時間切れの表示・遊び方は clock-ui.js
export default withClockUI(UI, { game: 'onitama', seats: '#row-top, #row-bottom', notify: () => music.play('notify') });
