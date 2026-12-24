/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 選ぶ手がないので、操作は「めくる」だけ。「進め方」が自動なら、動き終わってから決まった間をおいて、自分から出す
 * ビューの seq（出来事の通し番号）が進んだら、画面は新しい出来事（出した札・場を取る・脱落）を見つけて動かす
 *   出した札：その席の山から場へ飛ばして、裏から表へ返す
 *   場を取る：取る直前の場を見せて少し待ち、場の札を取った人の山へ飛ばす
 * ローカル対戦では、相手の番も画面が進める（自動なら間をおいて、手動ならボタンを押すたびに）
 * オンライン対戦では、自分の番のときだけめくる（相手と CPU の番は、サーバーから届く）
 */

import { MIN_PLAYERS, MAX_PLAYERS, MAX_PLAYS, isFace } from './game.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml } from './art.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';

const GAME = 'beggar-my-neighbour';
const SETTINGS_KEY = 'beggar-my-neighbour.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2'];
// 進め方：手動か、自動（動き終わってから次をめくるまでの間）。動きを減らす設定でも、間は変えない（速すぎて追えなくなるため）
const PACES = { tap: '手動', slow: 'ゆっくり', normal: 'ふつう', fast: 'はやい' };
// gap：次をめくるまでの間、fly・flip：札を飛ばす・返す動きの長さ、hold：場を取る前に、場を見せておく間、sweep：場を取った人へ飛ばす動きの長さ（ms）
const TIMING = {
    tap: { gap: 0, fly: 240, flip: 280, hold: 800, sweep: 320 },
    slow: { gap: 800, fly: 340, flip: 400, hold: 1100, sweep: 420 },
    normal: { gap: 320, fly: 240, flip: 280, hold: 750, sweep: 320 },
    fast: { gap: 40, fly: 150, flip: 170, hold: 420, sweep: 220 }
};
const NO_MOTION_HOLD_MS = 300;  // 動きを減らす設定のとき、場を取る前に見せておく間
const RESULT_DELAY_MS = 1200;   // 最後の札を出してから、結果を出すまでの間
const SHOWN_COUNTS = [2, 3];    // タイトルで選べる人数

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const normalizePace = (id) => (Object.hasOwn(PACES, id) ? id : 'normal');
const normalizeCount = (n) => (SHOWN_COUNTS.includes(Number(n)) ? Number(n) : 2);

// 場の札を、左から右へ少しずつずらし、向きを少しずつ変えて重ねる（番号から決めるので、描き直しても同じ見た目）
const PILE_STEP_PX = 11;
const jitter = (n, k) => {
    const r = (((n * 53) % 21) - 10) * 0.5;
    const y = (((n * 29) % 13) - 6) * 0.5;
    return `left: ${k * PILE_STEP_PX}px; transform: translateY(${y.toFixed(1)}px) rotate(${r.toFixed(1)}deg)`;
};

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { count: normalizeCount(saved.count), pace: normalizePace(saved.pace) };
    } catch {
        return { count: 2, pace: 'normal' };
    }
}

function saveSettings(settings) {
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch { /* 保存できない環境でも遊べるようにする */ }
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.shownSeq = 0;      // 画面に見せた、出来事の通し番号
        this.pendingTake = null; // 場を取る前に、場を見せているあいだの、取る出来事
        this.takeTimer = null;
        this.timer = null;      // 結果を出すまでの待ち
        this.autoCancel = null; // 自動でめくる予約の取り消し
        this.autoKey = null;
        this.couldAct = false;
        this.logLines = [];
        this.logSeen = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ブタ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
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
        $('#title-art').innerHTML = ['JC', 'QH', 'KS', 'AD', '7S'].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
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
        this.clearTimers();
        this.couldAct = false;
        this.logLines = [];
        this.logSeen = 0;
        this.view = this.controller.getView();
        // 始めた時点までの出来事は、動かさずに見せる
        this.shownSeq = this.view.seq;
        this.collectLogs();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.afterRender();
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は自動でめくる席になる）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const players = [{ name: currentUser() || 'あなた', isCPU: false }];
        for (let i = 1; i < this.settings.count; i++) players.push({ name: CPU_NAMES[i - 1], isCPU: true });
        this.startGame({ players, options: {} });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY), pace: chosen.pace };
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        this.clearTimers();
        ['#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    clearTimers() {
        clearTimeout(this.timer);
        clearTimeout(this.takeTimer);
        this.autoCancel?.();
        this.timer = null;
        this.takeTimer = null;
        this.autoCancel = null;
        this.pendingTake = null;
        this.autoKey = null;
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (id, key, parse) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        choose('#count', 'count', normalizeCount);
        choose('#pace', 'pace', normalizePace);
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
        $('#actions').addEventListener('click', (event) => {
            const act = event.target.closest('[data-end]')?.dataset.end;
            if (act === 'result') $('#result').showModal();
            if (act === 'again') $('#again').click();
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => {
            $('#log').innerHTML = this.logLines.map(line => `<li>${escapeHtml(line)}</li>`).join('');
            $('#log-dialog').showModal();
            $('#log').scrollTop = $('#log').scrollHeight;
        });

        // 窓を閉じたら、止めていた自動を続ける（close は伝わらないので、途中で捕まえる）
        document.addEventListener('close', () => this.scheduleAuto(), true);

        // ダイアログは外側のタップと「閉じる」で閉じる（結果は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#hand').addEventListener('click', (event) => {
            if (event.target.closest('.deck')) this.act();
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'play') this.act();
            if (button.dataset.act === 'pace') this.cyclePace();
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const segment = (id, options, current) => {
            $(id).innerHTML = options.map(([value, label]) =>
                `<button data-value="${value}" role="radio" aria-checked="${String(value) === String(current)}" class="${String(value) === String(current) ? 'on' : ''}">${label}</button>`).join('');
        };
        segment('#count', SHOWN_COUNTS.map(n => [n, `${n}人`]), this.settings.count);
        segment('#pace', Object.entries(PACES), this.settings.pace);
    }

    // ---- 操作 ----

    // めくれるか。ローカルは、終わるまで、いつでも（相手の番も進める）。オンラインは、自分の番だけ
    canAct() {
        const view = this.view;
        if (!view || view.phase !== 'play' || this.pendingTake) return false;
        if (this.controller?.isOnline) return view.you !== null && view.turn === view.you;
        return true;
    }

    // 手で押したとき：札が動いている間は進めない
    act() {
        if (!this.canAct() || !Motion.isIdle()) return;
        this.play();
    }

    play() {
        this.autoCancel?.();
        this.autoCancel = null;
        this.controller?.send({ type: 'play' });
    }

    // 進め方を、手動→ゆっくり→ふつう→はやい の順に替える
    cyclePace() {
        const ids = Object.keys(PACES);
        this.settings.pace = ids[(ids.indexOf(this.settings.pace) + 1) % ids.length];
        saveSettings(this.settings);
        music.play('select');
        this.autoCancel?.();
        this.autoCancel = null;
        this.autoKey = null;
        this.renderActions();
        this.scheduleAuto();
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        // 場を見せている途中で次が届いたら、その動きは省く
        clearTimeout(this.takeTimer);
        this.takeTimer = null;
        this.pendingTake = null;
        const view = this.controller.getView();
        this.view = view;
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        this.collectLogs();
        const play = view.lastPlay && view.lastPlay.seq > this.shownSeq ? view.lastPlay : null;
        const take = view.lastTake && view.lastTake.seq > this.shownSeq ? view.lastTake : null;
        const out = view.lastOut && view.lastOut.seq > this.shownSeq ? view.lastOut : null;
        this.shownSeq = view.seq;
        const from = play ? this.deckRect(play.seat) : null; // 描き直す前に測る
        if (play) this.playSound(play);
        if (out) this.toast(`${out.seat === view.you ? 'あなた' : view.players[out.seat].name}は、札がなくなりました`);
        this.pendingTake = take;
        this.render();
        if (play) this.animatePlay(play, from);
        if (take) this.startTakePause(take);
        this.afterRender();
    }

    // ログは、届いた分を足していく（オンラインでは、前に届いた分は送られてこない）
    collectLogs() {
        const view = this.view;
        const added = Math.min(view.logCount - this.logSeen, view.logs.length);
        if (added > 0) this.logLines.push(...view.logs.slice(-added));
        this.logSeen = view.logCount;
    }

    // 出したときの音：札を返す音のあとに、絵札なら知らせの音
    playSound(play) {
        const t = TIMING[this.settings.pace];
        music.play('draw', { delay: Motion.enabled() ? t.fly / 1000 : 0 });
        if (isFace(play.card)) music.play('notify', { delay: Motion.enabled() ? (t.fly + t.flip / 2) / 1000 : 0.1 });
    }

    // 描いたあと：自分が出す番になったら知らせ、自動ならめくる予約をし、終わっていれば結果を出す
    afterRender() {
        const view = this.view;
        const can = this.canAct();
        if (can && !this.couldAct && this.controller?.isOnline && view.plays > 0) music.play('turn', { delay: 0.2 });
        this.couldAct = can;
        if (this.pendingTake) return;   // 場を取る動きが終わってから、続ける
        if (view.phase === 'end') {
            this.autoCancel?.();
            if (!this.timer && !$('#result').open) {
                this.timer = setTimeout(() => {
                    this.timer = null;
                    if (this.view?.phase === 'end') this.showResult();
                }, RESULT_DELAY_MS);
            }
            return;
        }
        this.scheduleAuto();
    }

    // 自動でめくる：同じ局面では1回だけ予約する。札の動きが終わってから、間をおいてめくる
    scheduleAuto() {
        const view = this.view;
        if (!view || !this.controller || this.settings.pace === 'tap' || !this.canAct() || this.paused()) return;
        const key = `${view.seq}:${view.plays}`;
        if (this.autoKey === key && this.autoCancel) return;
        this.autoCancel?.();
        this.autoKey = key;
        this.autoCancel = Motion.afterIdle(() => {
            this.autoCancel = null;
            if (!this.paused() && this.canAct()) this.play();
        }, TIMING[this.settings.pace].gap);
    }

    // 自分の端末で進めるときは、窓（遊び方・履歴など）を開いている間、自動で進めない（オンラインは止めない）
    paused() {
        return !this.controller?.isOnline && Boolean(document.querySelector('dialog[open]'));
    }

    // ---- 動き ----

    // 席の山の場所（札を飛ばす元と先）
    deckEl(seat) {
        if (seat === this.view?.you) return $('#hand .deck') ?? $('#me');
        return document.querySelector(`.seat[data-seat="${seat}"] .mini-back`) ?? document.querySelector(`.seat[data-seat="${seat}"]`);
    }

    deckRect(seat) {
        return Motion.rectOf(this.deckEl(seat));
    }

    // 出した札を、席の山から場へ飛ばし、裏から表へ返して見せる
    animatePlay(play, from) {
        const t = TIMING[this.settings.pace];
        const face = document.querySelector('#pile .pile .card:last-child');
        if (!face || !from) return;
        const back = document.createElement('div');
        back.className = 'card back';
        back.style.cssText = face.style.cssText;
        face.replaceWith(back);
        back.style.visibility = 'hidden';
        const size = Motion.rectOf(back);
        if (!size) {
            back.replaceWith(face);
            return;
        }
        Motion.fly(from, back, { content: backHtml(), size: { width: size.width, height: size.height }, duration: t.fly })
            .then(() => {
                back.style.visibility = '';
                Motion.flipCard(back, { duration: t.flip, onHalf: () => back.replaceWith(face) });
            });
    }

    // 場を取る：取る直前の場を見せたまま少し待ち、そのあと取った人の山へ飛ばす
    startTakePause(take) {
        const t = TIMING[this.settings.pace];
        const wait = Motion.enabled() ? t.fly + t.flip + t.hold : NO_MOTION_HOLD_MS;
        this.takeTimer = setTimeout(() => {
            this.takeTimer = null;
            if (this.pendingTake !== take) return;
            this.runTake(take);
        }, wait);
    }

    runTake(take) {
        const t = TIMING[this.settings.pace];
        const you = this.view.you;
        music.play(take.seat === you ? 'capture' : 'pay');
        const target = this.deckEl(take.seat);
        document.querySelectorAll('#pile .pile .card').forEach((el, i) => {
            Motion.fly(el, target, { delay: i * 40, duration: t.sweep, hide: el });
        });
        this.pendingTake = null;
        this.render();
        this.afterRender();
    }

    // ---- 描く ----

    // 場を取る直前（pendingTake があるあいだ）は、場に札を残し、取る人の山を、取る前の枚数で見せる
    render() {
        if (!this.view) return;
        const view = this.view;
        $('#mode-info').textContent = `${view.plays}枚目`;
        this.renderSeats();
        this.renderPile();
        $('#verdict').innerHTML = this.verdictHtml();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    // 画面に見せる枚数（場を取る前は、取る人の枚数から、場の分を引く）
    shownCount(player) {
        const pre = this.pendingTake;
        return pre && player.id === pre.seat ? Math.max(0, player.count - pre.count) : player.count;
    }

    isTurn(seat) {
        const view = this.view;
        return view.phase === 'play' && !this.pendingTake && view.turn === seat;
    }

    // 相手の席：名前・残りの札・番
    renderSeats() {
        const view = this.view;
        const you = view.you;
        const n = view.players.length;
        const order = you === null ? view.players : view.players.filter(p => p.id !== you).sort((a, b) => ((a.id - you + n) % n) - ((b.id - you + n) % n));
        $('#seats').innerHTML = order.map(p => {
            const turn = this.isTurn(p.id);
            const owe = turn && view.challenge ? `<span class="owe-tag">あと${view.challenge.owes}枚</span>` : '';
            const role = p.out ? '脱落' : turn ? '番' : '';
            return `<div class="seat ${turn ? 'turn' : ''} ${p.out ? 'out' : ''}" data-seat="${p.id}">
                <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${owe}</div>
                <div class="s-info"><span class="mini-back" aria-hidden="true"></span><span class="count"><b>${this.shownCount(p)}</b>枚</span>${role ? `<span class="role">${role}</span>` : ''}</div>
            </div>`;
        }).join('');
    }

    // 場：出た札を重ねて見せる（上の数枚だけ）。取る直前は、取る前の場
    renderPile() {
        const view = this.view;
        const pre = this.pendingTake;
        const cards = pre ? pre.cards : view.pile;
        const total = pre ? pre.count : view.pileCount;
        const start = total - cards.length;
        const hit = view.challenge && !pre;
        $('#pile').innerHTML = `<div class="pile ${cards.length ? '' : 'empty'}" style="width: calc(var(--pcw) + ${Math.max(0, cards.length - 1) * PILE_STEP_PX}px)">${cards.map((card, i) => cardHtml(card, {
            cls: hit && i === cards.length - 1 && isFace(card) ? 'hit' : '',
            attrs: `style="${jitter(start + i, i)}"`
        })).join('')}</div>
            <span class="pile-label">${total > 0 ? `場の札 <b>${total}</b>枚` : '場の札はありません'}</span>`;
    }

    verdictHtml() {
        const view = this.view;
        const you = view.you;
        const name = (seat) => (seat === you ? '<b class="you">あなた</b>' : `<b>${escapeHtml(view.players[seat].name)}</b>`);
        if (view.phase === 'end' && !this.pendingTake) {
            const text = { out: '札を持つ人が1人になりました', loop: '同じ並びが続いて、決着がつきません', limit: `${MAX_PLAYS}枚に達しました` }[view.reason] ?? '';
            return `<span>${text}</span>`;
        }
        const pre = this.pendingTake;
        if (pre) return `<span class="take">${name(pre.seat)}が<b>${pre.count}枚</b>を取る！</span>`;
        if (view.challenge) {
            const c = view.challenge;
            return `<span class="owe-line">${name(view.turn)}は<b>あと${c.owes}枚</b>返す</span>`;
        }
        if (view.plays === 0) return '<span class="muted">山の一番上を、順番に出していきます</span>';
        return `<span>${name(view.turn)}の番</span>`;
    }

    renderMe() {
        const view = this.view;
        const you = view.you;
        if (you === null) {
            $('#me').className = 'me';
            $('#me').innerHTML = '<span class="me-name">観戦しています</span>';
            return;
        }
        const me = view.players[you];
        const turn = this.isTurn(you);
        const owe = turn && view.challenge ? `<span class="owe-tag">あと${view.challenge.owes}枚</span>` : '';
        const role = me.out ? '脱落' : turn ? '番' : '';
        $('#me').className = `me ${turn ? 'turn' : ''} ${me.out ? 'out' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${owe}<span class="s-info"><span class="mini-back" aria-hidden="true"></span><span class="count"><b>${this.shownCount(me)}</b>枚</span>${role ? `<span class="role">${role}</span>` : ''}</span>`;
    }

    // 手札：山
    renderHand() {
        const view = this.view;
        const hand = $('#hand');
        if (view.you === null || view.phase === 'end') {
            hand.className = 'hand';
            hand.innerHTML = '';
            return;
        }
        const me = view.players[view.you];
        const count = this.shownCount(me);
        hand.className = `hand ${this.canAct() ? '' : 'locked'}`;
        hand.innerHTML = `<div class="deck ${count === 0 ? 'empty' : ''}" ${this.canAct() ? 'role="button" aria-label="めくる"' : ''}>${backHtml()}${backHtml()}${backHtml()}</div>
            <span class="deck-label">山 <b>${count}</b>枚</span>`;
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
        $('#actions').innerHTML = `<span class="end-actions"><button type="button" class="btn secondary small" data-end="result">結果</button>${again}</span>`;
        return true;
    }

    renderActions() {
        if (this.renderEndActions()) return;
        const view = this.view;
        if (!view) return;
        let html = '';
        if (view.you !== null && view.phase === 'play') {
            const can = this.canAct();
            const online = this.controller?.isOnline;
            const waiting = online && view.turn !== view.you;
            html = `<button class="btn secondary small" data-act="pace">進め方 ${PACES[this.settings.pace]}</button>
                <button class="btn primary" data-act="play" ${can ? '' : 'disabled'}>${waiting ? `${escapeHtml(view.players[view.turn].name)}の番` : 'めくる'}</button>`;
        }
        $('#actions').innerHTML = html;
    }

    // ---- ダイアログ ----

    // ローカル対戦（人1人と自動の相手）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        const outcome = view.draw ? 'draw' : outcomeFromWinners(view.winners, view.you, view.players.length);
        recordResult({ game: GAME, id, outcome });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        const view = this.view;
        this.recordLocalResult(view);
        if ($('#result').open) return;
        const you = view.you;
        const draw = view.draw;
        const won = !draw && view.winners.includes(you);
        const sound = you === null || draw ? 'notify' : won ? 'win' : 'lose';
        music.play(sound);
        $('#result-title').textContent = you === null ? '結果' : draw ? '引き分け' : won ? '勝ちました！' : '負けました';
        $('#result-note').textContent = {
            out: '札を持つ人が1人になりました',
            loop: '同じ並びが続いて、決着がつきませんでした',
            limit: `${MAX_PLAYS}枚出して、札の多い人の勝ちです`
        }[view.reason] ?? '';
        const order = [...view.players].sort((a, b) => b.count - a.count);
        $('#result-list').innerHTML = order.map(p => {
            const wins = view.winners.includes(p.id);
            const label = draw && wins ? '引き分け' : wins ? '勝ち' : '負け';
            return `<li class="${wins && !draw ? 'winner' : ''} ${p.id === you ? 'mine' : ''}">
                <span class="r-place">${label}</span><span class="r-name">${escapeHtml(p.name)}</span><span class="r-count"><b>${p.count}</b>枚</span></li>`;
        }).join('');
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
