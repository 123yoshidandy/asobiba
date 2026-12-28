/**
 * 画面（タイトル・ゲーム・ラウンドの結果・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・交換・出すのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、自分を下にして、ほかの人を手番の順に左から並べる
 */

import {
    RULES, ROUND_CHOICES, MIN_PLAYERS, MAX_PLAYERS, TEAM_PLAYERS, partnerOf, teamTotals, titlesFor, PRESETS, presetOf, analyzePlay, whyNot, legalPlays, shapeText, normalizeRules, normalizeRounds, isBannedFinish
} from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, suitIcon, cardHtml, cardName } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { RoundRecap } from './round-recap.js';
import { loadMyRules, addMyRules, removeMyRules, sameRules, MY_RULES_NAME_MAX } from './my-rules.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'daifugo';
const SETTINGS_KEY = 'daifugo.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 600, exchange: 1000, play: 460, fx: 520, pass: 380, flush: 420, out: 600, fall: 900 };
const BANNER_MS = 1000;
// 出せる札がないことを見せてから、自動でパスするまで
const AUTO_PASS_MS = 900;
const FX_WORDS = { eight: '8切り', spade3: 'スペ3返し', jback: '11バック', skip5: '5飛び', rev9: '9リバース', bind: '縛り' };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (count) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Number(count) || 4));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), count: clampCount(saved.count), rounds: normalizeRounds(saved.rounds), rules: normalizeRules(saved.rules), team: saved.team === true };
    } catch {
        return { level: 'normal', count: 4, rounds: normalizeRounds(), rules: normalizeRules(), team: false };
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
        this.display = null;    // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];        // まだ再生していないイベント
        this.timer = null;
        this.paused = false;    // ラウンドの結果を見ている間は、再生を止める
        this.lastSeq = 0;
        this.picked = [];       // 出す・渡すために選んだ札
        const onOff = [{ value: 'on', label: 'あり' }, { value: 'off', label: 'なし' }];
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。部屋の設定で、ラウンドの数・ルール・CPU の強さを選ぶ
        this.online = new NetplayLobby({
            title: '大富豪',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'team', label: '対戦の形', options: [{ value: 'solo', label: '個人戦' }, { value: 'team', label: 'チーム戦（4人のとき）' }] },
                { key: 'rounds', label: 'ラウンド', options: ROUND_CHOICES.map(n => ({ value: String(n), label: `${n}回` })) },
                { key: 'preset', label: 'ルールの組', options: Object.entries(PRESETS).map(([value, { label }]) => ({ value, label })) },
                ...Object.entries(RULES).map(([key, { label }]) => ({ key, label, options: onOff })),
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }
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
        this.recap = new RoundRecap({ key: `${GAME}.recap`, anchor: () => $('#seats'), dialog: $('#log-dialog'), open: () => $('#open-log').click() });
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
        this.recap.reset();
        this.hint = null;
        this.picked = [];
        this.queue = [];
        this.paused = false;
        this.couldAct = false;
        this.display = null;
        this.view = this.controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は再生しない
        this.display = this.fromView(this.view);
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.dealIn();
        this.afterIdle();
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { count, rounds, rules, level, team } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { rounds, rules: { ...rules }, ...(team && count === TEAM_PLAYERS ? { team: true } : {}) }, level });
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
        this.controller?.stop();
        this.controller = null;
        clearTimeout(this.timer);
        this.timer = null;
        clearTimeout(this.autoPassTimer);
        this.passedSeq = null;
        ['#round-result', '#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (id, attr, apply) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest(`button[${attr}]`);
            if (!button) return;
            apply(button);
            saveSettings(this.settings);
            this.renderSetup();
        });
        choose('#team', 'data-team', (b) => { this.settings.team = b.dataset.team === 'team'; });
        choose('#count', 'data-count', (b) => { this.settings.count = clampCount(b.dataset.count); });
        choose('#level', 'data-level', (b) => { this.settings.level = normalizeLevel(b.dataset.level); });
        choose('#rounds', 'data-rounds', (b) => { this.settings.rounds = normalizeRounds(b.dataset.rounds); });
        choose('#preset', 'data-preset', (b) => { this.settings.rules = { ...PRESETS[b.dataset.preset].rules }; });
        choose('#rules', 'data-rule', (b) => { this.settings.rules[b.dataset.rule] = !this.settings.rules[b.dataset.rule]; });
        this.bindMyRules();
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
        $('#open-log').addEventListener('click', () => this.showLog());
        // 「次へ」でも、Esc や「戻る」でも、窓が閉じたら1回だけ先へ進める
        $('#next-round').addEventListener('click', () => $('#round-result').close());
        $('#round-result').addEventListener('close', () => {
            if ($('#round-result').open || !this.controller || !this.paused) return;
            this.paused = false;
            this.pump();
        });

        // ダイアログは外側のタップと「閉じる」で閉じる（結果は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result' || dialog.id === 'round-result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#hint').addEventListener('click', () => this.showHint());
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.pickCard(card.dataset.card);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            const act = button.dataset.act;
            if (act === 'skip') return this.skipRound();
            const cards = [...this.picked];
            if (act === 'give' && this.canGive()) {
                this.picked = [];
                this.controller?.send({ type: 'give', cards });
            } else if (act === 'pick' && this.canPick()) {
                this.picked = [];
                this.controller?.send({ type: 'pick', cards });
            } else if (act === 'play' && this.canPlay()) {
                this.picked = [];
                this.controller?.send({ type: 'play', cards });
            } else if (act === 'pass' && this.canPlay()) {
                this.picked = [];
                this.controller?.send({ type: 'pass' });
            }
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const s = this.settings;
        const segment = (attr, value, label, on) => `<button data-${attr}="${value}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${label}</button>`;
        const counts = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);
        $('#count').innerHTML = counts.map(n => segment('count', n, `${n}人`, n === s.count)).join('');
        $('#team-row').hidden = s.count !== TEAM_PLAYERS; // チーム戦は4人のときだけ
        $('#team').innerHTML = segment('team', 'solo', '個人戦', !s.team) + segment('team', 'team', 'チーム戦', s.team);
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) => segment('level', key, label, key === s.level)).join('');
        $('#rounds').innerHTML = ROUND_CHOICES.map(n => segment('rounds', n, `${n}回`, n === s.rounds)).join('');
        const preset = presetOf(s.rules);
        $('#preset').innerHTML = Object.entries(PRESETS).map(([key, { label }]) => segment('preset', key, label, key === preset)).join('');
        $('#rules').innerHTML = Object.entries(RULES).map(([key, { label }]) =>
            `<button type="button" class="chip" data-rule="${key}" aria-pressed="${s.rules[key]}">${label}</button>`).join('');
        this.renderMyRules();
    }

    // ---- 自分のルールの組 ----

    bindMyRules() {
        $('#myrules-name').maxLength = MY_RULES_NAME_MAX * 2; // 絵文字は2つ分に数えられる。文字数は保存のときに切る
        $('#myrules-form').addEventListener('submit', (event) => {
            event.preventDefault();
            const { error } = addMyRules($('#myrules-name').value, this.settings.rules);
            if (error) return this.toast(error);
            $('#myrules-name').value = '';
            $('#myrules-name').blur();
            this.renderSetup();
            this.toast('ルールの組を保存しました');
        });
        $('#myrules-confirm-yes').addEventListener('click', () => {
            $('#myrules-confirm').close();
            removeMyRules(this.removingRules);
            this.renderSetup();
        });
    }

    // 名前は利用者が入れた文字なので、HTML にせず textContent で置く
    renderMyRules() {
        const items = loadMyRules().map(({ name, rules }) => {
            const item = document.createElement('li');
            const use = document.createElement('button');
            use.type = 'button';
            use.className = 'chip';
            use.textContent = name;
            use.setAttribute('aria-pressed', String(sameRules(rules, this.settings.rules)));
            use.addEventListener('click', () => {
                this.settings.rules = { ...rules };
                saveSettings(this.settings);
                this.renderSetup();
            });
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'myrules-remove';
            remove.textContent = '×';
            remove.setAttribute('aria-label', `「${name}」を消す`);
            remove.addEventListener('click', () => {
                this.removingRules = name;
                $('#myrules-confirm-title').textContent = `ルールの組「${name}」を消しますか？`;
                $('#myrules-confirm').showModal();
            });
            item.append(use, remove);
            return item;
        });
        $('#myrules-list').replaceChildren(...items);
        $('#myrules-list').hidden = items.length === 0;
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['3D', '8S', 'JO', 'AH', '2C'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    // 交換で、渡す札を選ぶ番か
    canGive() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'exchange' && view.give?.role === 'rich' && view.give.sent === null;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && !view.pending && view.turn === view.you;
    }

    // 7渡し・10捨てで、札を選ぶ番か
    canPick() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.pending?.seat === view.you;
    }

    // 選ぶ枚数（渡す・捨てる・交換）
    pickMax() {
        return this.canPick() ? Math.min(this.view.pending.count, this.view.hand.length) : this.view.give.count;
    }

    context() {
        const view = this.view;
        return { field: view.field, reversed: view.revolution !== view.jback, lock: view.lock, rules: view.rules };
    }

    // 出せる札がないときは、少し見せてから普通のパスを送る（同じ番には1回だけ）
    scheduleAutoPass() {
        clearTimeout(this.autoPassTimer);
        if (!this.mustPass()) return;
        const seq = this.lastSeq;
        this.autoPassTimer = setTimeout(() => {
            if (!this.mustPass() || this.lastSeq !== seq || this.passedSeq === seq) return;
            this.passedSeq = seq;
            this.picked = [];
            this.controller.send({ type: 'pass' });
        }, AUTO_PASS_MS);
    }

    mustPass() {
        return !!this.controller && this.canPlay() && !!this.view.field && this.legal().plays.length === 0;
    }

    // 端末内の対局：残りの CPU の手は見せずに、ラウンドの結果まで進む
    skipRound() {
        if (!this.controller || this.controller.isOnline || this.paused) return;
        clearTimeout(this.timer);
        this.timer = null;
        const ended = this.queue.findIndex(e => e.type === 'roundEnd');
        if (ended >= 0) {
            this.queue = this.queue.slice(ended);
            return this.pump();
        }
        this.queue = [];
        this.skipping = true;
        this.controller.fastForward();
        this.skipping = false;
    }

    // 今出せる形と、そのどれかに入っている札（ビューごとに1回だけ求める）
    legal() {
        if (this.legalOf !== this.view) {
            const view = this.view;
            const plays = view.phase === 'play' && view.turn === view.you ? legalPlays(view.hand, this.context()) : [];
            this.legalOf = view;
            this.legalCache = { plays, usable: new Set(plays.flatMap(p => p.cards)) };
        }
        return this.legalCache;
    }

    pickCard(card) {
        if (this.canGive() || this.canPick()) {
            const max = this.pickMax();
            const i = this.picked.indexOf(card);
            music.play(i >= 0 ? 'cancel' : 'select');
            if (i >= 0) this.picked.splice(i, 1);
            else if (this.picked.length < max) this.picked.push(card);
            else this.picked = [...this.picked.slice(1), card]; // 多く押したら、一番前に選んだ札と入れ替える
            this.renderHand();
            this.renderActions();
            return;
        }
        if (!this.canPlay()) return;
        const i = this.picked.indexOf(card);
        const fits = i >= 0 || this.usableWith(this.picked).has(card);
        if (!fits && !this.legal().usable.has(card)) {
            music.play('error');
            this.toast(this.legal().plays.length === 0 ? '出せる札がありません。パスします' : 'その札は、今の場には出せません');
            return;
        }
        music.play(i >= 0 ? 'cancel' : 'select');
        if (i >= 0) this.picked.splice(i, 1);
        else if (fits) this.picked.push(card);
        else this.picked = [card]; // 選んだ札と組にならない札を押したら、選び直す
        this.renderHand();
        this.renderActions();
    }

    // 選んだ札と一緒に出せる札
    usableWith(picked) {
        if (!picked.length) return this.legal().usable;
        return new Set(this.legal().plays.filter(p => picked.every(c => p.cards.includes(c))).flatMap(p => p.cards));
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        let fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        // 「結果まで進む」のあとは、ラウンドの結果より前の手を再生しない
        if (this.skipping) fresh = fresh.slice(Math.max(0, fresh.findIndex(e => e.type === 'roundEnd')));
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.queue.push(...fresh);
        if (this.timer === null && !this.paused) this.pump();
    }

    // イベントを1つ再生し、間を置いて次へ。なくなったらビューにそろえる
    pump() {
        this.timer = null;
        if (!this.controller || this.paused) return;
        if (this.queue.length === 0) {
            this.display = this.fromView(this.view);
            this.render();
            this.afterIdle();
            return;
        }
        const event = this.queue.shift();
        let delay;
        this.stepping = true; // 描いているあいだは、操作を受け付けない見た目にする
        try {
            delay = this.step(event);
        } finally {
            this.stepping = false;
        }
        if (delay === null) return;
        const wait = delay;
        if (wait === 0) return this.pump();
        Motion.read(delay);
        this.timer = setTimeout(() => this.pump(), wait);
    }

    // 交換でもらった札の印は、そのラウンドでまだ札が出ていない間だけ付ける
    fromView(view) {
        const fresh = view.phase === 'exchange' || (view.phase === 'play' && view.played.length === 0);
        return { ...structuredClone(view), received: fresh ? view.give?.received ?? [] : [] };
    }

    // イベントの状態に、画面で追いかける自分の手札などを足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: this.display.hand, received: this.display.received ?? [], ...change };
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event, { hand: event.hand, received: [] });
            this.picked = [];
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'tribute':
        case 'exchange': {
            // 自分が関わる交換だけ、札を飛ばして見せる
            const mine = event.moves.find(m => m.from === you || m.to === you);
            const leaving = mine?.from === you ? mine.cards.map(c => rectOf($(`#hand .card[data-card="${c}"]`))) : [];
            const received = mine?.to === you ? mine.cards : event.type === 'exchange' ? this.display.received : [];
            this.display = this.withState(event, { hand: event.hand, received });
            this.render();
            if (!mine) return 200;
            if (mine.from === you) {
                const to = rectOf(this.seatEl(mine.to));
                mine.cards.forEach((c, i) => fly(cardHtml(c), leaving[i], to, { delay: i * 70 }));
                this.toast(`${this.nameOf(mine.to)}へ${mine.count}枚渡しました`);
            } else {
                const from = rectOf(this.seatEl(mine.from));
                mine.cards.forEach((c, i) => {
                    const target = $(`#hand .card[data-card="${c}"]`);
                    fly(cardHtml(c), from, rectOf(target), { delay: i * 70, hide: target, size: rectOf(target) });
                });
                this.toast(`${this.nameOf(mine.from)}から${mine.count}枚もらいました`);
            }
            return STEP_MS.exchange;
        }
        case 'hand7': {
            const move = event.moves[0];
            const mine = move.from === you || move.to === you;
            const received = move.to === you ? move.cards : this.display.received;
            this.display = this.withState(event, { hand: event.hand, received });
            this.render();
            if (move.from === you) this.toast(`${this.nameOf(move.to)}へ${move.count}枚渡しました`);
            else if (mine) this.toast(`${this.nameOf(move.from)}から${move.count}枚もらいました`);
            else this.banner(`${this.nameOf(move.from)}が${this.nameOf(move.to)}へ${move.count}枚渡しました`);
            return STEP_MS.exchange;
        }
        case 'discard':
            this.display = this.withState(event, { hand: event.seat === you ? this.display.hand.filter(c => !event.cards.includes(c)) : this.display.hand });
            this.render();
            this.banner(`${this.nameOf(event.seat)}が${event.cards.map(cardName).join('、')}を捨てました`);
            return STEP_MS.fall;
        case 'foul':
            this.display = this.withState(event, { hand: event.seat === you ? [] : this.display.hand });
            this.render();
            this.banner(`${this.nameOf(event.seat)}は禁止上がりで最下位`, 'rev');
            return STEP_MS.fall;
        case 'giveReady':
        case 'lead':
            this.display = this.withState(event);
            this.render();
            return 0;
        case 'play': {
            const mine = event.seat === you;
            const from = event.cards.map(c => (mine ? rectOf($(`#hand .card[data-card="${c}"]`)) : rectOf(this.seatEl(event.seat))));
            const hand = mine ? this.display.hand.filter(c => !event.cards.includes(c)) : this.display.hand;
            this.display = this.withState(event, { hand, received: mine ? [] : this.display.received });
            this.render();
            event.cards.forEach((c, i) => {
                const target = $(`#field .card[data-card="${c}"]`);
                fly(cardHtml(c), from[i], rectOf(target), { delay: i * 40, hide: target, size: rectOf(target) });
            });
            const words = this.fxWords(event.fx);
            if (words) this.banner(words, event.fx.revolution ? 'rev' : '');
            return STEP_MS.play + (words ? STEP_MS.fx : 0);
        }
        case 'pass':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.pass;
        case 'flush':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.flush;
        case 'out':
            this.display = this.withState(event);
            this.render();
            this.toast(`${this.nameOf(event.seat)}があがりました（${titlesFor(this.view.players.length)[event.place]}）`);
            this.bump(this.seatEl(event.seat));
            return STEP_MS.out;
        case 'fall':
            this.display = this.withState(event, { hand: event.seat === you ? [] : this.display.hand });
            this.render();
            this.banner(`${this.nameOf(event.seat)}は都落ち`, 'rev');
            return STEP_MS.fall;
        case 'roundEnd':
            this.display = this.withState(event, { hand: [] });
            this.picked = [];
            this.render();
            if (this.queue[0]?.type === 'end') return 0;
            this.showRoundResult(event);
            this.paused = true;
            return null;
        case 'end':
            this.display = this.withState(event, { hand: [] });
            this.render();
            this.showResult(event);
            return null;
        default:
            return 0;
        }
    }

    fxWords(fx) {
        const words = [];
        if (fx.revolution) words.push(fx.revolution === 'on' ? '革命' : '革命返し');
        Object.entries(FX_WORDS).forEach(([key, word]) => { if (fx[key]) words.push(word); });
        return words.join('・');
    }

    // 出来事の音。自分の札は置く（場を流す・革命は capture）、ほかの人の札は notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'tribute':
        case 'exchange':
            if (event.moves.some(m => m.from === you || m.to === you)) music.play('draw');
            return;
        case 'play':
            if (event.seat !== you) return music.play('notify');
            return music.play(event.fx.eight || event.fx.revolution || event.fx.spade3 ? 'capture' : 'place');
        case 'pass': return event.seat === you ? music.play('cancel') : undefined;
        case 'out': return event.seat === you ? music.play('gain', { delay: 0.15 }) : undefined;
        case 'fall': return event.seat === you ? music.play('pay') : undefined;
        case 'roundEnd': return this.queue[0]?.type === 'end' ? undefined : music.play('notify');
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- ヒント ----

    // おすすめの印は読み上げに伝わらないので、文でも知らせる（画面には出さない）
    sayHint(text) {
        const el = $('#hint-say');
        el.textContent = `おすすめ：${text}`;
        clearTimeout(this.sayTimer);
        this.sayTimer = setTimeout(() => { el.textContent = ''; }, 4000);
    }

    showHint() {
        if ((!this.canGive() && !this.canPlay() && !this.canPick()) || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        this.picked = command.type === 'pass' ? [] : [...command.cards];
        this.sayHint(command.type === 'pass' ? 'パス' : command.cards.map(cardName).join('、'));
        this.renderHand();
        this.renderActions();
    }

    // おすすめの札と操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canGive() || this.canPlay() || this.canPick();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || hint.at !== this.controller?.game.commands.length || !can) {
            this.hint = null;
            return;
        }
        const c = hint.command;
        (c.cards ?? []).forEach(card => $(`#hand .card[data-card="${card}"]`)?.classList.add('recommended'));
        $(`#actions [data-act="${c.type}"]`)?.classList.add('recommended');
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-seat="${seat}"]`);
    }

    // 配った手札を、左から順に置く
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#hand .card').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(260), delay: Motion.ms(i * 22), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320) });
    }

    banner(text, cls = '') {
        const el = $('#banner');
        el.textContent = text;
        el.className = `banner ${cls}`;
        void el.offsetWidth; // 動きをやり直す
        el.classList.add('show');
        clearTimeout(this.bannerTimer);
        this.bannerTimer = setTimeout(() => el.classList.remove('show'), BANNER_MS);
    }

    // 再生が終わったあと：選んでいた札を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const canAct = this.canGive() || this.canPlay() || this.canPick();
        this.picked = canAct ? this.picked.filter(c => this.view.hand.includes(c)) : [];
        this.renderHand();
        this.renderActions();
        // 自分が操作できるようになったら知らせる
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = canAct;
        this.scheduleAutoPass();
        if (this.view.phase === 'end' && !$('#result').open) this.showResult({ scores: this.view.players.map(p => p.score), winners: this.view.winners });
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderSeats();
        this.renderField();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').textContent = d.phase === 'end' ? '結果' : `ラウンド ${d.round}/${d.rounds}`;
    }

    badgeHtml(index, count) {
        if (index === null || index < 0) return '';
        const titles = titlesFor(count);
        // 色は、上から 0・1・(2)・3・4。3人と4人は、真ん中を飛ばす
        const tone = index === 0 ? 0 : index === count - 1 ? 4 : titles[index] === '富豪' ? 1 : titles[index] === '貧民' ? 3 : 2;
        return `<span class="badge b${tone}">${titles[index]}</span>`;
    }

    // 席の様子（考え中・パス・あがり・都落ち）
    statusHtml(p) {
        const d = this.display;
        if (p.fallen) return '<span class="s-status fall">都落ち</span>';
        if (p.foul) return '<span class="s-status fall">反則</span>';
        if (p.out) return `<span class="s-status place">${p.place + 1}位</span>`;
        const acting = d.phase === 'exchange' ? d.waiting.includes(p.id) : d.phase === 'play' && d.turn === p.id;
        if (acting && p.id !== this.view.you) return '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>';
        if (d.passes.includes(p.id)) return '<span class="s-status pass">パス</span>';
        return '';
    }

    // チーム戦の味方か
    isMate(seat) {
        return !!this.view.team && seat === partnerOf(this.view.you);
    }

    mateTag(seat) {
        return this.isMate(seat) ? '<span class="mate">味方</span>' : '';
    }

    // チーム戦の点。自分のチームを先に [味方, 相手]
    teamScores(scores) {
        const totals = teamTotals(scores);
        const mine = this.view.you % 2;
        return [totals[mine], totals[1 - mine]];
    }

    showTeams(el, scores) {
        el.hidden = !this.view.team;
        if (!this.view.team) return;
        const [ours, theirs] = this.teamScores(scores);
        el.innerHTML = `<span class="ours">味方<b>${ours}</b></span><span>相手<b>${theirs}</b></span>`;
    }

    renderSeats() {
        const d = this.display;
        const n = d.players.length;
        const you = this.view.you;
        const others = Array.from({ length: n - 1 }, (_, i) => d.players[(you + 1 + i) % n]);
        $('#seats').innerHTML = others.map(p => {
            const active = d.phase === 'play' && d.turn === p.id;
            return `<div class="seat ${active ? 'active' : ''} ${p.out ? 'out' : ''} ${this.isMate(p.id) ? 'partner' : ''}" data-seat="${p.id}">
                <div class="s-line">${this.mateTag(p.id)}<span class="s-name">${escapeHtml(p.name)}</span><span class="s-score">${p.score}点</span></div>
                <div class="s-line">${p.out ? '' : `<span class="s-count" title="手札">${p.count}</span>`}${this.badgeHtml(p.title, n)}${this.statusHtml(p)}</div>
            </div>`;
        }).join('');
    }

    renderField() {
        const d = this.display;
        const flags = [];
        if (this.view.team) {
            const [ours, theirs] = this.teamScores(d.players.map(p => p.score));
            flags.push(`<span class="flag team">味方 ${ours}点・相手 ${theirs}点</span>`);
        }
        if (d.revolution) flags.push('<span class="flag rev">革命中</span>');
        if (d.jback) flags.push('<span class="flag jb">11バック</span>');
        if (d.revolution !== d.jback) flags.push('<span class="flag dir">3 が強い</span>');
        if (d.reverse) flags.push('<span class="flag dir">逆回り</span>');
        if (d.lock) flags.push(`<span class="flag bind">縛り${[...new Set(d.lock)].map(s => suitIcon(s)).join('')}</span>`);
        $('#flags').innerHTML = flags.join('');
        const field = $('#field');
        field.className = `field ${d.field && d.field.cards.length > 5 ? 'many' : ''}`;
        field.innerHTML = d.field ? d.field.cards.map(c => cardHtml(c)).join('') : '';
        let note = '';
        if (d.field) note = `<b>${escapeHtml(this.nameOf(d.field.seat))}</b>：${shapeText(d.field)}`;
        else if (d.phase === 'play' && d.turn !== null) note = d.turn === this.view.you ? 'あなたから始めます' : `<b>${escapeHtml(this.nameOf(d.turn))}</b>から始めます`;
        else if (d.phase === 'exchange') note = '札を交換しています';
        $('#field-note').innerHTML = note;
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = (d.phase === 'play' && d.turn === me.id) || this.canGive() || this.canPick();
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${this.badgeHtml(me.title, d.players.length)}${this.statusHtml(me)}
            <span class="s-score">${me.score}点</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canPlay();
        const giving = this.canGive() || this.canPick();
        const usable = playing ? this.usableWith(this.picked) : null;
        const hand = d.hand;
        // 7枚までの段に、同じくらいの枚数ずつ並べる
        const rows = Math.max(1, Math.ceil(hand.length / 7));
        const per = Math.ceil(hand.length / rows);
        const cardOf = (card) => {
            const cls = [
                usable && !usable.has(card) ? 'disabled' : '',
                this.picked.includes(card) ? 'picked' : '',
                (d.received ?? []).includes(card) ? 'received' : ''
            ].join(' ');
            return cardHtml(card, { cls, attrs: playing || giving ? 'role="button"' : '' });
        };
        $('#hand').className = `hand ${playing || giving ? 'playable' : ''}`;
        $('#hand').innerHTML = Array.from({ length: rows }, (_, r) =>
            `<div class="hand-row">${hand.slice(r * per, (r + 1) * per).map(cardOf).join('')}</div>`).join('');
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
        if (this.view) this.recap.update({ lines: this.view.logs, total: this.view.logCount, names: this.view.players.map(p => p.name), you: this.view.you, myTurn: this.canPlay() });
        if (this.renderEndActions()) return;
        const view = this.view;
        const d = this.display;
        if (!view || !d) return;
        let html = '';
        const label = (text, cls = '') => `<span class="act-label ${cls}">${text}</span>`;
        if (this.canGive()) {
            const { count, other } = view.give;
            html = `${label(`${escapeHtml(this.nameOf(other))}へ渡す札を選ぶ<b class="count">${this.picked.length}/${count}</b>`)}
                <div class="act-buttons"><button class="btn primary" data-act="give" ${this.picked.length === count ? '' : 'disabled'}>渡す</button></div>`;
        } else if (this.canPick()) {
            const { type, to } = view.pending;
            const count = this.pickMax();
            const text = type === 'give7' ? `7渡し：${escapeHtml(this.nameOf(to))}へ渡す札を選ぶ` : '10捨て：捨てる札を選ぶ';
            html = `${label(`${text}<b class="count">${this.picked.length}/${count}</b>`)}
                <div class="act-buttons"><button class="btn primary" data-act="pick" ${this.picked.length === count ? '' : 'disabled'}>${type === 'give7' ? '渡す' : '捨てる'}</button></div>`;
        } else if (this.mustPass()) {
            html = `${label('出せる札がないので、パスします', 'muted')}<div class="act-buttons">
                <button class="btn secondary" data-act="pass">パス</button></div>`;
        } else if (!this.controller?.isOnline && d.phase === 'play' && d.players[view.you].out) {
            // 再生の途中でも、ボタンを出したままにする
            html = `${label(d.players[view.you].fallen ? '都落ちしました' : 'あがりました', 'muted')}<div class="act-buttons">
                <button class="btn primary" data-act="skip">結果まで進む</button></div>`;
        } else if (this.canPlay()) {
            const ctx = this.context();
            let text;
            let cls = 'muted';
            let ok = false;
            if (this.picked.length === 0) {
                text = view.field ? '出す札を選ぶ（何枚でも）' : '好きな札から始められます';
            } else {
                const play = analyzePlay(this.picked, ctx.reversed);
                const why = whyNot(play, ctx);
                ok = !why;
                text = ok ? shapeText(play) : why;
                cls = ok ? '' : 'warn';
                if (ok && this.picked.length === view.hand.length && isBannedFinish(this.picked, view.rules, ctx.reversed)) {
                    text = '出すと禁止上がりの反則で最下位';
                    cls = 'warn';
                }
            }
            html = `${label(text, cls)}<div class="act-buttons">
                <button class="btn secondary" data-act="pass" ${view.field ? '' : 'disabled'}>パス</button>
                <button class="btn primary" data-act="play" ${ok ? '' : 'disabled'}>出す</button></div>`;
        } else if (this.idle() && view.phase === 'exchange') {
            html = label(view.give?.role === 'poor' ? `${escapeHtml(this.nameOf(view.give.other))}が、渡す札を選んでいます` : 'ほかの人が札を交換しています', 'muted');
        } else if (this.idle() && view.phase === 'play' && view.turn !== null) {
            const me = view.players[view.you];
            html = label(me.out ? (me.fallen ? '都落ちしました。終わるまで待ちます' : 'あがりました。終わるまで待ちます') : `${escapeHtml(view.players[view.turn].name)}の番`, 'muted');
        }
        // 同じ中身は作り直さない（押している途中のボタンが入れ替わらないように）
        if (this.actionsHtml !== html) {
            this.actionsHtml = html;
            $('#actions').innerHTML = html;
        }
        this.markHint();
    }

    // ---- ダイアログ ----

    showLog() {
        const logs = this.view?.logs ?? [];
        $('#log').innerHTML = logs.map(text => `<li class="${/^第\d+ラウンド$/.test(text) ? 'head' : ''}">${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    showRoundResult(event) {
        const players = this.view.players;
        const n = players.length;
        const you = this.view.you;
        $('#round-title').textContent = `第${event.round}ラウンドの結果`;
        $('#round-list').innerHTML = event.ranking.map((seat, place) => `<li class="${seat === you ? 'mine' : ''}">
            ${this.badgeHtml(place, n)}<span class="r-name">${escapeHtml(players[seat].name)}</span>${this.mateTag(seat)}${event.fallen === seat ? '<span class="r-tag">都落ち</span>' : ''}${event.fouled?.includes(seat) ? '<span class="r-tag">反則</span>' : ''}
            <span class="r-plus">+${event.added[seat]}</span>
            <b class="r-score">${event.scores[seat]}</b></li>`).join('');
        this.showTeams($('#round-teams'), event.scores);
        const top = players[event.ranking[0]].name;
        const bottom = players[event.ranking.at(-1)].name;
        $('#round-note').textContent = `次のラウンドは、${bottom}が強い2枚を${top}へ渡し、${top}が好きな2枚を返します`;
        $('#round-result').showModal();
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || !(view.phase === 'end')) return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult({ scores, winners }) {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        this.recordLocalResult(this.view);
        if ($('#result').open) return;
        const players = this.view.players;
        const n = players.length;
        const you = this.view.you;
        const youWon = winners.includes(you);
        let title = youWon ? (winners.length > 1 ? (winners.length === players.length ? '引き分け' : '同点で勝ち') : 'あなたの勝ち') : `${winners.map(id => players[id].name).join('と')}の勝ち`;
        if (this.view.team && you !== null && winners.length < players.length) title = youWon ? 'あなたのチームの勝ち' : '相手のチームの勝ち';
        $('#result-title').textContent = title;
        this.showTeams($('#result-teams'), scores);
        const order = [...players.keys()].sort((a, b) => scores[b] - scores[a]);
        // 階級は最後のラウンドのもの。名前の下に、ラウンドごとの階級を並べる
        const ranking = this.view.ranking ?? [];
        const history = this.view.history ?? [];
        const titles = titlesFor(n);
        const last = history.at(-1);
        const rounds = seat => (history.length ? `<small class="r-rounds">${history.map(h => titles[h.ranking.indexOf(seat)]).join('→')}</small>` : '');
        $('#result-list').innerHTML = order.map(seat => `<li class="${winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            ${this.badgeHtml(ranking.indexOf(seat), n)}<span class="r-name">${escapeHtml(players[seat].name)}${rounds(seat)}</span>${this.mateTag(seat)}
            ${last ? `<span class="r-plus">+${last.added[seat]}</span>` : ''}<b class="r-score">${scores[seat]}</b></li>`).join('');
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
