/**
 * 画面（タイトル・ゲーム・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 届いたイベントのうち新しいもの（いらない・取る・めくる）を、描いたあとに動きで見せる
 */

import { MIN_PLAYERS, MAX_PLAYERS, addedPoints } from './game.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { symbolsSvg, chipIcon, cardHtml, cardBackHtml, runsHtml, potHtml } from './art.js';
import { renderHelpPictures as renderHelpScenes } from './help-pictures.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { RoundRecap } from './round-recap.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'no-thanks.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4', 'CPU5', 'CPU6'];
const AUTO_TAKE_MS = 1200;      // チップがないときに、自動で取るまでの間
const RESULT_DELAY_MS = 900;    // 最後のカードが取られてから、結果を出すまでの間
const TAKE_GUARD_MS = 450;      // 「取る」の二度押しで、次の札まで取らないように待つ
const MAX_ANIMATED_EVENTS = 4;  // 1回の更新で、動きを見せる出来事の数の上限（取る＋めくるで2つ）

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');

function loadSettings(key = SETTINGS_KEY) {
    const fallback = { count: 4, level: 'normal' };
    try {
        const saved = loadJson(key, {});
        return {
            count: Number.isInteger(saved.count) && saved.count >= MIN_PLAYERS && saved.count <= MAX_PLAYERS ? saved.count : fallback.count,
            level: saved.level === undefined ? fallback.level : normalizeLevel(saved.level)
        };
    } catch {
        return fallback;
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
        this.lastSeq = 0;
        this.autoTimer = null;
        this.resultTimer = null;
        this.takeGuardUntil = 0;     // これより前の指・マウスの操作は受け付けない（performance.now の時刻）
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。足りない席は CPU
        this.online = new NetplayLobby({
            title: 'ノーサンキュー',
            game: 'no-thanks',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 850,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [cpuLevelSetting()],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => {
                this.stopGame();
                this.showTitle();
            }
        });
        this.bindStatic();
        this.recap = new RoundRecap({ key: 'no-thanks.recap', anchor: () => $('#players'), dialog: $('#log'), open: () => $('#open-log').click() });
        // 動きの速さ：CSS の動きの長さに倍率を掛け、「なし」なら動かさない
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
        this.renderTitleArt();
        this.renderHelpPictures();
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
                onError: (message) => this.onControllerError(message)
            });
        } catch (error) {
            // 保存が壊れていたら消して、タイトルに戻る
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
        clearTimeout(this.autoTimer);
        this.resultTimer?.();
        this.resultTimer = null;
        if ($('#result').open) $('#result').close();
        this.controller = controller;
        this.recap.reset();
        this.hint = null; // 前の対局のヒントの印を残さない
        this.takeGuardUntil = 0;
        if ($('#log').open) $('#log').close();
        this.view = this.controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は動かさない
        this.endSounded = this.view.phase === 'end';
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.flipCard();
        this.afterRender();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: {}, level });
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
        this.recap?.reset();
        this.resultClosed = false;
        this.controller?.stop();
        this.controller = null;
        clearTimeout(this.autoTimer);
        this.resultTimer?.();
        this.resultTimer = null;
        if ($('#result').open) $('#result').close();
        if ($('#log').open) $('#log').close();
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('#count-down').addEventListener('click', () => this.changeSetting({ count: this.settings.count - 1 }));
        $('#count-up').addEventListener('click', () => this.changeSetting({ count: this.settings.count + 1 }));
        $('#level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-level]');
            if (button) this.changeSetting({ level: button.dataset.level });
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
        // 結果の窓を閉じたら（盤を見る・戻る操作）、操作の欄に「結果」と「もう一度」を出す
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result').addEventListener('close', () => {
            if (!this.controller || $('#result').open || !(this.view?.phase === 'end')) return;
            this.resultClosed = true;
            this.renderActions(this.view);
        });
        $('#actions').addEventListener('click', (event) => {
            const act = event.target.closest('[data-end]')?.dataset.end;
            if (act === 'result') $('#result').showModal();
            else if (act === 'again') $('#again').click();
        });
        $('#again').addEventListener('click', () => {
            if (this.controller?.isOnline) {
                $('#result').close();
                this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
                return;
            }
            this.playAgain();
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#open-log').addEventListener('click', () => this.showLog());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());

        // ダイアログは外側のタップと「閉じる」で閉じる（結果は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled || !this.myTurn()) return;
            // キーボードからの操作（detail が 0）は、二度押しにならないので待たせない
            if (event.detail > 0 && performance.now() < this.takeGuardUntil) return;
            this.hint = null;
            this.controller?.send({ type: button.dataset.act });
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    changeSetting(change) {
        const next = { ...this.settings, ...change };
        next.count = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, next.count));
        this.settings = next;
        saveSettings(next);
        this.renderSetup();
    }

    renderSetup() {
        $('#count-value').textContent = `${this.settings.count}人`;
        $('#count-down').disabled = this.settings.count <= MIN_PLAYERS;
        $('#count-up').disabled = this.settings.count >= MAX_PLAYERS;
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) =>
            `<button data-level="${key}" role="radio" aria-checked="${key === this.settings.level}" class="${key === this.settings.level ? 'on' : ''}">${label}</button>`).join('');
    }

    renderTitleArt() {
        // チップが積もった 26 を囲んで、ほかのカードが扇に並ぶ
        $('#title-art').innerHTML = `
            ${[8, 17, 31].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('')}
            ${cardHtml(26, { cls: 'hero' })}
            <div class="title-pot">${potHtml(7)}</div>`;
    }

    renderHelpPictures() {
        renderHelpScenes($('#help'));
    }

    // ---- 操作 ----

    myTurn() {
        const view = this.view;
        return !!view && view.phase === 'play' && view.turn === view.you;
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        // 動かす前の位置を測ってから描き直す
        const before = { card: rectOf($('#stage-card .card')), pot: rectOf($('#pot .pot-pile')) ?? rectOf($('#pot')) };
        this.view = this.controller.getView();
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        if (fresh.some(e => e.type === 'take' && e.seat === this.view.you)) this.takeGuardUntil = performance.now() + TAKE_GUARD_MS;
        this.render();
        if ($('#log').open) this.renderLog();
        this.animate(fresh, before);
        this.playSound(fresh);
        this.afterRender();
    }

    // 1回の更新に1つの音。自分の手は払う・得る、相手の手は知らせ、自分の番になったらチャイム
    playSound(events) {
        const view = this.view;
        if (view.phase === 'end') {
            if (!this.endSounded) music.play(view.winners.includes(view.you) ? 'win' : 'lose');
            this.endSounded = true;
            return;
        }
        const own = events.find(e => (e.type === 'pass' || e.type === 'take') && e.seat === view.you);
        if (own) music.play(own.type === 'pass' ? 'pay' : 'gain');
        else if (this.myTurn()) music.play('turn');
        else if (events.length) music.play('notify');
    }

    animate(events, before) {
        // 一度にたくさん届いたとき（裏のタブから戻ったときなど）は、動かさずに今の状態だけを見せる
        if (events.length > MAX_ANIMATED_EVENTS) return;
        const tookNow = events.some(e => e.type === 'take');
        let holdMs = 0;
        events.forEach(event => {
            if (event.type === 'pass') {
                fly(chipIcon(), rectOf(this.seatEl(event.seat)), rectOf($('#pot')), { size: { width: 22, height: 22 } });
                this.bump($('#pot'));
                holdMs = Math.max(holdMs, 480);
            } else if (event.type === 'take') {
                const to = rectOf(this.runTarget(event.seat, event.card)) ?? rectOf(this.seatEl(event.seat));
                fly(cardHtml(event.card), before.card, to);
                const chipCount = Math.min(event.chips, 6);
                Array.from({ length: chipCount }, (_, i) =>
                    fly(chipIcon(), before.pot, to, { delay: 60 + i * 45, size: { width: 22, height: 22 } }));
                this.bump(this.seatEl(event.seat), 420);
                holdMs = Math.max(holdMs, 480 + 60 + Math.max(0, chipCount - 1) * 45);
            } else if (event.type === 'reveal') {
                this.flipCard(tookNow ? 260 : 0);
                holdMs = Math.max(holdMs, 360 + (tookNow ? 260 : 0));
            }
        });
        // カードやチップの飛ぶ動き・めくる動きが終わるまで、CPU の手を待たせる
        if (holdMs > 0) Motion.hold(holdMs);
    }

    // 取ったカードが入った札（連続ならまとめた札）
    runTarget(seat, card) {
        const runs = [...(this.seatEl(seat)?.querySelectorAll('.run[data-run]') ?? [])];
        return runs.filter(el => Number(el.dataset.run) <= card).at(-1) ?? null;
    }

    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`[data-player="${seat}"]`);
    }

    flipCard(delay = 0) {
        const el = $('#stage-card .card');
        if (!el || reducedMotion()) return;
        el.animate([
            { transform: 'translateX(-40%) rotateY(90deg) scale(.85)', opacity: 0 },
            { transform: 'translateX(0) rotateY(0) scale(1)', opacity: 1 }
        ], { duration: Motion.ms(360), delay: Motion.ms(delay), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
    }

    bump(el, delay = 0) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320), delay: Motion.ms(delay + 300) });
    }

    // 描いたあと：チップがないなら自動で取る。終わったら結果を出す
    afterRender() {
        clearTimeout(this.autoTimer);
        const view = this.view;
        if (this.myTurn() && view.players[view.you].chips === 0) {
            this.autoTimer = setTimeout(() => {
                if (this.myTurn() && this.view.players[this.view.you].chips === 0) this.controller?.send({ type: 'take' });
            }, AUTO_TAKE_MS);
        }
        if (view.phase === 'end') this.recordLocalResult(view.winners);
        if (view.phase === 'end' && !$('#result').open) {
            this.resultTimer?.();
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // ---- 記録 ----

    showLog() {
        if (!this.view) return;
        this.renderLog();
        $('#log').showModal();
        const list = $('#log-list');
        list.scrollTop = list.scrollHeight;
    }

    renderLog() {
        $('#log-list').innerHTML = (this.view.logs ?? []).slice(-150).map(text => `<li>${escapeHtml(text)}</li>`).join('');
    }

    // ---- 描く ----

    // おすすめの手（ノーサンキューか取るか）のボタンを光らせる
    showHint() {
        if (!this.myTurn()) return;
        this.hint = this.controller?.suggest()?.type ?? null;
        music.play('select');
        this.renderActions();
    }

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
        if (!this.view) return;
        if (!this.myTurn()) this.hint = null;
        $('#hint').disabled = !this.myTurn();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        this.renderTop();
        this.renderPlayers();
        this.renderStage();
        this.renderMe();
        this.renderActions();
        this.recap.update({ lines: this.view.logs, total: this.view.logCount, names: this.view.players.map(p => p.name), you: this.view.you, myTurn: this.myTurn() });
        this.fitRuns();
    }

    // 札が欄に収まらないときだけ、小さく詰める
    fitRuns() {
        document.querySelectorAll('#screen-game .runs').forEach(el => {
            el.classList.remove('dense');
            if (el.scrollHeight > el.clientHeight + 1) el.classList.add('dense');
        });
    }

    renderTop() {
        const view = this.view;
        $('#deck-info').innerHTML = `${cardBackHtml('tiny')}<span>残り <b>${view.deckCount}</b></span>`;
    }

    renderPlayers() {
        const view = this.view;
        const others = view.players.filter(p => p.id !== view.you);
        const el = $('#players');
        const cols = others.length === 4 ? 2 : Math.min(3, others.length);
        el.style.setProperty('--cols', cols);
        // 1段に収まるなら、札を3行まで並べられる
        el.style.setProperty('--lines', Math.ceil(others.length / cols) === 1 ? 3 : 2);
        el.innerHTML = others.map(p => {
            const active = view.turn === p.id;
            return `<div class="player ${active ? 'active' : ''}" data-player="${p.id}">
                <div class="p-head">
                    <span class="p-name">${escapeHtml(p.name)}</span>
                    ${active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : ''}
                    <span class="p-pts" title="カードの失点（チップは伏せられています）"><small>札</small>${p.cardPoints}<small>点</small></span>
                </div>
                <div class="runs">${runsHtml(p.cards, view.current)}</div>
            </div>`;
        }).join('');
    }

    renderStage() {
        const view = this.view;
        $('#stage').classList.toggle('mine', this.myTurn());
        if (view.current === null) {
            $('#stage-card').innerHTML = '';
            $('#pot').innerHTML = '';
            $('#offer').innerHTML = '';
            return;
        }
        $('#stage-card').innerHTML = cardHtml(view.current, { cls: 'big' });
        $('#pot').innerHTML = `${potHtml(view.pot)}<span class="pot-count ${view.pot === 0 ? 'zero' : ''}">${chipIcon()}<b>×${view.pot}</b></span>`;
        // あなたが取ったら、得点がいくつ動くか（カードで増える分 − 上のチップ）
        const me = view.players[view.you];
        const added = addedPoints(me.cards, view.current);
        const net = added - view.pot;
        const linked = added < view.current;
        $('#offer').innerHTML = `<span class="offer-label">取ると</span><b class="${net > 0 ? 'up' : 'down'}">${signed(net)}</b>${linked ? '<span class="link-tag">つながる</span>' : ''}`;
    }

    renderMe() {
        const view = this.view;
        const me = view.players[view.you];
        const score = me.cardPoints - me.chips;
        $('#me').className = `me ${this.myTurn() ? 'active' : ''}`;
        $('#me').innerHTML = `
            <div class="me-head">
                <span class="me-name">${escapeHtml(me.name)}</span>
                <span class="me-chips" title="チップ">${chipIcon()}<b>${me.chips}</b></span>
                <span class="me-score">得点 <b>${score}</b><small>${me.cardPoints} − ${me.chips}</small></span>
            </div>
            <div class="runs">${me.cards.length > 0 ? runsHtml(me.cards, view.current) : '<span class="empty-runs">まだカードはありません</span>'}</div>`;
    }

    // 終局の盤を見ている間の、操作の欄（観戦者には「もう一度」を出さない）
    renderEndActions() {
        const spectator = [this.view.you, this.view.seat].includes(null);
        const again = spectator ? '' : '<button type="button" class="btn primary" data-end="again">もう一度</button>';
        $('#actions').innerHTML = `<button type="button" class="btn secondary" data-end="result">結果</button>${again}`;
    }

    renderActions() {
        // 終局の盤を見ている間は、「結果」と「もう一度」を出す
        if (this.view?.phase !== 'end') this.resultClosed = false;
        else if (this.resultClosed) return this.renderEndActions();
        const view = this.view;
        let html = '';
        if (this.myTurn()) {
            const chips = view.players[view.you].chips;
            html = chips === 0
                ? `<span class="act-label">チップがないので取ります</span>`
                : `<button class="btn primary" data-act="pass">ノーサンキュー<span class="cost">${chipIcon()}−1</span></button>
                   <button class="btn take" data-act="take">取る</button>`;
        } else if (view.phase === 'play') {
            html = `<span class="act-label muted">${escapeHtml(view.players[view.turn].name)}の番</span>`;
        }
        $('#actions').innerHTML = html;
        if (this.hint) $(`#actions [data-act="${this.hint}"]`)?.classList.add('suggested');
    }

    // ---- 結果 ----

    showResult() {
        const view = this.view;
        if (!view || view.phase !== 'end' || $('#result').open || this.resultClosed) return;
        const ranked = [...view.results].sort((a, b) => a.score - b.score);
        const youWon = view.winners.includes(view.you);
        $('#result-title').textContent = youWon
            ? (view.winners.length > 1 ? (view.winners.length === view.players.length ? '引き分け' : '同点で勝ち') : 'あなたの勝ち')
            : `${view.winners.map(id => view.players[id].name).join('と')}の勝ち`;
        $('#result-list').innerHTML = ranked.map(r => `<li class="${view.winners.includes(r.seat) ? 'winner' : ''} ${r.seat === view.you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(view.players[r.seat].name)}</span>
            <span class="runs">${runsHtml(r.cards)}</span>
            <span class="r-calc">${r.cardPoints} − ${chipIcon()}${r.chips}</span><b class="r-score">${r.score}</b></li>`).join('');
        $('#result-removed').textContent = `除かれていた9枚：${view.removed.join('・')}`;
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2000);
    }
}
