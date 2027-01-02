/**
 * 画面（タイトル・ゲーム・結果・遊び方）。ビューだけを見て描き、操作は controller.send() に送る
 */

import { ANIMALS, COPIES, MIN_PLAYERS, MAX_PLAYERS, STEP, total, setsOf } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { animalSvg } from './art.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'animal-auction.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    return {
        count: Number.isInteger(saved.count) && saved.count >= MIN_PLAYERS && saved.count <= MAX_PLAYERS ? saved.count : 4,
        level: normalizeLevel(saved.level)
    };
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.mode = null;       // 'trade'（相手を選ぶ）/ 'money'（伏せる札を選ぶ）
        this.choice = null;     // 持ちかけの相手と動物
        this.picked = new Set(); // 選んだお金の札（手元の並びの番号）
        this.amount = 0;
        this.online = new NetplayLobby({
            title: 'どうぶつ市',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1000,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [cpuLevelSetting()],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => this.fail(message),
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        this.bindStatic();
        this.renderTitleArt();
    }

    fail(message) {
        music.play('error');
        this.toast(message);
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.stopGame();
        $('#screen-game').hidden = true;
        $('#screen-title').hidden = false;
        $('#resume').hidden = !peekSavedGame();
        $('#start').className = $('#resume').hidden ? 'btn primary' : 'btn secondary';
        $('#online-button').hidden = !this.online.available;
        this.renderSetup();
    }

    startGame(setup) {
        let controller;
        try {
            controller = new LocalGameController(setup, { onUpdate: () => this.onUpdate(), onError: (message) => this.fail(message) });
        } catch (error) {
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
    }

    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        else document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.resetChoice();
        this.seen = null;
        this.hint = null;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.onUpdate();
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        return this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: {}, level });
    }

    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = loadSettings(START_KEY);
        try {
            return this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        this.view = null;
        clearTimeout(this.toastTimer);
        $('#toast').classList.remove('show');
        for (const id of ['#result', '#log']) if ($(id).open) $(id).close();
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
            return this.online.rematch();
        });
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') return;
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });
        $('#hint').addEventListener('click', () => this.showHint());
        $('#open-log').addEventListener('click', () => this.showLog());
        const onClick = (event) => {
            const button = event.target.closest('button[data-act]');
            if (button && !button.disabled) this.act(button.dataset.act, Number(button.dataset.value));
        };
        $('#actions').addEventListener('click', onClick);
        $('#me').addEventListener('click', onClick);
        document.addEventListener('contextmenu', event => { if (!event.target.closest('input, textarea')) event.preventDefault(); });
    }

    changeSetting(change) {
        const next = { ...this.settings, ...change };
        next.count = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, next.count));
        this.settings = next;
        saveJson(SETTINGS_KEY, next);
        this.renderSetup();
    }

    renderSetup() {
        $('#count-value').textContent = `${this.settings.count}人`;
        $('#count-down').disabled = this.settings.count <= MIN_PLAYERS;
        $('#count-up').disabled = this.settings.count >= MAX_PLAYERS;
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) =>
            `<button type="button" data-level="${key}" role="radio" aria-checked="${key === this.settings.level}">${label}</button>`).join('');
    }

    renderTitleArt() {
        $('#title-art').innerHTML = [6, 1, 7, 2, 4].map(kind => animalSvg(kind)).join('');
    }

    // ---- 操作 ----

    resetChoice() {
        this.mode = null;
        this.choice = null;
        this.picked = new Set();
    }

    myTurn() {
        const view = this.view;
        return Boolean(view) && view.you !== null && view.actor === view.you;
    }

    money() {
        const view = this.view;
        return view.you === null ? [] : view.players[view.you].money;
    }

    pickedCards() {
        return this.money().filter((_, i) => this.picked.has(i));
    }

    send(command) {
        this.resetChoice();
        this.hint = null;
        this.controller?.send(command);
        // オンラインは返事まで描き直されないので、選びかけの表示をここで片付ける
        if (this.view) {
            this.renderMe();
            this.renderActions();
        }
    }

    act(act, value) {
        if (act === 'result') return $('#result').showModal();
        if (act === 'again') return $('#again').click();
        if (!this.myTurn()) return undefined;
        const view = this.view;
        switch (act) {
        case 'auction':
        case 'pass':
        case 'sell':
        case 'keep':
        case 'accept':
            return this.send({ type: act });
        case 'bid':
            return this.send({ type: 'bid', amount: this.amount });
        case 'amount': {
            const { min, max } = view.options.range;
            this.amount = Math.min(max, Math.max(min, this.amount + value));
            break;
        }
        case 'trade':
            this.mode = 'trade';
            break;
        case 'choose':
            this.choice = view.options.trades[value];
            this.mode = 'money';
            break;
        case 'counter':
            this.mode = 'money';
            break;
        case 'back':
            this.resetChoice();
            break;
        case 'money':
            if (this.mode !== 'money') return undefined;
            if (!this.picked.delete(value)) this.picked.add(value);
            music.play('select');
            break;
        case 'put':
            if (this.mode !== 'money') return undefined;
            return this.send(view.phase === 'answer'
                ? { type: 'counter', money: this.pickedCards() }
                : { type: 'trade', target: this.choice.target, animal: this.choice.animal, money: this.pickedCards() });
        default:
            return undefined;
        }
        this.renderMe();
        return this.renderActions();
    }

    showHint() {
        if (this.controller?.isOnline || !this.myTurn()) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.resetChoice();
        this.hint = command;
        if (command.money) {
            // おすすめの札を選んだ形にする
            const money = this.money();
            for (const value of command.money) this.picked.add(money.findIndex((v, i) => v === value && !this.picked.has(i)));
            this.mode = 'money';
            if (command.type === 'trade') this.choice = { target: command.target, animal: command.animal };
        }
        if (command.type === 'bid') this.amount = command.amount;
        this.renderMe();
        this.renderActions();
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const before = this.view;
        this.view = view;
        const turnKey = `${view.phase}:${view.actor}:${view.lot?.high}:${view.deckLeft}:${view.lastSale?.seq}:${view.lastTrade?.seq}`;
        if (turnKey !== this.turnKey || !before) {
            this.turnKey = turnKey;
            this.resetChoice();
            this.hint = null;
            this.amount = view.options?.range?.min ?? 0;
        }
        this.announce(view);
        this.recordLocalResult(view);
        this.render();
        if ($('#log').open) this.renderLog();
        if (view.phase === 'end' && !$('#result').open && this.shownResult !== this.controller) this.showResult();
        if (view.phase !== 'end') {
            this.shownResult = null;
            if ($('#result').open) $('#result').close();
        }
    }

    // せりと持ちかけの結果を知らせる
    announce(view) {
        const seen = { sale: view.lastSale?.seq ?? 0, trade: view.lastTrade?.seq ?? 0, actor: view.actor };
        const before = this.seen;
        this.seen = seen;
        if (!before) return;
        if (seen.trade > before.trade) {
            const won = view.lastTrade.winner === view.you;
            const party = view.you === view.lastTrade.from || view.you === view.lastTrade.to;
            music.play(party ? (won ? 'gain' : 'error') : 'notify');
            this.toast(this.tradeText(view.lastTrade));
        } else if (seen.sale > before.sale) {
            music.play(view.lastSale.taker === view.you ? 'gain' : 'notify');
            this.toast(this.saleText(view.lastSale));
        } else if (seen.actor === view.you && before.actor !== view.you) music.play('turn');
    }

    name(seat) {
        return this.view.players[seat].name;
    }

    saleText(sale) {
        const animal = ANIMALS[sale.animal].name;
        if (sale.price === 0) return `値がつかず、${this.name(sale.seller)}が${animal}を受け取りました`;
        if (sale.kept) return `${this.name(sale.seller)}が${sale.price}払い、${animal}を自分のものに`;
        return `${this.name(sale.taker)}が${sale.price}で${animal}を買いました`;
    }

    tradeText(trade) {
        return `${this.name(trade.winner)}が${ANIMALS[trade.animal].name}を${trade.count}枚もらいました`;
    }

    // ---- 描く ----

    render() {
        const view = this.view;
        $('#phase-info').innerHTML = view.phase === 'end' ? '結果' : `山札<b>${view.deckLeft}</b>`;
        this.renderPlayers();
        this.renderTable();
        this.renderMe();
        this.renderActions();
    }

    chips(animals) {
        const chips = animals.map((n, kind) => (n === 0 ? '' : `<span class="chip ${n === COPIES ? 'set' : ''}">${animalSvg(kind, 'mini')}<b>${n === COPIES ? '✓' : n}</b></span>`)).join('');
        return chips || '<span class="empty">まだいません</span>';
    }

    renderPlayers() {
        const view = this.view;
        $('#players').innerHTML = view.players.filter(p => p.id !== view.you).map(p => {
            const out = view.lot && p.id !== view.turn && !view.lot.active.includes(p.id);
            return `<div class="player ${view.actor === p.id ? 'active' : ''} ${out ? 'out' : ''}">
                <div class="p-head"><span class="p-name">${escapeHtml(p.name)}</span><span class="p-money">札${p.moneyCards}枚</span><span class="p-score">${p.score}点</span></div>
                <div class="chips">${this.chips(p.animals)}</div>
            </div>`;
        }).join('');
    }

    renderTable() {
        const view = this.view;
        const el = $('#table');
        const card = (kind, note) => `<div class="animal">${animalSvg(kind)}<b>${ANIMALS[kind].name}</b><span>${note}</span></div>`;
        if (view.lot) {
            const { animal, high, leader } = view.lot;
            el.innerHTML = `${card(animal, `${ANIMALS[animal].points}点`)}<div class="info">
                <p>${escapeHtml(this.name(view.turn))}のせり</p>
                <p class="price">${leader === null ? '入札なし' : `<b>${high}</b>${escapeHtml(this.name(leader))}`}</p></div>`;
            return;
        }
        if (view.trade) {
            const { from, to, animal, cards, offer } = view.trade;
            el.innerHTML = `${card(animal, `${ANIMALS[animal].points}点`)}<div class="info">
                <p><b>${escapeHtml(this.name(from))}</b> が <b>${escapeHtml(this.name(to))}</b> に持ちかけ</p>
                <p class="price">伏せた札 ${cards}枚</p>${offer ? `<p>中身の合計 ${total(offer)}</p>` : ''}</div>`;
            return;
        }
        const trade = view.lastTrade;
        const sale = view.lastSale;
        const last = (trade?.seq ?? 0) > (sale?.seq ?? 0) ? trade : sale;
        if (!last) {
            el.innerHTML = '<div class="info"><p>せりか持ちかけで、動物を4枚そろえます</p></div>';
            return;
        }
        let text = last === sale ? this.saleText(sale) : this.tradeText(trade);
        // お金の額は、当事者のビューにだけ入っている
        if (last === trade && trade.offer) {
            text += `（${this.name(trade.from)} ${total(trade.offer)}${trade.counter ? `、${this.name(trade.to)} ${total(trade.counter)}` : ''}）`;
        }
        el.innerHTML = `${card(last.animal, `${ANIMALS[last.animal].points}点`)}<div class="info"><p class="muted">直前の結果</p><p>${escapeHtml(text)}</p></div>`;
    }

    renderMe() {
        const view = this.view;
        const el = $('#me');
        if (view.you === null) {
            el.innerHTML = '<p class="muted">観戦中</p>';
            return;
        }
        const me = view.players[view.you];
        const choosing = this.mode === 'money';
        const scrolled = el.querySelector('.wallet')?.scrollTop ?? 0;
        el.className = `me ${this.myTurn() ? 'active' : ''}`;
        el.innerHTML = `<div class="p-head"><span class="p-name">${escapeHtml(me.name)}</span><span class="p-money">所持金 ${total(me.money)}</span><span class="p-score">${me.score}点・${setsOf(me.animals).length}組</span></div>
            <div class="chips">${this.chips(me.animals)}</div>
            <div class="wallet ${choosing ? 'choosing' : ''}">${me.money.map((value, i) =>
                `<button type="button" class="note v${value} ${this.picked.has(i) ? 'picked' : ''}" data-act="money" data-value="${i}" ${choosing ? `aria-pressed="${this.picked.has(i)}"` : 'tabindex="-1"'}>${value}</button>`).join('')}</div>`;
        // 札を選ぶたびに描き直すので、送った位置を保つ
        el.querySelector('.wallet').scrollTop = scrolled;
    }

    renderActions() {
        const view = this.view;
        const el = $('#actions');
        $('#hint').hidden = Boolean(this.controller?.isOnline);
        $('#hint').disabled = !this.myTurn();
        const button = (act, label, cls = 'primary', value = '') => {
            const best = this.hint && (this.hint.type === act || (act === 'put' && this.hint.money)) ? 'recommended' : '';
            return `<button type="button" class="btn ${cls} ${best}" data-act="${act}" data-value="${value}">${label}</button>`;
        };
        if (view.phase === 'end') {
            el.innerHTML = `${button('result', '結果', 'secondary')}${view.you === null ? '' : button('again', 'もう一度')}`;
            return;
        }
        if (!this.myTurn()) {
            el.innerHTML = `<span class="label muted">${escapeHtml(this.name(view.actor))}の番</span>`;
            return;
        }
        if (this.mode === 'money') {
            const sum = total(this.pickedCards());
            const to = view.phase === 'answer' ? view.trade.from : this.choice.target;
            el.innerHTML = `<span class="label">${escapeHtml(this.name(to))}へ伏せる札を選ぶ：<b>${sum}</b></span>${button('back', 'やめる', 'secondary')}${button('put', `${this.picked.size}枚を伏せる`)}`;
            return;
        }
        if (this.mode === 'trade') {
            el.innerHTML = `<div class="trades">${view.options.trades.map((o, i) =>
                `<button type="button" class="trade-pick" data-act="choose" data-value="${i}">${animalSvg(o.animal, 'mini')}<span>${escapeHtml(this.name(o.target))}</span></button>`).join('')}</div>${button('back', 'やめる', 'secondary')}`;
            return;
        }
        if (view.phase === 'turn') {
            const { auction, trades } = view.options;
            el.innerHTML = `<span class="label">あなたの番</span>${auction ? button('auction', 'せりを開く') : ''}${trades.length ? button('trade', '持ちかける', auction ? 'secondary' : 'primary') : ''}`;
        } else if (view.phase === 'bid') {
            const range = view.options.range;
            el.innerHTML = range
                ? `${button('pass', '降りる', 'secondary')}<div class="stepper">
                    <button type="button" class="step-btn" data-act="amount" data-value="${-STEP * 5}" aria-label="50下げる">−50</button>
                    <button type="button" class="step-btn" data-act="amount" data-value="${-STEP}" aria-label="10下げる">−</button>
                    <b class="amount">${this.amount}</b>
                    <button type="button" class="step-btn" data-act="amount" data-value="${STEP}" aria-label="10上げる">＋</button>
                    <button type="button" class="step-btn" data-act="amount" data-value="${STEP * 5}" aria-label="50上げる">+50</button>
                  </div>${button('bid', '値をつける')}`
                : `<span class="label muted">お金が足りません</span>${button('pass', '降りる', 'secondary')}`;
        } else if (view.phase === 'decide') {
            const { high, leader } = view.lot;
            el.innerHTML = `${button('sell', `渡して${high}もらう`)}${view.options.keep ? button('keep', `${high}払って自分に`, 'secondary') : ''}<span class="label muted">${escapeHtml(this.name(leader))}が${high}</span>`;
        } else if (view.phase === 'answer') {
            el.innerHTML = `${button('accept', '受け入れる', 'secondary')}${button('counter', '伏せて比べる')}`;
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
        $('#log-list').innerHTML = (this.view?.logs ?? []).map(text => `<li>${escapeHtml(text)}</li>`).join('');
    }

    // ---- 結果 ----

    // ローカル対戦の結果を記録する。オンライン対戦はサーバーが記録する
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult() {
        this.shownResult = this.controller;
        const view = this.view;
        const ranked = [...view.players].sort((a, b) => b.score - a.score);
        const won = view.winners.includes(view.you);
        $('#result-title').textContent = won ? (view.winners.length > 1 ? (view.winners.length === view.players.length ? '引き分け' : '同点で勝ち') : 'あなたの勝ち') : `${view.winners.map(s => this.name(s)).join('と')}の勝ち`;
        $('#result-list').innerHTML = ranked.map(p => `<li class="${view.winners.includes(p.id) ? 'winner' : ''}">
            <span class="r-name">${escapeHtml(p.name)}</span><b class="r-score">${p.score}点</b>
            <span class="chips">${this.chips(p.animals)}</span></li>`).join('');
        // 観戦者は再戦を始められず、勝ち負けもない
        $('#again').hidden = view.you === null;
        music.play(view.you === null ? 'notify' : won ? 'win' : 'lose');
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
    }
}
