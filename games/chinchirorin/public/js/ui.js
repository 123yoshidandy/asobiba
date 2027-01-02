/**
 * 画面（タイトル・ゲーム・精算・最後の結果・記録・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 届いたイベントのうち新しいもの（振る・倍賭け・精算・脱落）を、描いたあとに動きで見せる
 * 振るときは、サイコロがお椀に落ちて転がり、弾んで止まる（お椀から出ることもある）。止まるまで、役の表示と CPU の手を待たせる
 */

import { MIN_PLAYERS, MAX_PLAYERS, handName, DEFAULT_ROUNDS } from './game.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { loadRecords, bestOf } from './records.js';
import { dieSvg, pipsSvg, bowlSvg } from './art.js';
import { layoutThrow, dieKeyframes, bowlShake, bowlShakeOut } from './bowl.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { createRandom } from './random.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'chinchirorin.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const MIN_CPUS = MIN_PLAYERS - 1;
const MAX_CPUS = MAX_PLAYERS - 1;
const ROUNDS_CHOICES = [5, 10, 15, 20];
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
const ROLL_GUARD_MS = 400;        // 振ったあと、次の「振る」「そのまま」を受け始めるまで
const ROLL_MS = 1150;           // サイコロが転がる時間
const RESULT_DELAY_MS = 1100;   // 最後の手から、結果を出すまでの間
const MAX_ANIMATED_EVENTS = 8;  // 1回の更新で、動きを見せる出来事の数の上限

const BET_GUARD_MS = 450; // 回が変わった直後は、続けて押した指で賭けないようにする
const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reducedMotion = () => !Motion.enabled(); // 速さが「なし」（動きを減らす設定を含む）
const fmt = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
const signed = (n) => (n > 0 ? `+${fmt(n)}` : n < 0 ? `−${fmt(-n)}` : '±0');
const STRONG = new Set(['pinzoro', 'zorome', 'shigoro']);
const WEAK = new Set(['hifumi', 'none']);
const handClass = (hand) => (hand && STRONG.has(hand.kind) ? 'strong' : hand && WEAK.has(hand.kind) ? 'weak' : '');

function loadSettings(key = SETTINGS_KEY) {
    const fallback = { cpus: 1, level: 'normal', rounds: DEFAULT_ROUNDS };
    try {
        const saved = loadJson(key, {});
        return {
            cpus: Number.isInteger(saved.cpus) && saved.cpus >= MIN_CPUS && saved.cpus <= MAX_CPUS ? saved.cpus : fallback.cpus,
            level: normalizeLevel(saved.level),
            rounds: ROUNDS_CHOICES.includes(saved.rounds) ? saved.rounds : fallback.rounds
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
        this.lastRecord = null;
        this.resultTimer = null;
        this.rollTimers = [];
        this.deferTimer = null;
        this.deferred = null;
        this.hintCommand = null;
        this.bindStatic();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ちんちろりん',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 850,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [cpuLevelSetting()],
            onStart: (controller) => this.begin(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => this.showTitle()
        });
        $('#bowl').insertAdjacentHTML('afterbegin', bowlSvg('game'));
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
                },
                onRecord: (record) => { this.lastRecord = record; }
            });
        } catch (error) {
            // 保存が壊れていたら消して、タイトルに戻る
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.begin(controller);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    begin(controller) {
        if (this.controller !== controller) this.stopGame();
        // オンラインの再戦は同じコントローラーで始まるので、前の結果の窓をここで閉じる
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = this.controller.getView();
        this.shownRound = this.view.round;
        this.roundChangedAt = -Infinity;
        this.rollGuardUntil = -Infinity;
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は動かさない
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.afterRender();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { cpus, level, rounds } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, cpus).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { rounds }, level });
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
        this.lastRecord = null;
        this.resultTimer?.();
        this.resultTimer = null;
        clearTimeout(this.deferTimer);
        this.deferTimer = null;
        this.deferred = null;
        this.clearRollTimers();
        if ($('#result').open) $('#result').close();
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('#cpus-down').addEventListener('click', () => this.changeSetting({ cpus: this.settings.cpus - 1 }));
        $('#cpus-up').addEventListener('click', () => this.changeSetting({ cpus: this.settings.cpus + 1 }));
        $('#rounds-down').addEventListener('click', () => this.stepRounds(-1));
        $('#rounds-up').addEventListener('click', () => this.stepRounds(1));
        $('#level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-level]');
            if (button) this.changeSetting({ level: button.dataset.level });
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
            document.querySelectorAll('dialog[open]').forEach(d => d.close());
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
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle())); // オンラインは確かめてから部屋を出る
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#open-records').addEventListener('click', () => this.showRecords());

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
            if (!button || button.disabled) return;
            const act = button.dataset.act;
            if (act === 'skip') return this.controller?.advance?.();
            if (!this.myTurn()) return;
            // 振った直後の2回目の押しは、同じ場所に出た「そのまま」「振り直す」に当てない（動きを減らす設定では、すぐ出る）
            if ((act === 'stay' || act === 'roll') && event.detail > 0 && performance.now() < this.rollGuardUntil) return;
            if (act === 'roll') this.rollGuardUntil = performance.now() + ROLL_GUARD_MS;
            if (act === 'bet') {
                // キーボードの操作（detail が 0）は、そのまま受ける
                if (event.detail > 0 && performance.now() - this.roundChangedAt < BET_GUARD_MS) return;
                this.controller?.send({ type: 'bet', amount: Number(button.dataset.amount) });
            }
            else if (act === 'double') this.controller?.send({ type: 'double', yes: button.dataset.yes === 'true' });
            else if (act === 'roll') this.controller?.send({ type: 'roll' });
            else if (act === 'stay') this.controller?.send({ type: 'stay' });
            else if (act === 'next') this.controller?.send({ type: 'next' });
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    changeSetting(change) {
        const next = { ...this.settings, ...change };
        next.cpus = Math.min(MAX_CPUS, Math.max(MIN_CPUS, next.cpus));
        this.settings = next;
        saveSettings(next);
        this.renderSetup();
    }

    stepRounds(delta) {
        const i = ROUNDS_CHOICES.indexOf(this.settings.rounds) + delta;
        this.changeSetting({ rounds: ROUNDS_CHOICES[Math.min(ROUNDS_CHOICES.length - 1, Math.max(0, i))] });
    }

    renderSetup() {
        const { cpus, level, rounds } = this.settings;
        $('#cpus-value').textContent = `CPU ${cpus}人`;
        $('#cpus-down').disabled = cpus <= MIN_CPUS;
        $('#cpus-up').disabled = cpus >= MAX_CPUS;
        $('#rounds-value').textContent = `${rounds}回`;
        $('#rounds-down').disabled = rounds <= ROUNDS_CHOICES[0];
        $('#rounds-up').disabled = rounds >= ROUNDS_CHOICES.at(-1);
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) =>
            `<button data-level="${key}" role="radio" aria-checked="${key === level}" class="${key === level ? 'on' : ''}">${label}</button>`).join('');
        const records = loadRecords();
        $('#best-line').textContent = records.plays === 0 ? '' : `${records.wins}勝 / ${records.plays}回`;
    }

    // タイトルの絵：お椀とサイコロ
    renderTitleArt() {
        $('#title-art').innerHTML = `${bowlSvg('title')}${[5, 5, 2].map((v, i) => `<span class="title-die d${i}">${dieSvg(v)}</span>`).join('')}`;
    }

    // ---- 操作 ----

    // いま、あなたの操作が必要か
    myTurn() {
        const view = this.view;
        return !!view && view.you !== null && view.actors.includes(view.you);
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        this.flushDeferred(); // 前の振りの動きの途中なら、先に仕上げる
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        if (this.view.phase === 'end') this.recordLocalResult(this.view);
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.hintCommand = null;
        this.playSound(fresh);
        const roll = fresh.findLast(e => e.type === 'roll');
        if (roll && fresh.length <= MAX_ANIMATED_EVENTS && !reducedMotion()) {
            // 振った結果（点・役・精算・ボタン）は、サイコロが止まってから見せる。それまでは、お椀と案内だけを更新する
            this.renderBowl();
            this.renderWaiting();
            this.throwDice(roll);
            this.deferred = () => {
                this.render();
                this.announce(roll);
                this.animate(fresh.filter(e => e.type !== 'roll'));
                this.afterRender();
            };
            this.deferTimer = setTimeout(() => this.flushDeferred(), Motion.ms(ROLL_MS + 150));
            return;
        }
        this.render();
        this.animate(fresh);
        this.afterRender();
    }

    // 動きの途中で止めていた画面の更新を、いま行う
    flushDeferred() {
        clearTimeout(this.deferTimer);
        this.deferTimer = null;
        const run = this.deferred;
        this.deferred = null;
        if (run && this.view) run();
    }

    // サイコロが転がっているあいだの、ボタンの代わり
    renderWaiting() {
        $('#actions').innerHTML = '<span class="act-label">転がっています<span class="thinking" aria-hidden="true"><i></i><i></i><i></i></span></span>';
        $('#bet-head').hidden = true;
        $('#settle').hidden = true;
    }

    // 新しい出来事から効果音を1つ鳴らす
    playSound(fresh) {
        const view = this.view;
        if (fresh.length === 0) return;
        const end = fresh.find(e => e.type === 'end');
        if (end) return music.play(end.winners.includes(view.you) ? 'win' : 'lose');
        const settle = fresh.find(e => e.type === 'settle');
        if (settle) {
            const mine = settle.net[view.you] ?? 0;
            return music.play(mine > 0 ? 'gain' : mine < 0 ? 'pay' : 'notify');
        }
        if (fresh.some(e => e.type === 'roll')) return music.play('dice');
        if (fresh.some(e => e.type === 'double')) return music.play('capture');
        if (fresh.some(e => e.type === 'bet' && e.seat === view.you)) return music.play('select');
        const round = fresh.find(e => e.type === 'round');
        if (round && view.actors.includes(view.you)) return music.play('turn');
    }

    // ---- ヒント ----

    showHint() {
        const command = this.controller?.hint();
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintCommand = command;
        this.render();
        const text = {
            bet: `おすすめ：${command.amount}点を賭ける`,
            double: command.yes ? 'おすすめ：倍賭けする' : 'おすすめ：倍賭けしない',
            roll: this.view.phase === 'choice' ? 'おすすめ：振り直す' : 'おすすめ：振る',
            stay: 'おすすめ：この出目のままにする',
            next: 'おすすめ：次へ'
        }[command.type];
        this.toast(text ?? 'おすすめの手があります');
    }

    markHint() {
        const c = this.hintCommand;
        if (!c) return;
        const selector = {
            bet: `[data-act="bet"][data-amount="${c.amount}"]`,
            double: `[data-act="double"][data-yes="${c.yes}"]`,
            roll: '[data-act="roll"]',
            stay: '[data-act="stay"]',
            next: '[data-act="next"]'
        }[c.type];
        if (selector) document.querySelectorAll(selector).forEach(el => el.classList.add('recommended'));
    }

    // ---- 動き ----

    animate(events) {
        // 一度にたくさん届いたとき（裏のタブから戻ったときなど）は、動かさずに今の状態だけを見せる
        if (events.length > MAX_ANIMATED_EVENTS) return;
        const view = this.view;
        const nameOf = (seat) => (seat === view.you ? 'あなた' : view.players[seat]?.name ?? '');
        events.forEach(event => {
            if (event.type === 'roll') this.throwDice(event);
            else if (event.type === 'double') this.banner(`${nameOf(event.seat)}：倍賭け！`);
            else if (event.type === 'settle') [event.parent, ...event.entries.map(e => e.seat)].forEach(seat => this.flashScore(seat));
            else if (event.type === 'out') this.banner(`${nameOf(event.seat)}が脱落`, 'bad');
            else if (event.type === 'round' && event.round > 1) this.banner(`第${event.round}回　親：${view.players[event.parent].name}`);
        });
    }

    // 振ったサイコロを、お椀に落として転がす。目を何度か入れ替えながら転がり、本当の目で止まる
    throwDice(event) {
        this.clearRollTimers();
        if (reducedMotion()) return;
        const layer = $('#cdice');
        const bowl = $('#bowl');
        const dice = [...layer.children];
        const S = bowl.offsetWidth || 240;
        const last = this.view.last;
        if (!last || dice.length !== 3) return;
        const finals = layoutThrow(last, this.view.round);
        const seed = (event.seq * 2654435761) >>> 0;
        const rnd = createRandom(seed);
        const duration = Motion.ms(ROLL_MS);
        dice.forEach((el, i) => {
            const pips = el.querySelector('.pips');
            const final = pips.innerHTML;
            const swap = setInterval(() => { pips.innerHTML = pipsSvg(1 + Math.floor(rnd() * 6)); }, Motion.ms(80));
            this.rollTimers.push(swap, setTimeout(() => {
                clearInterval(swap);
                pips.innerHTML = final;
            }, Motion.ms(ROLL_MS * 0.78 - i * 30)));
            el.animate(dieKeyframes({ index: i, final: finals[i], S, seed }), {
                duration: duration - i * 40, delay: Motion.ms(i * 50), easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'backwards'
            });
        });
        // 当たるたびに、お椀が揺れる
        bowl.animate(event.out ? bowlShakeOut(seed, S) : bowlShake(seed, S), { duration: Math.round(duration * 0.8), delay: Math.round(duration * 0.28), easing: 'ease-out' });
        this.rollTimers.push(setTimeout(() => music.play('place'), Motion.ms(ROLL_MS * 0.3)));
        // サイコロの転がりが終わるまで、CPU の手を待たせる
        Motion.hold(ROLL_MS + 250);
    }

    // 止まったあとの、役の見出し
    announce(event) {
        const hand = event.hand;
        if (event.out) return this.banner('お椀から出た！　無効', 'bad');
        if (!hand) return;
        if (hand.kind === 'pinzoro') this.banner('ピンゾロ！');
        else if (hand.kind === 'zorome') this.banner(`${hand.eye}のゾロ目！`);
        else if (hand.kind === 'shigoro') this.banner('シゴロ！');
        else if (hand.kind === 'hifumi') this.banner('ヒフミ…', 'bad');
    }

    clearRollTimers() {
        this.rollTimers.forEach(timer => { clearTimeout(timer); clearInterval(timer); });
        this.rollTimers = [];
    }

    flashScore(seat) {
        const cell = document.querySelector(`[data-score="${seat}"]`);
        if (!cell || reducedMotion()) return;
        cell.animate([
            { backgroundColor: 'rgba(255, 196, 92, .75)', transform: 'scale(1.25)' },
            { backgroundColor: 'rgba(255, 196, 92, 0)', transform: 'scale(1)' }
        ], { duration: Motion.ms(900), easing: 'ease-out' });
    }

    // 描いたあと：終わったら結果を出す
    afterRender() {
        if (this.view.phase === 'end' && !$('#result').open) {
            this.resultTimer?.();
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // ---- 描く ----

    render() {
        if (!this.view) return;
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        this.renderTop();
        this.renderBoard();
        this.renderStage();
        this.renderBowl();
        this.renderSettle();
        this.renderActions();
        this.markHint();
    }

    renderTop() {
        const view = this.view;
        $('#round-info').innerHTML = view.phase === 'end' ? '<b>終了</b>'
            : `<small>第</small><b>${view.round}</b><small>/ ${view.rounds}回</small>`;
    }

    renderBoard() {
        const view = this.view;
        $('#board').innerHTML = view.players.map(p => {
            const cls = [
                view.actors.includes(p.id) ? 'cur' : '',
                p.id === view.you ? 'mine' : '',
                p.out ? 'out' : '',
                view.winners.includes(p.id) ? 'win' : ''
            ].join(' ');
            const isParent = view.parent === p.id && view.phase !== 'end';
            const bet = view.bets[p.id];
            const doubled = view.doubled[p.id] === true;
            const hand = view.hands[p.id];
            let handText = '';
            if (hand) handText = handName(hand);
            else if (view.roller === p.id) handText = `${view.rolls + (view.phase === 'roll' ? 1 : 0)}回目`;
            const flag = p.out ? '<i class="p-flag gone">脱落</i>' : isParent ? '<i class="p-flag">親</i>' : '';
            return `<div class="prow ${cls}">
                <span class="p-name">${escapeHtml(p.name)}${flag}</span>
                <span class="p-bet ${doubled ? 'dbl' : ''} ${bet === undefined ? 'none' : ''}">${bet === undefined ? (isParent || p.out ? '' : '…') : fmt(bet)}</span>
                <span class="p-hand ${handClass(hand)}">${escapeHtml(handText)}</span>
                <b class="p-score" data-score="${p.id}">${fmt(p.points)}</b></div>`;
        }).join('');
    }

    renderStage() {
        const view = this.view;
        $('#status').textContent = this.statusText();
        const label = $('#hand-label');
        const last = view.last;
        label.className = 'hand-label';
        if (!last || view.phase === 'end') {
            label.textContent = '';
            return;
        }
        const who = last.seat === view.you ? 'あなた' : view.players[last.seat].name;
        if (last.out) {
            label.classList.add('bad');
            label.innerHTML = `${escapeHtml(who)}：お椀から出た（無効）`;
        } else {
            const hand = last.hand;
            if (hand.kind === 'none' || hand.kind === 'hifumi') label.classList.add('bad');
            const note = hand.kind === 'none' && this.view.hands[last.seat] ? '（3回振っても役なし）' : '';
            label.innerHTML = `${escapeHtml(who)}：${handName(hand)}<small>${note || (hand.kind === 'me' && last.seat === view.roller ? `${last.attempt}回目` : '')}</small>`;
        }
    }

    statusText() {
        const view = this.view;
        const name = (seat) => view.players[seat]?.name ?? '';
        if (view.phase === 'end') return '';
        const me = view.you;
        const mine = this.myTurn();
        const parent = name(view.parent);
        if (view.phase === 'bet') {
            if (me !== null && view.players[me]?.out) return '脱落しました。結果を待ちます';
            if (mine) return `賭け点を選びます（親：${parent}）`;
            if (me === view.parent) return '子が賭け点を決めています';
            return view.bets[me] !== undefined ? 'ほかの子を待っています' : `${parent}が親です`;
        }
        if (view.phase === 'double') {
            if (mine) return `親は${handName(view.hands[view.parent])}。倍賭けしますか？`;
            return view.actors.length ? '子が倍賭けを選んでいます' : '';
        }
        if (view.phase === 'settled') return '精算';
        const roller = name(view.roller);
        const isMe = view.roller === me;
        if (view.phase === 'choice') return isMe ? 'そのままにするか、振り直すか' : `${roller}が出目を見ています`;
        if (!isMe) return `${roller}が振ります`;
        if (view.rolls === 0) return view.roller === view.parent ? '親です。サイコロを振りましょう' : 'あなたの番です。サイコロを振りましょう';
        const last = view.last;
        return last?.out ? 'お椀から出ました。もう一度' : 'もう一度振ります';
    }

    // お椀の中のサイコロ（最後の1振り）を、止まった場所に置く
    renderBowl() {
        const view = this.view;
        const layer = $('#cdice');
        const last = view.last;
        if (!last || view.phase === 'end') {
            layer.innerHTML = '';
            return;
        }
        const spots = layoutThrow(last, view.round);
        layer.innerHTML = last.dice.map((value, i) => {
            const s = spots[i];
            return `<span class="cdie ${s.out ? 'out' : ''}" style="--x:${s.x.toFixed(3)};--y:${s.y.toFixed(3)};--r:${s.rot}deg">${dieSvg(value)}</span>`;
        }).join('');
    }

    // 回の精算
    renderSettle() {
        const view = this.view;
        const el = $('#settle');
        const summary = view.summary;
        if (view.phase !== 'settled' || !summary) {
            el.hidden = true;
            el.innerHTML = '';
            return;
        }
        const name = (seat) => escapeHtml(view.players[seat].name);
        const rows = summary.entries.map(e => {
            const delta = e.outcome === 'win' ? e.paid : e.outcome === 'lose' ? -e.paid : 0;
            const note = e.paid < e.amount ? '<span class="s-note">払いきれず</span>' : '';
            const handText = summary.instant ? '（親の一発）' : handName(e.hand);
            const cls = delta > 0 ? 'plus' : delta < 0 ? 'minus' : 'zero';
            return `<li class="${e.seat === view.you ? 'mine' : ''}"><span class="s-name">${name(e.seat)} ${note}</span><span class="s-hand">${handText}・${fmt(e.bet)}点${e.mult > 1 ? ` ×${e.mult}` : ''}</span><b class="s-delta ${cls}">${e.outcome === 'draw' ? '引分' : signed(delta)}</b></li>`;
        }).join('');
        const net = summary.net[summary.parent];
        el.innerHTML = `<h3>第${summary.round}回の精算　親：<b>${name(summary.parent)}</b>（${handName(summary.parentHand)}）</h3>
            <ul>${rows}<li class="s-total ${summary.parent === view.you ? 'mine' : ''}"><span class="s-name">${name(summary.parent)}（親）</span><span class="s-hand"></span><b class="s-delta ${net > 0 ? 'plus' : net < 0 ? 'minus' : 'zero'}">${signed(net)}</b></li></ul>`;
        el.hidden = false;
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
        if (view.round !== this.shownRound) {
            this.shownRound = view.round;
            this.roundChangedAt = performance.now();
        }
        const head = $('#bet-head');
        head.hidden = true;
        let html = '';
        const me = view.you;
        const mine = this.myTurn();
        const waiting = (text) => `<span class="act-label">${text}<span class="thinking" aria-hidden="true"><i></i><i></i><i></i></span></span>`;
        if (view.phase === 'end') {
            html = '';
        } else if (view.phase === 'bet') {
            if (mine) {
                head.hidden = false;
                head.textContent = `賭け点を選ぶ（持ち点 ${fmt(view.players[me].points)}）`;
                html = view.myChoices.map(v => `<button class="chip" data-act="bet" data-amount="${v}">${v}</button>`).join('');
            } else if (me !== null && view.players[me]?.out) html = waiting('観戦中');
            else html = waiting(me === view.parent ? '子が賭けています' : view.bets[me] !== undefined ? `${fmt(view.bets[me])}点を賭けました` : '親を待っています');
        } else if (view.phase === 'double') {
            if (mine) {
                const bet = view.bets[me];
                html = `<button class="btn secondary" data-act="double" data-yes="false"><span>そのまま</span><small>${fmt(bet)}点</small></button>
                    <button class="btn primary" data-act="double" data-yes="true" ${view.canDouble ? '' : 'disabled'}><span>倍賭け</span><small>${fmt(bet * 2)}点</small></button>`;
            } else html = waiting(view.actors.length ? '倍賭けを選んでいます' : '');
        } else if (view.phase === 'roll') {
            if (mine) html = `<button class="btn primary" data-act="roll"><span>${view.rolls === 0 ? 'サイコロを振る' : 'もう一度振る'}</span><small>${view.rolls + 1}回目 / ${view.maxRolls}</small></button>`;
            else html = waiting(`${escapeHtml(view.players[view.roller]?.name ?? '')}の番`);
        } else if (view.phase === 'choice') {
            if (mine) {
                html = `<button class="btn secondary" data-act="stay"><span>そのまま</span><small>${handName(view.current)}</small></button>
                    <button class="btn primary" data-act="roll"><span>振り直す</span><small>あと${view.maxRolls - view.rolls}回</small></button>`;
            } else html = waiting(`${escapeHtml(view.players[view.roller]?.name ?? '')}の番`);
        } else if (view.phase === 'settled') {
            const last = view.round >= view.rounds || view.players.filter(p => !p.out).length <= 1;
            if (mine) html = `<button class="btn primary" data-act="next"><span>${last ? '結果を見る' : '次の回へ'}</span></button>`;
            else if (this.controller && !this.controller.isOnline) html = `<button class="btn primary" data-act="skip"><span>${last ? '結果を見る' : '次の回へ'}</span></button>`;
            else html = waiting('親が次へ進めます');
        }
        $('#actions').innerHTML = html;
    }

    // ---- 結果と記録 ----

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !controller.game) return;
        if (controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({
            game: GAME,
            id: `${GAME}-${controller.game.options.seed}`,
            outcome: outcomeFromWinners(view.winners, view.you, view.players.length)
        });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        const view = this.view;
        if (!view || view.phase !== 'end' || $('#result').open) return;
        this.recordLocalResult(view);
        const youWon = view.winners.includes(view.you);
        $('#result-title').textContent = youWon ? (view.winners.length > 1 ? (view.winners.length === view.players.length ? '引き分け' : '同点で勝ち') : 'あなたの勝ち')
            : `${view.winners.map(id => view.players[id].name).join('と')}の勝ち`;
        const records = this.lastRecord?.records;
        $('#result-record').innerHTML = !records ? ''
            : this.lastRecord.best ? '<b class="new-best">自己ベスト更新</b>' : `通算 ${records.plays}回・${records.wins}勝`;
        const ranked = [...view.results].sort((a, b) => b.total - a.total);
        $('#result-list').innerHTML = ranked.map((r, i) => `<li class="${view.winners.includes(r.seat) ? 'winner' : ''} ${r.seat === view.you ? 'mine' : ''}">
            <span class="r-rank">${i + 1}</span>
            <span class="r-name">${escapeHtml(view.players[r.seat].name)}${r.out ? '<span class="r-gone">脱落</span>' : ''}</span>
            <b class="r-score">${fmt(r.total)}</b></li>`).join('');
        $('#result').showModal();
    }

    showRecords() {
        const records = loadRecords();
        const best = bestOf(records);
        $('#records-summary').textContent = records.plays === 0
            ? 'まだ記録はありません'
            : `${records.plays}回遊んで${records.wins}勝・平均 ${fmt(Math.round(records.sum / records.plays))}点・最高 ${fmt(best)}点`;
        $('#records-list').innerHTML = records.top.map((r, i) => {
            const mode = `CPU ${r.opponents}人・${LEVELS[normalizeLevel(r.level)]}${r.won ? '・勝ち' : ''}`;
            return `<li><span class="rank">${i + 1}</span><b>${fmt(r.score)}</b><span class="muted">${escapeHtml(r.date ?? '')}</span><span class="muted mode">${mode}</span></li>`;
        }).join('');
        $('#records').showModal();
    }

    banner(text, kind = '') {
        const el = $('#banner');
        el.textContent = text;
        el.classList.remove('show');
        el.classList.toggle('bad', kind === 'bad');
        void el.offsetWidth; // 続けて出すときも、動きを始めからにする
        el.classList.add('show');
        clearTimeout(this.bannerTimer);
        this.bannerTimer = setTimeout(() => el.classList.remove('show'), 1600);
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2000);
    }
}
