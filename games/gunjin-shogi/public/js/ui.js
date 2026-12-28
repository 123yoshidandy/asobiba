/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 配置：自分の陣の駒を2つ続けて押すと入れ替わる。「おまかせ」で並べ直し、「配置を決める」で出す
 * - 対戦：自分の駒を押すと、動ける先のマスが光る。光るマスを押すと動く。相手の駒のマスは、ぶつかる先（審判が勝敗だけを告げる）
 * 自分は下。オンラインで上の席のときは、盤を180度回して描く。相手の駒の種類は、ビューに入っていないので描けない
 */

import { TYPES, TYPE_IDS, COLS, ROWS, CELLS, ZONE_SIZE, zoneCells, normalizeLevel, isValidLayout } from './rules.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { pieceSvg, MOVE_NOTE } from './art.js';
import { makeLayout } from './cpu-player.js';
import { pic } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { slidesIn, refereeFrom, logLines } from './game-view.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { BYOYOMI_PRESETS } from './clock-kit.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'gunjin-shogi.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const DRAFT_KEY = 'gunjin-shogi.draft';
const GUARD_MS = 450; // ボタンの意味が替わった直後の、指やマウスの押し直しは無視する
const RESULT_DELAY_MS = 1100;
const LEVEL_NAMES = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
const OUTCOME_TEXT = {
    win: ['◯', 'あなたの駒の勝ち', (name) => (name ? `あなたの${name}が相手の駒を取った` : '相手の駒を取った')],
    lose: ['✕', 'あなたの駒の負け', (name) => (name ? `あなたの${name}を失った` : '駒を失った')],
    tie: ['△', '相打ち', (name) => (name ? `あなたの${name}と相手の駒が取り除かれた` : '両方が取り除かれた')]
};

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定（OS の「視差効果を減らす」）

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { level: normalizeLevel(saved.level) };
    } catch {
        return { level: 'normal' };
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
        this.sel = null;          // 選んだ自分の駒のマス
        this.hint = null;         // ヒントで示した手
        this.draft = null;        // 配置の下書き（陣のマスの昇順の種類の並び）
        this.draftSel = null;     // 入れ替え元に選んだ、下書きの位置
        this.slide = null;        // 駒の動きの演出 { to, dx, dy }
        this.arranged = false;    // 配置を手で入れ替えた（「おまかせ」は2回押し）
        this.autoArmed = false;
        this.flash = null;        // ぶつかったマスの印 { sq, outcome }
        this.resultTimer = null;
        this.review = createReview({ fields: ['pieces', 'board', 'lastMove', 'recent', 'clashes', 'events', 'ply', 'phase', 'current'] });   // 終局のあとの見返し
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: '軍人将棋',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [clockSetting(BYOYOMI_PRESETS), cpuLevelSetting()],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.render(),
            onError: (message) => this.onControllerError(message),
            onExit: () => {
                this.stopGame();
                this.showTitle();
            }
        });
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

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.review.reset();
        this.draft = null;
        this.draftSel = null;
        this.arranged = false;
        this.autoArmed = false;
        this.flash = null;
        this.clearSelection();
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const level = this.settings.level;
        this.startGame({ players: [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU1', isCPU: true, cpuLevel: level }], options: {} });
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
        // 結果を閉じて盤を見たあとの戻り口
        $('#result-open').addEventListener('click', () => this.showResult());
        // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#hint').addEventListener('click', () => this.showHint());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => this.showLog());
        $('#auto-layout').addEventListener('click', (event) => {
            // detail が 0 の click（キーボード）は通す
            if (event.detail > 0 && performance.now() < (this.guardUntil ?? 0)) return;
            this.autoLayout();
        });
        $('#submit-layout').addEventListener('click', () => this.submitLayout());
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
    }

    // ---- 配置 ----

    // 今、自分が配置を並べている最中か
    arranging() {
        const v = this.view;
        return !!v && v.phase === 'setup' && v.you !== null && !v.ready[v.you];
    }

    // 下書きは対戦ごとに控える（ホームに戻ったり読み込み直したりしても残る）
    draftKey() {
        const c = this.controller;
        const match = c?.isOnline ? `${c.net?.session?.roomCode}:${c.net?.matchId}` : c?.game?.options.seed;
        return `${match}:${this.view.you}`;
    }

    ensureDraft() {
        if (this.draft) return;
        const saved = loadJson(DRAFT_KEY, null);
        if (saved?.key === this.draftKey() && isValidLayout(saved.layout)) {
            this.draft = [...saved.layout];
            this.arranged = saved.arranged === true;
        } else this.draft = makeLayout(Math.random, this.view.you, 'solid');
    }

    saveDraft() {
        saveJson(DRAFT_KEY, { key: this.draftKey(), layout: this.draft, arranged: this.arranged });
    }

    autoLayout() {
        if (!this.arranging()) return;
        // 手で並べた配置は、もう一度押すまで消さない
        if (this.arranged && !this.autoArmed) {
            this.autoArmed = true;
            this.guardUntil = performance.now() + GUARD_MS;
            music.play('select');
            return this.render();
        }
        this.draft = makeLayout(Math.random, this.view.you, 'solid');
        this.draftSel = null;
        this.arranged = false;
        this.autoArmed = false;
        this.saveDraft();
        music.play('shuffle');
        this.render();
    }

    submitLayout() {
        if (!this.arranging()) return;
        this.ensureDraft();
        const ok = this.controller?.send({ type: 'setup', layout: this.draft });
        if (ok) {
            this.draftSel = null;
            music.play('place');
        } else this.render();
    }

    onSetupCell(sq) {
        const i = zoneCells(this.view.you).indexOf(sq);
        if (i < 0) return;
        this.ensureDraft();
        this.autoArmed = false;
        if (this.draftSel === null) {
            this.draftSel = i;
            music.play('select');
        } else if (this.draftSel === i) {
            this.draftSel = null;
            music.play('cancel');
        } else {
            [this.draft[this.draftSel], this.draft[i]] = [this.draft[i], this.draft[this.draftSel]];
            this.draftSel = null;
            this.arranged = true;
            this.saveDraft();
            music.play('place');
        }
        this.render();
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.phase === 'play' && v.current === v.you;
    }

    // おすすめの手を示す。駒と行き先に印を付ける（押せば動く）
    showHint() {
        if (!this.myTurn()) return;
        const command = this.controller?.suggest();
        if (!command || command.type !== 'move') return;
        this.clearSelection();
        this.sel = command.from;
        this.hint = command;
        music.play('select');
        this.render();
    }

    clearSelection() {
        this.hint = null;
        this.sel = null;
    }

    targets() {
        if (!this.myTurn() || this.sel === null) return [];
        return this.view.moves.filter(m => m.from === this.sel).map(m => m.to);
    }

    pieceAt(sq) {
        const id = this.view.board[sq];
        return id >= 0 ? this.view.pieces[id] : null;
    }

    onCell(sq) {
        const v = this.view;
        if (!v) return;
        if (this.arranging()) return this.onSetupCell(sq);
        if (!this.myTurn()) return;
        this.hint = null;
        const p = this.pieceAt(sq);
        if (p && p.seat === v.you) {
            this.sel = this.sel === sq ? null : sq;
            music.play(this.sel === null ? 'cancel' : 'select');
            if (this.sel !== null && !this.targets().length) {
                this.toast(TYPES[p.type]?.move === 'none' ? `${TYPES[p.type].name}は動けません` : 'この駒は、動ける先がありません');
            }
            return this.render();
        }
        if (this.sel === null || !this.targets().includes(sq)) {
            if (this.sel !== null && this.targets().length) this.toast('そこへは動けません');
            this.clearSelection();
            return this.render();
        }
        const ok = this.controller?.send({ type: 'move', from: this.sel, to: sq });
        if (ok) this.clearSelection();
        else this.render();
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        document.querySelectorAll('#cpu-level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['chujo', 'taisho', 'hikoki'].map((type, i) => `<span class="fan" style="--i:${i - 1}">${pieceSvg(type, { mine: true })}</span>`).join('');
    }

    renderHelp() {
        // 強い順。同じ強さ（相打ちになる）の駒は、同じ組に入れる
        const ranks = [['taisho'], ['chujo'], ['shojo'], ['taisa'], ['chusa', 'hikoki'], ['shosa', 'sensha'], ['taii'], ['chui'], ['kihei'], ['shoi'], ['kohei']]
            .map(group => `<li>${group.map(id => `${pieceSvg(id, { mine: true })}`).join('')}<span>${group.map(id => TYPES[id].name).join('＝')}</span></li>`).join('');
        const kinds = ['step', 'rider', 'tank', 'flyer', 'none'].map(kind => {
            const names = TYPE_IDS.filter(id => TYPES[id].move === kind).map(id => TYPES[id].name).join('・');
            return `<li><strong>${MOVE_NOTE[kind].split('（')[0]}</strong><span>${names}${MOVE_NOTE[kind].includes('（') ? `（${MOVE_NOTE[kind].split('（')[1]}` : ''}</span></li>`;
        }).join('');
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p><b>相手の軍旗を取る</b>か、<b>相手に動かせる駒をなくさせる</b>と勝ちです。相手の駒の種類は見えません。ぶつかると、審判が勝ち・負け・相打ちだけを告げるので、それをもとに相手の駒を推理します。終わったあとは、‹ › で1手ずつ見返せます（相手の駒の種類も開きます）。</p>
            ${pic('flag')}
            <h3>配置</h3>
            <p>盤は横7×縦8。自分の陣（手前の3段・21マス）に、21枚の駒を並べます。駒を2つ続けて押すと入れ替わります。「おまかせ」で並べ直せます。相手の配置は、ぶつかるまで分かりません。</p>
            ${pic('board')}
            <h3>手番</h3>
            <p>先手から交代で、駒を1つ動かします。動き方は駒の種類ごとに決まっています（斜めには動けません）。相手の駒のいるマスに動くと、ぶつかります。</p>
            <ul class="help-list">${kinds}</ul>
            ${pic('tank')}
            ${pic('fly')}
            <h3>ぶつかる</h3>
            <p>審判が強さを比べ、強いほうが残ります。同じ強さなら相打ちで、両方とも取り除かれます。審判が告げるのは「勝ち・負け・相打ち」だけで、相手の駒の種類は分かりません。</p>
            ${pic('clash')}
            <h3 data-tab="強さと特別な駒">強さと特別な駒</h3>
            <p>強い順に並べると次のとおりです。「＝」の駒どうしは同じ強さで、ぶつかると相打ちです。</p>
            <ul class="rank-list">${ranks}</ul>
            <ul class="help-list">
                <li><strong>地雷</strong><span>動かない。工兵以外でぶつかった駒は負け（地雷は残る）。工兵が当たると地雷が取り除かれる</span></li>
                <li><strong>スパイ</strong><span>大将に自分から攻め込んだときだけ大将に勝つ。ほかの駒には負ける</span></li>
                <li><strong>飛行機</strong><span>駒を飛び越えて、縦横に4マスまで動ける。地雷には負ける</span></li>
                <li><strong>軍旗</strong><span>動かない。ぶつかられたら負け（取られたら、その人の負け）</span></li>
            </ul>
            ${pic('mine')}
            ${pic('spy')}
            <h3>手がかり</h3>
            <p>動いた駒は、地雷でも軍旗でもありません。相手の駒に付く点は、その駒が動いたこと（1つ）、2マス以上動いたこと（2つ）、3マス以上動いたこと（3つ。飛行機）を表します。ぶつかった結果と合わせて、相手の駒の種類を推理しましょう。</p>
            <h3>引き分け</h3>
            <p>600手（両者300手ずつ）で決着がつかないときは引き分けです。</p>
            <h3>操作</h3>
            <p>自分の駒を押すと、行ける先が光ります（相手の駒のマスは、ぶつかる先として枠が付きます）。光るマスを押すと動きます。電球のボタンで、おすすめの手を示します。</p>`;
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
        if (!this.myTurn()) this.clearSelection();
        $('#hint').disabled = !this.myTurn();
        $('#hint').hidden = Boolean(this.controller?.isOnline) || view.over; // ヒントはローカル対戦だけ
        // 終局のあとは、使えなくなるヒントの代わりに「結果」を出す（結果を閉じて盤を見ても戻れる）
        $('#result-open').hidden = !view.over;
        this.review.record(view);
        this.playEvents(view, prev);
        const shown = this.shownView(view);
        this.renderStatus(view);
        this.renderBoard(shown);
        this.renderRows(shown);
        const review = this.review.status(view, !this.controller.isOnline);
        paintReviewButtons($('#screen-game'), review);
        if (review?.reviewing) $('#status').innerHTML = `<span>${reviewLabel(review)}</span>`;
        if ($('#log').open) this.renderLog();
        if (view.over) this.recordLocalResult(view.winner === null ? [0, 1] : [view.winner]); // 引き分けは両方の席を勝ちとして渡す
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
        this.render();
    }

    statusText(view) {
        if (view.over) {
            if (view.winner === null) return '引き分け';
            return view.winner === view.you ? 'あなたの勝ち' : '相手の勝ち';
        }
        if (view.phase === 'setup') return this.arranging() ? '駒を並べる' : '相手を待っています';
        return this.myTurn() ? 'あなたの番' : '相手の番';
    }

    renderStatus(view) {
        const showTurn = view.phase === 'play' && !view.over;
        const dot = showTurn ? `<span class="dot ${this.myTurn() ? 'mine' : 'foe'}" aria-hidden="true"></span>` : '';
        $('#status').innerHTML = `${dot}<span>${escapeHtml(this.statusText(view))}</span>`;
    }

    // 盤は、自分が下になる向きで描く
    displaySq(i) {
        return this.view.you === 1 ? CELLS - 1 - i : i;
    }

    renderBoard(view) {
        const me = view.you ?? 0;
        const setup = view.phase === 'setup';
        const arranging = this.arranging();
        const targets = new Set(this.targets());
        const mineZone = new Set(zoneCells(me));
        const foeZone = new Set(zoneCells(1 - me));
        const zoneIndex = new Map(zoneCells(me).map((sq, i) => [sq, i]));
        const last = view.lastMove;
        const canMove = new Set(this.myTurn() ? view.moves.map(m => m.from) : []);
        if (arranging) this.ensureDraft();
        const layout = arranging ? this.draft : view.layout;
        const cells = [];
        for (let i = 0; i < CELLS; i++) {
            const sq = this.displaySq(i);
            let piece = '';
            let mine = false;
            if (setup) {
                if (mineZone.has(sq) && layout) {
                    mine = true;
                    piece = pieceSvg(layout[zoneIndex.get(sq)], { mine: true });
                }
            } else {
                const p = view.board[sq] >= 0 ? view.pieces[view.board[sq]] : null;
                if (p) {
                    mine = p.seat === me;
                    piece = pieceSvg(p.type, { mine, moved: p.moved, reach: p.reach });
                }
            }
            const attack = targets.has(sq) && !!piece;
            const flash = this.flash?.sq === sq ? `flash-${this.flash.outcome}` : '';
            const cls = [
                'cell',
                mineZone.has(sq) ? 'z-me' : foeZone.has(sq) ? 'z-foe' : 'z-mid',
                targets.has(sq) ? 'target' : '',
                attack ? 'attack' : '',
                (arranging ? zoneIndex.get(sq) === this.draftSel : this.sel === sq) ? 'selected' : '',
                !arranging && canMove.has(sq) && this.sel === null ? 'can' : '',
                !setup && last && (last.from === sq || last.to === sq) ? 'last' : '',
                this.hint && (this.hint.from === sq || this.hint.to === sq) ? 'recommended' : '',
                flash
            ].filter(Boolean).join(' ');
            const slide = this.slide?.to === sq && piece ? ` style="--dx:${this.slide.dx};--dy:${this.slide.dy}"` : '';
            const wrap = piece ? `<span class="piece-wrap ${this.slide?.to === sq ? 'slide' : ''} ${mine ? '' : 'foe'}"${slide}>${piece}</span>` : '';
            const mark = attack ? '<span class="atk-mark" aria-hidden="true">⚔</span>' : '';
            // マスの呼び方は自分の向き（記録と同じ）。左端に段、下端に列の数字を出す
            const col = (i % COLS) + 1;
            const row = Math.floor(i / COLS) + 1;
            const coords = `${col === 1 ? `<span class="coord row" aria-hidden="true">${row}</span>` : ''}${row === ROWS ? `<span class="coord col" aria-hidden="true">${col}</span>` : ''}`;
            cells.push(`<button class="${cls}" data-sq="${sq}" aria-label="${col}列${row}段">${wrap}${mark}${coords}</button>`);
        }
        $('#board').innerHTML = cells.join('');
        this.slide = null;
        this.flash = null;
    }

    renderRows(view) {
        const me = view.you ?? 0;
        const mine = view.pieces.filter(p => p.seat === me);
        const foe = view.pieces.filter(p => p.seat !== me);
        const left = (list) => list.filter(p => p.alive).length;
        const foeName = view.players[1 - me]?.name ?? '相手';
        const total = view.phase === 'setup' ? ZONE_SIZE : null;
        // 取り除かれた駒は、種類ごとにまとめる（強い順）。相手の駒は、終局まで種類が分からないので枚数だけ
        const chips = (list, cls) => TYPE_IDS.map(t => [t, list.filter(p => p.type === t).length]).filter(([, n]) => n)
            .map(([t, n]) => `<span class="chip ${cls}">${TYPES[t].name}${n > 1 ? `×${n}` : ''}</span>`).join('');
        const foeLost = foe.filter(p => !p.alive);
        $('#row-top').dataset.seat = 1 - me;
        $('#row-bottom').dataset.seat = me;
        $('#row-top').innerHTML = `<span class="who foe">${escapeHtml(foeName)}</span><span class="count">${view.phase === 'setup' ? (view.ready[1 - me] ? '配置済み' : '配置中') : `残り ${left(foe)}/${ZONE_SIZE}`}</span>`
            + (view.over ? `<span class="lost">${chips(foeLost, 'foe')}</span>` : '');
        const lostMine = chips(mine.filter(p => !p.alive), 'mine');
        const arranging = this.arranging();
        $('#row-bottom').innerHTML = arranging ? '' : `<span class="who mine">あなた</span><span class="count">${total ? '配置済み' : `残り ${left(mine)}/${ZONE_SIZE}`}</span><span class="lost">${lostMine}</span>`;
        $('#setup-actions').hidden = !arranging;
        $('#row-bottom').hidden = arranging;
        $('#auto-layout').textContent = this.autoArmed ? 'もう一度で並べ直す' : 'おまかせ';
        // 審判の知らせ（場所は取ったままにして、盤が動かないようにする）
        const r = refereeFrom(view);
        const el = $('#referee');
        if (r && view.phase === 'play') {
            const [mark, title, detail] = OUTCOME_TEXT[r.outcome];
            el.className = `referee ${r.outcome}`;
            el.innerHTML = `<b>審判：${mark} ${title}</b><span>${detail(r.name)}</span>`;
        } else {
            el.className = 'referee idle';
            el.innerHTML = '<b>審判</b><span>ぶつかると、ここに結果が出ます</span>';
        }
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = view.events.at(-1)?.seq ?? this.lastSeq;
        if (!prev || !fresh.length) return;
        const me = view.you;
        const clash = [...fresh].reverse().find(e => e.type === 'clash');
        const move = [...fresh].reverse().find(e => e.type === 'move' || e.type === 'clash');
        const start = fresh.find(e => e.type === 'start');
        let outcome = null;
        if (clash) {
            // 審判の知らせ：自分から見た結果にする（相手が攻め手なら、勝ち負けが逆）
            outcome = clash.seat === me ? clash.outcome : { win: 'lose', lose: 'win', tie: 'tie' }[clash.outcome];
            this.flash = { sq: clash.to, outcome };
        }
        // 音：終わったら勝ち負け、ぶつかったら結果、自分の手は置く、相手の手のあとは自分の番
        if (view.over && !prev.over) music.play(view.winner === null ? 'notify' : view.winner === me ? 'win' : 'lose');
        else if (clash) music.play(outcome === 'win' ? 'capture' : outcome === 'lose' ? 'pay' : 'notify');
        else if (move) music.play(move.seat === me ? 'place' : (this.myTurn() ? 'turn' : 'notify'));
        else if (start) music.play('shuffle');
        if (!move || !slidesIn(move) || reduceMotion()) return;
        // 駒が元のマスから滑ってくる（表示の向きでの差）。ぶつかって負けたときは、動いた駒がない
        const pos = (sq) => {
            const i = me === 1 ? CELLS - 1 - sq : sq;
            return [i % COLS, Math.floor(i / COLS)];
        };
        const [fc, fr] = pos(move.from);
        const [tc, tr] = pos(move.to);
        this.slide = { to: move.to, dx: fc - tc, dy: fr - tr };
        Motion.hold(320); // 駒の滑りが終わるまで、CPU の手を待たせる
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
        $('#log-list').innerHTML = logLines(this.view).slice(-200).map(text => `<li>${escapeHtml(text)}</li>`).join('');
    }

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const won = v.winner === v.you;
        const way = {
            flag: v.you === null ? '軍旗が取られました' : won ? '相手の軍旗を取りました' : '軍旗を取られました',
            stuck: v.you === null ? '動かせる駒がなくなりました' : won ? '相手に動かせる駒がなくなりました' : '動かせる駒がなくなりました',
            limit: '600手で決着がつきませんでした'
        }[v.result];
        $('#result-title').textContent = v.winner === null ? '引き分け' : v.you === null ? `${v.players[v.winner].name}の勝ち` : (won ? 'あなたの勝ち' : '相手の勝ち');
        $('#result-text').textContent = `${way}（${v.ply}手）。盤の駒の種類を明かしました`;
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
export default withClockUI(UI, { game: 'gunjin-shogi', presets: BYOYOMI_PRESETS, seats: '#row-top, #row-bottom', notify: () => music.play('notify') });
