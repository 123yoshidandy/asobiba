/**
 * ロイヤル・ゲーム・オブ・ウルの画面
 * - 盤（#board）は縦長の SVG。自分の道は右の列と中の列で、点線で示す。動かせる駒は光り、行き先に丸が出る
 * - 下に、賽（#dice）と操作（#actions）。自分の番に「賽を振る」を押すと振り、駒か行き先を選ぶ
 * - 取る・花・上がり・進めないことは、盤の上に大きく出す
 * - 人の欄（#status）に、駒の色と模様・名前・上がりの数を出す
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, reviewStepOf, reviewButtonHtml, reviewLabel } from './review-kit.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import * as Motion from './motion/motion.js';
import { DONE, START, blockedReason, isRosette } from './rules.js';
import { eventText, lastMoveOf, normalizePieces } from './game.js';
import { normalizeLevel } from './cpu-player.js';
import * as art from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'royal-ur';
const SETTINGS_KEY = 'royal-ur.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CALLOUT_MS = 1500;          // 盤の上の知らせを出しておく時間
const $ = (id) => document.getElementById(id);
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function loadSettings(key = SETTINGS_KEY) {
    const s = loadJson(key, null);
    return { pieces: normalizePieces(s?.pieces), level: normalizeLevel(s?.level) };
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
        this.review = createReview({ fields: ['players', 'current', 'roll', 'dice', 'events', 'commandCount'], plyOf: (view) => view.commandCount });
        this.hint = null;         // ヒント { seq, key }
        this.resultShown = false;
        this.resultTimer = null;  // 結果の表示の予約（Motion.afterIdle の取り消し）
        this.lastSeq = 0;         // 描いた最後の出来事の番号
        this.log = [];            // 履歴の行（ビューの出来事から作る）
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2〜4人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'ロイヤル・ゲーム・オブ・ウル',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] },
                { key: 'pieces', label: '駒の数', options: [{ value: '7', label: '7つ' }, { value: '4', label: '4つ（短い対局）' }] }
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => this.showTitle()
        });
        this.bind();
        this.drawStaticArt();
        // 動き：CSS の動きの長さに倍率を掛け、「視差効果を減らす」なら動かさない
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
    }

    drawStaticArt() {
        const players = [{ pieces: [0, 3, 8, 14] }, { pieces: [0, 2, 6, 10] }];
        $('title-art').innerHTML = art.boardSvg({ players, guide: false }, { width: 208, horizontal: true });
        renderHelpPictures($('help'));
    }

    bind() {
        // 設定
        $('pieces').addEventListener('click', e => {
            const b = e.target.closest('button[data-pieces]');
            if (!b) return;
            this.settings.pieces = normalizePieces(b.dataset.pieces);
            saveSettings(this.settings);
            this.renderSettings();
        });
        $('level').addEventListener('click', e => {
            const b = e.target.closest('button[data-level]');
            if (!b) return;
            this.settings.level = b.dataset.level;
            saveSettings(this.settings);
            this.renderSettings();
        });
        guardStart($('start'), peekSavedGame, () => this.startNew());
        $('resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (!saved) {
                notifyBrokenSave();
                this.showTitle();
                return;
            }
            try {
                this.start(saved);
            } catch (error) {
                // 前の版で保存した、いまは再現できない記録：捨てて、タイトルに戻る
                console.error(error);
                clearSavedGame();
                this.showTitle();
            }
        });
        // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
        $('home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('online-button').addEventListener('click', () => this.online.open());
        $('hint').addEventListener('click', () => this.showHint());
        $('open-log').addEventListener('click', () => {
            this.renderLog();
            $('log-dialog').showModal();
        });
        // 遊び方
        const help = $('help');
        $('open-help-title').addEventListener('click', () => help.showModal());
        $('open-help-game').addEventListener('click', () => {
            this.controller?.pause?.(); // ローカル対戦だけ、読んでいる間 CPU を止める
            help.showModal();
        });
        help.addEventListener('close', () => this.controller?.resume?.());
        document.querySelectorAll('dialog').forEach(d => {
            d.querySelector('.close')?.addEventListener('click', () => d.close());
            // 外側を押したら閉じる（結果は閉じない）
            if (d.id !== 'result') d.addEventListener('click', e => { if (e.target === d) d.close(); });
        });
        // 結果
        $('look').addEventListener('click', () => $('result').close());
        $('again').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
            else this.playAgain();
        });
        $('result-home').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) this.online.leave();
            else this.showTitle();
        });
        // 盤：駒か行き先を押して動かす
        $('board').addEventListener('click', e => {
            const ghost = e.target.closest('.ghost');
            if (ghost) return this.sendMove(Number(ghost.dataset.piece));
            const pc = e.target.closest('.pc');
            if (pc) this.onPieceTap(Number(pc.dataset.seat), Number(pc.dataset.piece), Number(pc.dataset.pos));
        });
        $('dice').addEventListener('click', () => this.roll());
        $('actions').addEventListener('click', e => {
            const b = e.target.closest('button[data-act]');
            if (!b) return;
            if (b.dataset.act === 'roll') this.roll();
            else if (b.dataset.act === 'result') this.showResult();
        });
        // 長押しのメニューを出さない
        $('screen-game').addEventListener('click', (event) => {
            const delta = reviewStepOf(event);
            if (delta) this.stepReview(delta);
        });
        document.addEventListener('contextmenu', e => e.preventDefault());
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.review.reset();
        this.controller?.stop();
        this.controller = null;
        this.resultTimer?.();
        this.resultTimer = null;
        this.renderSettings();
        $('resume').hidden = !peekSavedGame();
        $('start').className = $('resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('online-button').hidden = !this.online.available;
        $('screen-game').hidden = true;
        $('screen-title').hidden = false;
    }

    renderSettings() {
        document.querySelectorAll('#pieces button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.pieces) === this.settings.pieces)));
        document.querySelectorAll('#level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
    }

    startNew() {
        saveStartSettings(START_KEY, this.settings);
        const { pieces, level } = this.settings;
        clearSavedGame();
        const players = [{ name: currentUser() || 'あなた' }, { name: 'CPU', isCPU: true }];
        this.start({ players, options: { pieces }, level });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.startNew();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY) };
        try {
            this.startNew();
        } finally {
            this.settings = chosen;
        }
    }

    start(setup) {
        const controller = new LocalGameController(setup, {
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message)
        });
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    onControllerUpdate() {
        const previous = this.view;
        this.render();
        this.playUpdateSound(previous);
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
        const view = controller.getView();
        this.view = null;
        this.review.reset();
        this.resultShown = view.over;
        this.lastSeq = view.eventSeq;
        this.hint = null;
        this.log = [];
        $('callout').classList.remove('show');
        $('screen-title').hidden = true;
        $('screen-game').hidden = false;
        $('board').setAttribute('viewBox', art.VIEW_BOX);
        $('board').innerHTML = '';
        this.render({ still: true });
    }

    // ---- 描画 ----

    // 自分が駒を選ぶ番か
    get myMove() {
        const v = this.view;
        return !!v && v.phase === 'move' && v.current === v.seat && v.moves.length > 0;
    }

    get myRoll() {
        const v = this.view;
        return !!v && v.phase === 'roll' && v.current === v.seat;
    }

    nameOf(seat) {
        return seat === this.view.seat ? (currentUser() || 'あなた') : this.view.players[seat].name;
    }

    render({ still = false } = {}) {
        const view = this.controller.getView();
        this.view = view;
        if (this.hint && this.hint.seq !== view.eventSeq) this.hint = null;
        $('hint').disabled = !(this.myRoll || this.myMove);
        $('hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        this.collectLog(view);
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = view.eventSeq;
        this.review.record(view);
        this.reviewing = this.review.status(view, !this.controller.isOnline);
        this.view = this.review.apply(view);   // 見返しの間は、過去の局面を描く
        this.renderTurn();
        this.renderPanels();
        this.renderBoard(!still && fresh.find(e => e.type === 'move'));
        this.renderBottom(!still && fresh.some(e => e.type === 'roll'));
        this.view = view;
        if (this.reviewing?.reviewing) $('turn-info').textContent = reviewLabel(this.reviewing);
        if (!still && fresh.length) {
            this.announce(fresh);
            if (fresh.some(e => e.type === 'move' || e.type === 'roll')) Motion.hold(fresh.some(e => e.type === 'move') ? 420 : 520);
        }
        if (view.over && !this.resultShown) {
            this.resultShown = true;
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, 1100);
        }
    }

    // delta 手進む（負なら戻る）。表示だけを変え、音や演出は出し直さない
    stepReview(delta) {
        const controller = this.controller;
        if (!controller || !this.view?.over) return;
        this.review.step(delta, controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null)));
        this.resultTimer?.();
        this.resultTimer = null;
        this.render({ still: true });
    }

    renderTurn() {
        const v = this.view;
        let text;
        if (v.over) text = v.winner === v.seat ? 'あなたの勝ち' : `${this.nameOf(v.winner)}の勝ち`;
        else if (this.myRoll) text = '賽を振ろう';
        else if (v.phase === 'move' && v.current === v.seat) text = `${v.roll}が出た`;
        else text = `${this.nameOf(v.current)}の番`;
        $('turn-info').textContent = text;
    }

    renderPanels() {
        const v = this.view;
        $('status').innerHTML = v.players.map((p, seat) => {
            const cls = ['panel', v.current === seat && !v.over ? 'active' : '', v.winner === seat ? 'won' : '', seat === v.seat ? 'me' : 'rival'].join(' ');
            const pips = p.pieces.map((_, i) => `<i class="${i < p.done ? 'on' : ''}"></i>`).join('');
            return `<div class="${cls}" data-seat="${seat}" title="${art.PIECE_NAMES[seat]}">
                <span class="who">${art.tokenSvg(seat, 20)}<span class="name">${escapeHtml(this.nameOf(seat))}</span></span>
                <span class="goal-pips" role="img" aria-label="上がり ${p.done}/${p.pieces.length}">${pips}</span>
            </div>`;
        }).join('');
    }

    // moved：今回動いた手（動きを付ける）
    renderBoard(moved = null) {
        const v = this.view;
        const viewer = v.seat ?? 0;
        const svg = $('board');
        svg.innerHTML = art.boardMarkup({ players: v.players, viewer, movable: v.moves, trail: lastMoveOf(v.events), recommended: this.hint?.piece ?? null });
        $('board-wrap').dataset.mode = this.myMove ? 'pick' : 'view';
        if (!moved || !Motion.enabled()) return;
        const side = art.sideOf(moved.seat, viewer);
        const [fx, fy] = art.cellOf(moved.from, side);
        const [tx, ty] = art.cellOf(moved.to, side);
        const inner = svg.querySelector(`.pc[data-seat="${moved.seat}"][data-pos="${moved.to}"] .pc-in`);
        inner?.animate([{ transform: `translate(${fx - tx}px, ${fy - ty}px)` }, { transform: 'translate(0, 0)' }], { duration: Motion.ms(380), easing: 'cubic-bezier(.4,.1,.3,1)' });
    }

    renderBottom(rolled) {
        const v = this.view;
        const dice = $('dice');
        dice.innerHTML = art.diceSvg(v.dice, 68, rolled ? 'rolling' : '') + (v.dice ? `<b class="roll-number">${v.roll}</b>` : '');
        dice.disabled = !this.myRoll;
        const actions = $('actions');
        if (this.myRoll) {
            const hinted = this.hint?.roll;
            actions.innerHTML = `<button class="btn primary big${hinted ? ' recommended' : ''}" data-act="roll">賽を振る</button>
                <span class="aim">白い角が上の数だけ進みます</span>`;
        } else if (v.over) {
            const nav = (delta) => (this.reviewing ? reviewButtonHtml(delta, this.reviewing) : '');
            actions.innerHTML = `<div class="rv-actions">${nav(-1)}<button class="btn secondary big" data-act="result">結果</button>${nav(1)}</div>`;
        } else if (v.phase === 'move' && v.current === v.seat) {
            actions.innerHTML = `<span class="aim"><b>${v.roll}</b> が出た。光る駒か、行き先の丸を押そう</span>`;
        } else {
            actions.innerHTML = `<span class="aim">${escapeHtml(this.nameOf(v.current))}が${v.phase === 'roll' ? '振っています…' : '駒を選んでいます…'}</span>`;
        }
    }

    // 取る・花・上がり・進めないことを、盤の上に大きく出す
    announce(events) {
        const v = this.view;
        let text = null;
        let kind = 'info';
        const move = events.findLast(e => e.type === 'move');
        const stuck = events.findLast(e => e.type === 'stuck');
        if (stuck) {
            const who = stuck.seat === v.seat ? '' : `${this.nameOf(stuck.seat)}：`;
            text = stuck.roll === 0 ? `${who}0 の目\n番が移ります` : `${who}${stuck.roll}が出たが\n動かせる駒がない`;
            // 読み終わるまで、次の CPU の手を待たせる
            Motion.read(CALLOUT_MS);
        } else if (move && move.captured !== null) {
            const mine = move.seat === v.seat;
            const lost = move.seat !== v.seat && v.seat !== null;
            text = mine ? '取った！' : lost ? '取られた…' : `${this.nameOf(move.seat)}が取った`;
            kind = mine ? 'good' : lost ? 'bad' : 'info';
        } else if (move && move.to === DONE) {
            text = move.seat === v.seat ? 'あがり！' : `${this.nameOf(move.seat)}があがり`;
            kind = move.seat === v.seat ? 'good' : 'info';
        } else if (move && isRosette(move.to)) {
            text = move.seat === v.seat ? '花！もう一度' : `${this.nameOf(move.seat)}：花でもう一度`;
            kind = move.seat === v.seat ? 'good' : 'info';
        }
        if (!text) return;
        const callout = $('callout');
        callout.textContent = text;
        callout.className = `callout ${kind}`;
        void callout.offsetWidth; // 動きを最初からやり直す
        callout.classList.add('show');
        clearTimeout(this.calloutTimer);
        this.calloutTimer = setTimeout(() => callout.classList.remove('show'), CALLOUT_MS);
    }

    // 1回の更新に1つの音。駒の動き（取る・上がり）を優先し、なければ賽、自分の番のチャイム
    playUpdateSound(previous) {
        const v = this.view;
        if (!previous) return;
        if (v.over) {
            if (!previous.over) {
                music.play(v.winner === v.seat ? 'win' : 'lose');
                this.recordLocalResult(v);
            }
            return;
        }
        const fresh = v.events.filter(e => e.seq > previous.eventSeq);
        const move = fresh.filter(e => e.type === 'move').at(-1);
        if (move) {
            const mine = move.seat === v.seat;
            if (move.captured !== null) music.play(mine ? 'capture' : v.seat !== null ? 'pay' : 'notify');
            else if (move.to === DONE) music.play(mine ? 'gain' : 'notify');
            else music.play(mine ? 'place' : 'notify');
            return;
        }
        if (fresh.some(e => e.type === 'roll')) {
            music.play('dice');
            return;
        }
        const wasMine = previous.current === previous.seat;
        if (v.current === v.seat && !wasMine) music.play('turn');
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。1台で人が交代する対戦（人が2人以上）は送らない
    recordLocalResult(v) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.seed}`, outcome: outcomeFromWinners([v.winner], v.seat, v.players.length) });
    }

    // ---- 操作 ----

    roll() {
        if (!this.myRoll) return;
        this.hint = null;
        this.controller.send({ type: 'roll' });
    }

    onPieceTap(seat, piece, pos) {
        const v = this.view;
        if (!v || seat !== v.seat) return;
        if (!this.myMove) {
            this.toast(v.current === v.seat ? '先に賽を振ります' : 'あなたの番ではありません');
            return;
        }
        if (!v.moves.some(m => m.piece === piece)) {
            music.play('error');
            const state = { pieces: v.players.map(p => p.pieces) };
            this.toast(blockedReason(state, seat, pos, v.roll) ?? 'その駒は動かせません');
            return;
        }
        this.sendMove(piece);
    }

    sendMove(piece) {
        if (!this.myMove) return;
        this.hint = null;
        this.controller.send({ type: 'move', piece });
    }

    // ---- ヒント・履歴 ----

    // おすすめを示す（その手番の間だけ）：振る番ならボタン、駒を選ぶ番なら駒
    showHint() {
        if (!(this.myRoll || this.myMove)) return;
        const command = this.controller.suggest();
        if (!command) return;
        this.hint = { seq: this.view.eventSeq, roll: command.type === 'roll', piece: command.type === 'move' ? command.piece : null };
        music.play('select');
        this.renderBoard();
        this.renderBottom(false);
        if (command.type === 'roll') this.toast('賽を振りましょう');
    }

    // ビューの出来事から、履歴の行を足していく（同じ出来事は1度だけ）
    collectLog(view) {
        const last = this.log.at(-1)?.seq ?? 0;
        for (const e of view.events) {
            if (e.seq <= last) continue;
            const text = eventText(e, seat => this.nameOf(seat));
            if (text) this.log.push({ seq: e.seq, text });
        }
    }

    renderLog() {
        $('log').innerHTML = this.log.length
            ? this.log.map(l => `<li>${escapeHtml(l.text)}</li>`).reverse().join('')
            : '<li class="empty">まだ何も起きていません</li>';
    }

    // ---- 結果・知らせ ----

    showResult() {
        const v = this.view;
        if (!v?.over || $('screen-game').hidden) return;
        const won = v.winner === v.seat;
        $('result-title').textContent = won ? 'あなたの勝ち' : `${this.nameOf(v.winner)}の勝ち`;
        const total = v.players[0].pieces.length;
        $('result-detail').textContent = won
            ? `${total}つの駒を、すべて上げました`
            : `${this.nameOf(v.winner)}が、${total}つの駒をすべて上げました${v.seat === null ? '' : `（あなたは${v.players[v.seat].done}つ）`}`;
        $('result').showModal();
    }

    toast(message) {
        const t = $('toast');
        t.textContent = message;
        // 盤とおすすめの印を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('board').getBoundingClientRect();
        t.style.top = board.height ? `${Math.max(8, board.top - t.offsetHeight - 8)}px` : '';
        t.style.bottom = board.height ? 'auto' : '';
        t.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
    }
}
