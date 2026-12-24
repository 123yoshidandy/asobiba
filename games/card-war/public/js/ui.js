/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 2人が札を出すと、ビューの last（最後に開いた札）が新しくなる。画面はそれを見つけて、2枚を裏返して見せる
 * 基本モードは、「進め方」が自動なら、開いてから決まった間をおいて、一番上の札を自分から出す
 * 戦略モードは、上から見える札（top）を選んで出す
 */

import { PLAYERS, MODES, MAX_ROUNDS, PEEK, normalizeMode, rankText } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml } from './art.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';

const GAME = 'card-war';
const SETTINGS_KEY = 'card-war.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAME = 'CPU1';
// 基本モードの進め方：手動か、自動（開いてから次を出すまでの間）。動きを減らす設定でも、間は変えない（速すぎて追えなくなるため）
const PACES = { tap: '手動', slow: 'ゆっくり', normal: 'ふつう', fast: 'はやい' };
const PACE_MS = { slow: 1700, normal: 950, fast: 380 };
const RESULT_DELAY_MS = 1300;   // 最後の札を開いてから、結果を出すまでの間

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const normalizePace = (id) => (Object.hasOwn(PACES, id) ? id : 'normal');

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), mode: normalizeMode(saved.mode), pace: normalizePace(saved.pace) };
    } catch {
        return { level: 'normal', mode: 'basic', pace: 'normal' };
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
        this.shownRound = 0;    // 画面に見せた、開いた回数
        this.pick = null;       // 出すために選んだ、自分の札の場所（戦略モード）
        this.hint = null;
        this.timer = null;      // 結果を出すまでの待ち
        this.autoTimer = null;  // 自動で出すまでの待ち
        this.autoKey = null;
        this.couldPlay = false;
        this.logLines = [];
        this.logSeen = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: '戦争',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: PLAYERS,
            maxPlayers: PLAYERS,
            settings: [
                { key: 'mode', label: 'モード', options: Object.entries(MODES).map(([value, label]) => ({ value, label })) },
                { key: 'cpuLevel', label: 'CPU の強さ（戦略モード）', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }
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
        $('#title-art').innerHTML = ['2C', '9H', 'QS', 'KD', 'AS'].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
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
        this.pick = null;
        this.autoKey = null;
        this.couldPlay = false;
        this.logLines = [];
        this.logSeen = 0;
        this.view = this.controller.getView();
        // 始めた時点までの開いた札は、動かさずに見せる
        this.shownRound = this.view.last?.round ?? 0;
        this.collectLogs();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render(false);
        this.afterRender();
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, { name: CPU_NAME, isCPU: true }];
        this.startGame({ players, options: { mode: this.settings.mode }, level: this.settings.level });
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
        clearTimeout(this.autoTimer);
        this.timer = null;
        this.autoTimer = null;
        this.autoKey = null;
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (id, key, parse = (v) => v) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        choose('#level', 'level', normalizeLevel);
        choose('#mode', 'mode', normalizeMode);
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

        $('#hint').addEventListener('click', () => this.showHint());
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-i]');
            if (card) return this.pickCard(Number(card.dataset.i));
            if (event.target.closest('.deck')) this.play(0);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'play') this.play(this.view.mode === 'strategy' ? this.pick : 0);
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
                `<button data-value="${value}" ${id === '#level' ? `data-level="${value}"` : ''} role="radio" aria-checked="${String(value) === String(current)}" class="${String(value) === String(current) ? 'on' : ''}">${label}</button>`).join('');
        };
        segment('#mode', Object.entries(MODES), this.settings.mode);
        segment('#level', Object.entries(LEVELS), this.settings.level);
        segment('#pace', Object.entries(PACES), this.settings.pace);
        // 強さは戦略モードだけ、進め方は基本モードだけに効く
        $('#row-level').hidden = this.settings.mode !== 'strategy';
        $('#row-pace').hidden = this.settings.mode !== 'basic';
    }

    // ---- 操作 ----

    canPlay() {
        const view = this.view;
        return !!view && view.you !== null && view.phase === 'play' && view.chosen === null;
    }

    // 戦略モード：自分の札を押して選び、もう一度押すと出す
    pickCard(index) {
        if (!this.canPlay() || this.view.mode !== 'strategy' || index >= this.view.top.length) return;
        if (this.pick === index) return this.play(index);
        music.play('select');
        this.pick = index;
        this.renderHand();
        this.renderActions();
    }

    play(index) {
        if (!this.canPlay() || index === null || index === undefined) return;
        clearTimeout(this.autoTimer);
        this.autoTimer = null;
        this.pick = null;
        this.controller?.send({ type: 'play', index });
    }

    // 基本モードの進め方を、手動→ゆっくり→ふつう→はやい の順に替える
    cyclePace() {
        const ids = Object.keys(PACES);
        this.settings.pace = ids[(ids.indexOf(this.settings.pace) + 1) % ids.length];
        saveSettings(this.settings);
        music.play('select');
        clearTimeout(this.autoTimer);
        this.autoTimer = null;
        this.autoKey = null;
        this.renderActions();
        this.scheduleAuto();
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        this.collectLogs();
        const last = this.view.last;
        const fresh = Boolean(last) && last.round > this.shownRound;
        if (fresh) {
            this.shownRound = last.round;
            this.pick = null;
            this.playSound(last);
        }
        this.render(fresh);
        this.afterRender();
    }

    // ログは、届いた分を足していく（オンラインでは、前に届いた分は送られてこない）
    collectLogs() {
        const view = this.view;
        const added = Math.min(view.logCount - this.logSeen, view.logs.length);
        if (added > 0) this.logLines.push(...view.logs.slice(-added));
        this.logSeen = view.logCount;
    }

    // 開いたときの音：めくる音のあとに、取った・取られた・戦争の音
    playSound(last) {
        const you = this.view.you;
        music.play('draw');
        if (last.outcome === -1) return music.play('notify', { delay: 0.3 });
        music.play(last.outcome === you ? 'capture' : 'pay', { delay: 0.3 });
    }

    // 描いたあと：自分が出す番になったら知らせ、自動なら出す予約をし、終わっていれば結果を出す
    afterRender() {
        const view = this.view;
        const can = this.canPlay();
        if (can && !this.couldPlay && view.mode === 'strategy' && view.rounds > 0) music.play('turn', { delay: 0.2 });
        this.couldPlay = can;
        if (view.phase === 'end') {
            clearTimeout(this.autoTimer);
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

    // 基本モードの自動：同じ局面では1回だけ予約する
    scheduleAuto() {
        const view = this.view;
        const wait = PACE_MS[this.settings.pace];
        if (!view || !this.controller || view.mode !== 'basic' || !wait || !this.canPlay() || this.paused()) return;
        const key = `${view.rounds}:${view.pot.up.length}`;
        if (this.autoKey === key && this.autoTimer) return;
        clearTimeout(this.autoTimer);
        this.autoKey = key;
        this.autoTimer = setTimeout(() => {
            this.autoTimer = null;
            if (!this.paused() && this.canPlay() && this.view.mode === 'basic') this.play(0);
        }, wait);
    }

    // 自分の端末で進めるときは、窓（遊び方・履歴など）を開いている間、自動で進めない（オンラインは止めない）
    paused() {
        return !this.controller?.isOnline && Boolean(document.querySelector('dialog[open]'));
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canPlay() || this.view.mode !== 'strategy' || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { round: this.view.rounds, index: command.index };
        this.pick = command.index;
        this.renderHand();
        this.renderActions();
    }

    // おすすめの札と「出す」に .recommended を付ける。出したら消す
    markHint() {
        const can = this.canPlay() && this.view.mode === 'strategy';
        $('#hint').hidden = Boolean(this.controller?.isOnline) || this.view?.mode !== 'strategy'; // ヒントはローカルの戦略モードだけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || !can || hint.round !== this.view.rounds) {
            this.hint = null;
            return;
        }
        $(`#hand .card[data-i="${hint.index}"]`)?.classList.add('recommended');
        if (this.pick === hint.index) $('#actions [data-act="play"]')?.classList.add('recommended');
    }

    // ---- 描く ----

    render(reveal) {
        if (!this.view) return;
        const view = this.view;
        $('#mode-info').textContent = `${MODES[view.mode]} ${view.rounds}/${MAX_ROUNDS}`;
        this.renderSeats();
        this.renderStage(reveal);
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    // 相手の席：名前・残りの札・出したかどうか
    renderSeats() {
        const view = this.view;
        const seat = view.you === null ? 1 : 1 - view.you;
        const p = view.players[seat];
        const waiting = view.phase === 'play' && !view.ready[seat];
        $('#seats').innerHTML = `<div class="seat ${view.ready[seat] ? 'ready' : ''}" data-seat="${seat}">
            <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${waiting && view.ready[1 - seat] ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : ''}</div>
            <div class="s-info"><span class="mini-back" aria-hidden="true"></span><span class="count"><b>${p.count}</b>枚</span>${view.ready[seat] && view.phase === 'play' ? '<span class="role">出しました</span>' : ''}</div>
        </div>`;
    }

    // 場：2人の札（開いたあとは表、出したあとは裏）、結果の言葉、戦争で場に出ている札
    renderStage(reveal) {
        const view = this.view;
        const you = view.you ?? 0;
        const seats = [1 - you, you];   // 左が相手、右が自分
        const last = view.last;
        // 自分が次の札を出すまでは、開いた2枚をそのまま見せる（CPU が先に出していても、隠さない）
        const stale = view.ready[you] && view.phase === 'play';
        const slots = [$('#slot-opp'), $('#slot-me')];
        slots.forEach((slot, i) => {
            const seat = seats[i];
            const name = i === 0 ? escapeHtml(view.players[seat].name) : 'あなた';
            let card = '<div class="slot-empty"></div>';
            let flip = false;
            if (seat === you && stale) card = backHtml({ cls: 'placed' });
            else if (last) {
                const cls = [!stale && last.outcome === seat ? 'win' : '', !stale && last.outcome === 1 - seat ? 'lose' : '', stale ? 'stale' : ''].join(' ');
                card = cardHtml(last.cards[seat], { cls });
                flip = reveal;
            }
            slot.innerHTML = `${card}<span class="slot-name">${name}</span>`;
            const el = slot.querySelector('.card');
            if (flip && el) this.flipIn(el, i);
        });
        $('#verdict').innerHTML = this.verdictHtml(stale);
        $('#pot').innerHTML = this.potHtml();
        this.markHint();
    }

    // 開いた札を、裏から表へ返して見せる
    flipIn(el, order) {
        const back = document.createElement('div');
        back.className = 'card back';
        el.replaceWith(back);
        Motion.flipCard(back, { delay: order * 90, onHalf: () => back.replaceWith(el) });
    }

    verdictHtml(stale) {
        const view = this.view;
        const you = view.you ?? 0;
        const last = view.last;
        const name = (seat) => (seat === you ? '<b class="you">あなた</b>' : `<b>${escapeHtml(view.players[seat].name)}</b>`);
        if (view.phase === 'end') {
            const text = view.reason === 'out' ? '手札がなくなりました' : `${MAX_ROUNDS}回に達しました`;
            return `<span>${text}</span>`;
        }
        if (stale) return '<span class="muted">相手が出すのを待っています</span>';
        if (!last) return `<span class="muted">${view.mode === 'strategy' ? `上の${PEEK}枚から、出す札を選びます` : '一番上の札を出します'}</span>`;
        if (last.outcome === -1) return '<span class="war">同じ強さ！ 戦争です</span>';
        return `<span>${name(last.outcome)}が<b>${last.gained}枚</b>を取った${last.war ? '（戦争）' : ''}</span>`;
    }

    // 戦争で場に出ている札：伏せ札の枚数と、表の札
    potHtml() {
        const pot = this.view.pot;
        if (pot.up.length === 0) return '';
        const down = pot.down[0] + pot.down[1];
        // 戦争で伏せた札は、自分の分だけ中身を見せる
        const mine = this.view.myDown.length > 0 ? `<span class="my-down">あなたの伏せ札 ${this.view.myDown.map(rankText).join(' ')}</span>` : '';
        return `<span class="pot-cards" aria-hidden="true">${pot.up.flat().slice(-4).map(c => cardHtml(c, { cls: 'tiny' })).join('')}${down > 0 ? backHtml({ cls: 'tiny' }) : ''}</span>
            <span class="pot-label">場の札 <b>${pot.up.length * 2 + down}</b>枚（伏せ札 ${down}枚）${mine}</span>`;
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
        $('#me').className = `me ${view.ready[you] && view.phase === 'play' ? 'ready' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span><span class="s-info"><span class="mini-back" aria-hidden="true"></span><span class="count"><b>${me.count}</b>枚</span>${view.ready[you] && view.phase === 'play' ? '<span class="role">出しました</span>' : ''}</span>`;
    }

    // 手札：戦略モードは上から見える札、基本モードは山
    renderHand() {
        const view = this.view;
        if (!view) return;
        const hand = $('#hand');
        if (view.you === null || view.phase === 'end') {
            hand.className = 'hand';
            hand.innerHTML = '';
            return;
        }
        const locked = view.chosen !== null;
        if (view.mode === 'strategy') {
            hand.className = `hand strategy ${locked ? 'locked' : ''}`;
            hand.innerHTML = view.top.map((card, i) => {
                const cls = [this.pick === i && !locked ? 'picked' : '', view.chosen === i ? 'placed-away' : ''].join(' ');
                return cardHtml(card, { cls, attrs: `data-i="${i}" role="button"` });
            }).join('');
            return;
        }
        const me = view.players[view.you];
        hand.className = `hand basic ${locked ? 'locked' : ''}`;
        hand.innerHTML = `<div class="deck" ${locked ? '' : 'role="button" aria-label="めくる"'}>${backHtml()}${backHtml()}${backHtml()}</div>
            <span class="deck-label">山 <b>${me.count}</b>枚</span>`;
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
            const can = this.canPlay();
            if (view.mode === 'strategy') {
                html = `<button class="btn primary" data-act="play" ${can && this.pick !== null ? '' : 'disabled'}>${can ? '出す' : '相手を待っています'}</button>`;
            } else {
                html = `<button class="btn secondary small" data-act="pace">進め方 ${PACES[this.settings.pace]}</button>
                    <button class="btn primary" data-act="play" ${can ? '' : 'disabled'}>めくる</button>`;
            }
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        const view = this.view;
        this.recordLocalResult(view);
        if ($('#result').open) return;
        const you = view.you;
        const draw = view.winners.length === 2;
        const won = !draw && view.winners[0] === you;
        const sound = you === null || draw ? 'notify' : won ? 'win' : 'lose';
        music.play(sound);
        $('#result-title').textContent = you === null ? '結果' : draw ? '引き分け' : won ? '勝ちました！' : '負けました';
        $('#result-note').textContent = view.reason === 'out' ? '手札がなくなりました' : `${MAX_ROUNDS}回開いて、札の多いほうの勝ちです`;
        const order = [...view.players].sort((a, b) => b.count - a.count);
        $('#result-list').innerHTML = order.map(p => {
            const wins = view.winners.includes(p.id);
            const label = draw ? '引き分け' : wins ? '勝ち' : '負け';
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
