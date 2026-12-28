/**
 * 画面（タイトル・ゲーム・回の結果・記録・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import { CARDS, ARTISTS, TYPES, END_COUNT, ROUNDS, MIN_PLAYERS, MAX_PLAYERS } from './cards.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';

// 自分の操作の効果音（買ったときは、出来事から pay にする）
const COMMAND_SOUNDS = { play: 'place', second: 'place', bid: 'place', price: 'place', buy: 'pay', pass: 'cancel' };
import { symbolsSvg, cardHtml, artistMark, typeIcon } from './art.js';
import { helpHtml, titleArtHtml } from './help.js';
import * as Motion from './motion/motion.js';
import { RoundRecap } from './round-recap.js';
import { measure, animate } from './animator.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'modern-art.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const DIALOG_DELAY_MS = 250;   // 動き終わってから、結果を出すまでの間
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
export const COLORS = ['#e05d4f', '#4f8fe0', '#59b36b', '#d9a43a', '#a46fd6'];

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const artistOf = (card) => CARDS[card].artist;
const sortHand = (hand) => [...hand].sort((a, b) => CARDS[a].artist - CARDS[b].artist || a - b);

const SWITCH_GUARD_MS = 450; // 「出す」などの二度押しで、同じ所に出る次のボタンを押さないように待つ

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { count: [3, 4, 5].includes(saved.count) ? saved.count : 4, level: saved.level === undefined ? 'normal' : normalizeLevel(saved.level) };
    } catch {
        return { count: 4, level: 'normal' };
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
        this.selected = null;        // 手札で選んだカード
        this.amount = 0;             // 付ける値
        this.amountKey = null;       // 値を初めに合わせた競り（変わったら合わせ直す）
        this.seenCommands = 0;
        this.shownRounds = 0;
        this.resultShown = false;
        this.actionKey = '';         // 操作の欄に並んでいるボタン（変わったら、少しの間は指で押せない）
        this.actionGuardUntil = 0;
        this.animSeq = 0;            // ここまでのできごとは動かし済み
        this.cancelDialog = null;    // 動き終わってから出す結果のダイアログの予約を取り消す関数
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'モダンアート',
            game: 'modern-art',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [cpuLevelSetting()],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.render(),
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
        $('#title-art').innerHTML = titleArtHtml();
        $('#help-body').innerHTML = helpHtml();
        this.bindStatic();
        this.recap = new RoundRecap({ key: 'modern-art.recap', anchor: () => $('#players'), dialog: $('#log'), open: () => $('#open-log').click() });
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
                onError: (message) => {
                    music.play('error');
                    this.toast(message);
                }
            });
        } catch (error) {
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
        this.view = null;
        this.selected = null;
        this.amountKey = null;
        this.shownRounds = this.controller.getView().history.length;
        this.resultShown = false;
        this.roundPending = false;
        this.animSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false },
            ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true, cpuLevel: level }))];
        this.startGame({ players, options: {} });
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
        this.cancelDialog?.();
        this.cancelDialog = null;
        this.roundPending = false;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    send(command) {
        if (!this.controller || this.roundPending) return false;
        this.sending = command;
        let ok;
        try {
            ok = this.controller.send(command);
        } finally {
            this.sending = null;
        }
        if (ok) this.selected = null;
        return ok;
    }

    bindStatic() {
        $('#player-count').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-count]');
            if (!button) return;
            this.settings.count = Number(button.dataset.count);
            saveSettings(this.settings);
            this.renderSetup();
        });
        $('#cpu-level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-level]');
            if (!button) return;
            this.settings.level = button.dataset.level;
            saveSettings(this.settings);
            this.renderSetup();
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
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#again').addEventListener('click', () => {
            if (!this.controller?.isOnline) return this.playAgain();
            $('#result').close();
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => this.showLog());
        $('#hand').addEventListener('click', (event) => {
            const el = event.target.closest('[data-card]');
            if (el) this.pressCard(Number(el.dataset.card));
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            // 値の上げ下げは続けて押せる。キーボード（detail が 0）は、二度押しにならないので待たせない
            if (button.dataset.act !== 'step' && event.detail > 0 && performance.now() < this.actionGuardUntil) return;
            this.act(button.dataset.act, button.dataset);
        });
        $('#hint').addEventListener('click', () => this.showHint());
        // 回の結果を見ている間は CPU を待たせ、閉じたら続ける。最後の回なら、続けて終わりの結果を出す
        $('#round').addEventListener('close', () => {
            this.controller?.setHold?.(false);
            if (this.view?.phase === 'end') this.showResult();
        });
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });
    }

    renderSetup() {
        document.querySelectorAll('#player-count button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === this.settings.count)));
        document.querySelectorAll('#cpu-level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
    }

    // ---- 操作 ----

    myAct(view = this.view) {
        return view && view.actors.includes(view.you);
    }

    // 手札で選べるカード
    selectable(view) {
        if (!this.myAct(view)) return [];
        const hand = view.players[view.you].hand;
        if (view.phase === 'play') return hand;
        if (view.phase === 'double') {
            const first = view.lot.cards[0];
            return hand.filter(c => artistOf(c) === artistOf(first) && CARDS[c].type !== 'double');
        }
        return [];
    }

    pressCard(cardId) {
        const view = this.view;
        if (!view) return;
        if (!this.selectable(view).includes(cardId)) {
            const card = CARDS[cardId];
            this.toast(`${ARTISTS[card.artist].name}・${TYPES[card.type].name}：${TYPES[card.type].text}`);
            return;
        }
        music.play(this.selected === cardId ? 'cancel' : 'select');
        this.selected = this.selected === cardId ? null : cardId;
        this.render();
    }

    act(action, data) {
        const view = this.view;
        if (action === 'result') return this.showResult();
        if (action === 'again') return $('#again').click(); // 結果の窓の「もう一度」と同じ
        switch (action) {
            case 'play': if (this.selected !== null) this.send({ type: 'play', card: this.selected }); break;
            case 'second': if (this.selected !== null) this.send({ type: 'second', card: this.selected }); break;
            case 'no-second': this.send({ type: 'second', card: null }); break;
            case 'step': {
                const { min, max } = this.amountRange(view);
                this.amount = Math.min(max, Math.max(min, this.amount + Number(data.d)));
                music.play('select');
                this.renderActions(view);
                break;
            }
            case 'bid': this.send({ type: 'bid', amount: this.amount }); break;
            case 'pass': this.send({ type: 'pass' }); break;
            case 'price': this.send({ type: 'price', amount: this.amount }); break;
            case 'buy': this.send({ type: 'buy' }); break;
        }
    }

    // 付けられる値の範囲
    amountRange(view) {
        const money = view.players[view.you].money;
        const a = view.auction;
        if (!a) return { min: 0, max: 0 };
        if (a.type === 'sealed') return { min: 0, max: money };
        if (a.type === 'fixed') return { min: money > 0 ? 1 : 0, max: money };
        return { min: Math.min(money, a.high + 1), max: money };
    }

    // ---- 描画 ----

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
        const prev = this.view;
        const view = this.controller.getView();
        // 新しいできごとがあれば、描き直す前に位置を測り、描いたあとで動かす
        const fresh = view.events.filter(e => e.seq > this.animSeq);
        if (fresh.length) this.animSeq = fresh.at(-1).seq;
        const before = fresh.length ? measure() : null;
        this.view = view;
        this.playSound(prev, view);
        if (this.selected !== null && !this.selectable(view).includes(this.selected)) this.selected = null;
        // 競りが変わったら、付ける値を合わせ直す
        const key = view.auction ? `${view.lot.cards.join(',')}:${view.auction.type}:${view.auction.high}:${view.auction.price}` : null;
        if (key !== this.amountKey) {
            this.amountKey = key;
            if (view.auction) {
                const { min, max } = this.amountRange(view);
                const suggest = view.auction.type === 'fixed' ? 20 : view.auction.type === 'sealed' ? 10 : view.auction.high + 1;
                this.amount = Math.min(max, Math.max(min, suggest));
            }
        }
        this.renderStatus(view);
        this.renderMarket(view);
        this.renderPlayers(view);
        this.renderStage(view);
        this.renderHand(view);
        this.renderActions(view);
        animate(before, view, fresh);
        this.recap.update({ lines: view.logs, total: view.logCount, names: view.players.map(p => p.name), you: view.you, myTurn: this.myAct(view) && !this.roundPending });
        if ($('#log').open) this.renderLog();
        this.checkRound(view);
    }

    // 1つの更新に1つの音。自分の操作は結果の音、ほかの人の手は notify、自分が操作する番になったら turn
    playSound(prev, view) {
        const last = view.events.at(-1)?.seq ?? 0;
        if (!prev || this.soundController !== this.controller) {
            this.soundController = this.controller;
            this.soundSeq = last;
            return;
        }
        const fresh = view.events.filter(e => e.seq > this.soundSeq);
        this.soundSeq = last;
        if (fresh.some(e => e.type === 'end')) return music.play(view.winners.includes(view.you) ? 'win' : 'lose');
        if (fresh.some(e => e.type === 'round')) return music.play('notify');
        const sold = fresh.find(e => e.type === 'sold');
        if (sold?.taker === view.you && sold.price > 0) return music.play('pay');
        if (sold?.seller === view.you && sold.taker !== view.you && sold.price > 0) return music.play('gain');
        if (this.sending) return music.play(COMMAND_SOUNDS[this.sending.type] ?? 'place');
        if (this.myAct(view) && !this.myAct(prev)) return music.play('turn');
        if (fresh.length > 0 || prev.actors.join() !== view.actors.join()) music.play('notify');
    }

    // ---- ヒント ----

    showHint() {
        const view = this.view;
        if (!this.myAct(view)) return;
        if (this.controller?.isOnline) return;
        const command = suggest(this.controller.game, view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        if (command.type === 'play' || (command.type === 'second' && command.card !== null)) this.selected = command.card;
        if (command.amount !== undefined) this.amount = command.amount;
        this.render();
    }

    // おすすめの手のカードと操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint(view) {
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !this.myAct(view);
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        if (!this.hint || this.controller?.isOnline || this.hint.at !== this.controller?.game.commands.length || !this.myAct(view)) {
            this.hint = null;
            return;
        }
        const c = this.hint.command;
        const act = c.type === 'second' && c.card === null ? 'no-second' : c.type;
        $(`#actions [data-act="${act}"]`)?.classList.add('recommended');
        if (c.card !== undefined && c.card !== null) $(`#hand [data-card="${c.card}"]`)?.classList.add('recommended');
    }

    // 回が終わったら結果を出す（CPU は閉じるまで待つ）
    checkRound(view) {
        if (view.history.length > this.shownRounds) {
            this.shownRounds = view.history.length;
            this.controller.setHold?.(true); // 結果を出すまでの間も、CPU は待たせる
            this.roundPending = true; // ラウンドが終わって、結果の窓が出るまで（次の回の操作を受け付けない）
            this.showAfterMotion(() => this.showRound(view, view.history.at(-1)));
            return;
        }
        if (view.phase === 'end') this.recordLocalResult(view.winners);
        if (view.phase === 'end' && !$('#round').open && !this.resultShown && !this.cancelDialog) this.showAfterMotion(() => this.showResult());
    }

    // 結果のダイアログは、カードの動きが終わってから出す（動きの途中で覆わない）
    showAfterMotion(show) {
        this.cancelDialog?.();
        this.cancelDialog = null;
        if (!Motion.enabled()) return show();
        this.cancelDialog = Motion.afterIdle(() => {
            this.cancelDialog = null;
            show();
        }, DIALOG_DELAY_MS);
    }

    statusText(view) {
        const name = (s) => (s === view.you ? escapeHtml(currentUser() || 'あなた') : escapeHtml(view.players[s].name));
        const a = view.auction;
        if (view.phase === 'end') return '<span class="who">終わり</span>';
        if (view.phase === 'play') return view.auctioneer === view.you ? '<span class="who me">あなたが出す番</span>' : `<span class="who">${name(view.auctioneer)}が出す番</span>`;
        if (view.phase === 'double') return view.lot.offer === view.you ? '<span class="who me">ダブル：2枚目を足すか</span>' : `<span class="who">ダブル：${name(view.lot.offer)}が考え中</span>`;
        const type = `<span class="tname">${typeIcon(a.type)}${TYPES[a.type].name}</span>`;
        if (a.type === 'sealed') return `${type}<span class="who${this.myAct(view) ? ' me' : ''}">${this.myAct(view) ? '値を握る' : '開くのを待っています'}</span>`;
        if (a.type === 'fixed' && a.price === null) return `${type}<span class="who">${name(view.lot.seller)}が値を決める</span>`;
        return `${type}<span class="who${a.turn === view.you ? ' me' : ''}">${a.turn === view.you ? 'あなたの番' : `${name(a.turn)}の番`}</span>`;
    }

    renderStatus(view) {
        $('#status').innerHTML = `<span class="round">第${Math.min(view.round, ROUNDS)}回</span>${this.statusText(view)}`;
    }

    renderMarket(view) {
        $('#market').innerHTML = ARTISTS.map((artist, i) => {
            const total = view.tokens.reduce((s, row) => s + row[i], 0);
            const pips = Array.from({ length: END_COUNT }, (_, k) => `<i class="${k < view.counts[i] ? 'on' : ''}"></i>`).join('');
            const tokens = view.tokens.map((row, r) => `<span class="${r + 1 === view.round ? 'now' : ''}">${row[i] || '·'}</span>`).join('');
            return `<div class="artist" style="--c:${artist.color};--d:${artist.deep}">
                <div class="a-head">${artistMark(i, 14)}<b>${artist.short}</b></div>
                <div class="pips">${pips}</div>
                <div class="tokens">${tokens}</div>
                <div class="a-total">${total}</div>
            </div>`;
        }).join('');
    }

    renderPlayers(view) {
        $('#players').style.setProperty('--n', view.players.length);
        $('#players').classList.toggle('n5', view.players.length >= 5);
        $('#players').innerHTML = view.players.map((p, i) => {
            const won = ARTISTS.map((artist, a) => {
                const n = p.won.filter(c => artistOf(c) === a).length;
                return n ? `<span class="w" style="--c:${artist.color}">${n}</span>` : '';
            }).join('');
            const acting = view.actors.includes(i);
            const sealed = view.auction?.type === 'sealed' && view.auction.sealedDone[i];
            const money = p.money === null ? '?' : p.money;
            return `<div class="pl${acting ? ' acting' : ''}${i === view.you ? ' me' : ''}" style="--c:${COLORS[i]}">
                <div class="pl-top"><span class="pl-name">${escapeHtml(p.name)}</span>${sealed ? '<span class="fist" title="握った">✓</span>' : ''}</div>
                <div class="pl-bottom"><b class="pl-money">${money}</b><span class="pl-hand">${p.handCount}枚</span><span class="pl-won">${won}</span></div>
            </div>`;
        }).join('');
    }

    renderStage(view) {
        const name = (s) => (s === view.you ? escapeHtml(currentUser() || 'あなた') : escapeHtml(view.players[s].name));
        let html = '';
        if (view.lot) {
            const a = view.auction;
            const lines = [];
            if (view.phase === 'double') lines.push(`${name(view.lot.first)}がダブルを出した。同じ画家の2枚目を足した人が売る`);
            if (a) {
                lines.push(TYPES[a.type].text);
                if (a.type === 'open' || a.type === 'once') {
                    lines.push(a.highBidder >= 0 ? `<b class="big">${a.high}</b>　${name(a.highBidder)}` : 'まだ値が付いていない');
                    const money = view.players[view.you].money;
                    if (this.myAct(view) && money <= a.high) lines.push(`所持金 ${money} では上げられません`);
                    if (a.passed.length) lines.push(`降りた：${a.passed.map(name).join('・')}`);
                }
                if (a.type === 'fixed' && a.price !== null) lines.push(`値 <b class="big">${a.price}</b>`);
                if (a.type === 'sealed' && a.mySealed !== null) lines.push(`あなたは ${a.mySealed || '入れない'} を握った`);
            }
            // 前の競りの結果は、次の絵が出たあとも1行残す
            const l = view.last;
            const prev = l ? `<p class="prev">前：${name(l.taker)}が${ARTISTS[artistOf(l.cards[0])].short}を${l.winner < 0 ? '無料でもらった' : ` ${l.price} で買った`}</p>` : '';
            html = `<div class="lot">${view.lot.cards.map(c => cardHtml(c, { cls: 'big' })).join('')}</div>
                <div class="lot-info"><div class="seller">売る人：${name(view.lot.seller)}</div>${lines.map(line => `<p>${line}</p>`).join('')}${prev}</div>`;
        } else if (view.last) {
            const l = view.last;
            let text;
            if (l.winner < 0) text = `${name(l.taker)}が無料でもらった`;
            else if (l.toBank) text = `${name(l.taker)}が <b class="big">${l.price}</b> で買った（銀行に払う）`;
            else text = `${name(l.taker)}が <b class="big">${l.price}</b> で買った（${name(l.seller)}に払う）`;
            const bids = l.bids ? `<p class="bids">${l.bids.map((b, s) => `${name(s)} ${b || '−'}`).join('・')}</p>` : '';
            html = `<div class="lot past">${l.cards.map(c => cardHtml(c, { cls: 'big' })).join('')}</div>
                <div class="lot-info"><div class="seller">前の競り（${TYPES[l.type].name}）</div><p>${text}</p>${bids}</div>`;
        } else {
            html = `<div class="lot-info empty"><p>第${Math.min(view.round, ROUNDS)}回</p></div>`;
        }
        $('#stage').innerHTML = html;
    }

    renderHand(view) {
        const me = view.players[view.you];
        const can = this.selectable(view);
        const hand = sortHand(me.hand);
        $('#hand').style.setProperty('--count', Math.max(hand.length, 1));
        const scrolled = $('#hand').scrollLeft; // 描き直しても、送った位置を保つ
        $('#hand').innerHTML = hand.length
            ? hand.map(c => cardHtml(c, { cls: [can.includes(c) ? 'can' : '', this.selected === c ? 'sel' : ''].join(' ') })).join('')
            : '<span class="none">手札なし</span>';
        $('#hand').scrollLeft = scrolled;
    }

    renderActions(view) {
        const me = view.players[view.you];
        const a = view.auction;
        let html = '';
        const stepper = () => `<div class="stepper">
            <button class="step" data-act="step" data-d="-10">−10</button><button class="step" data-act="step" data-d="-1">−1</button>
            <span class="amount">${this.amount}</span>
            <button class="step" data-act="step" data-d="1">+1</button><button class="step" data-act="step" data-d="10">+10</button></div>`;
        // 終局のあと：結果を閉じたあとも開き直せるように、「結果」と「もう一度」を出す
        if (view.phase === 'end') {
            html = `<button class="btn small secondary" data-act="result">結果</button>${this.controller?.lobby?.spectator ? '' : '<button class="btn small primary" data-act="again" data-result-guard>もう一度</button>'}`;
        } else if (this.myAct(view)) {
            if (view.phase === 'play') {
                html = `<span class="hint">${this.selected === null ? '出す絵を選ぶ' : this.cardNote(view, this.selected)}</span>
                    <button class="btn primary" data-act="play"${this.selected === null ? ' disabled' : ''}>出す</button>`;
            } else if (view.phase === 'double') {
                html = `<span class="hint">${this.selected !== null ? this.cardNote(view, this.selected) : this.selectable(view).length ? '足す絵を選ぶ' : '足せる絵がない'}</span>
                    <button class="btn primary" data-act="second"${this.selected === null ? ' disabled' : ''}>足す</button>
                    <button class="btn secondary" data-act="no-second">足さない</button>`;
            } else if (a.type === 'fixed' && a.price === null) {
                html = `${stepper()}<button class="btn primary" data-act="price">この値</button>`;
            } else if (a.type === 'fixed') {
                html = `<span class="hint">値 ${a.price}・所持金 ${me.money}</span>
                    <button class="btn primary" data-act="buy"${a.price > me.money ? ' disabled' : ''}>買う</button>
                    <button class="btn secondary" data-act="pass">断る</button>`;
            } else if (a.type === 'sealed') {
                html = `${stepper()}<button class="btn primary" data-act="bid">${this.amount ? '握る' : '入れない'}</button>`;
            } else {
                const { min, max } = this.amountRange(view);
                html = `${stepper()}<button class="btn primary" data-act="bid"${min > max || this.amount <= a.high ? ' disabled' : ''}>入札</button>
                    <button class="btn secondary" data-act="pass">降りる</button>`;
            }
        } else if (view.phase !== 'end') {
            html = `<span class="hint muted">所持金 ${me.money}</span>`;
        }
        $('#actions').innerHTML = html;
        const key = [...$('#actions').querySelectorAll('[data-act]')].map(b => b.dataset.act).join();
        if (key !== this.actionKey) {
            this.actionKey = key;
            this.actionGuardUntil = performance.now() + SWITCH_GUARD_MS;
        }
        this.markHint(view);
    }

    // 選んだ絵の説明。出すと競らずに回が終わる絵は、押す前に分かるようにする
    cardNote(view, card) {
        if (view.counts[artistOf(card)] + 1 >= END_COUNT) return '5枚目：競らずに回が終わる';
        const others = view.players.filter(p => p.id !== view.you);
        if (view.players[view.you].hand.length === 1 && others.every(p => p.handCount === 0)) return '最後の1枚：競らずに回が終わる';
        return `${ARTISTS[artistOf(card)].name}・${TYPES[CARDS[card].type].name}`;
    }

    // ---- ダイアログ ----

    // 回の結果の表（回の結果の窓と記録の窓）
    roundHtml(view, h) {
        const name = (s) => (s === view.you ? escapeHtml(currentUser() || 'あなた') : escapeHtml(view.players[s].name));
        const ranks = ARTISTS.map((artist, a) => {
            const place = h.rank.indexOf(a);
            return `<tr class="${place >= 0 ? 'ranked' : ''}"><th>${artistMark(a, 16)}${artist.name}</th><td>${h.counts[a]}枚</td><td>${place >= 0 ? `${place + 1}位` : '−'}</td><td class="val">${h.values[a]}</td></tr>`;
        }).join('');
        const paid = h.paid.map((v, s) => `<li><span class="dot" style="--c:${COLORS[s]}"></span>${name(s)}<b>${v ? `+${v}` : '0'}</b></li>`).join('');
        return `<table class="rtable"><thead><tr><th>画家</th><th>出た</th><th>順位</th><th>1枚</th></tr></thead><tbody>${ranks}</tbody></table>
            <p class="note">1枚の値は、3位までの画家だけ、これまでの回の合計。</p>
            <ul class="paid">${paid}</ul>`;
    }

    showRound(view, h) {
        this.roundPending = false;
        $('#round-title').textContent = `第${h.round}回の結果`;
        $('#round-body').innerHTML = this.roundHtml(view, h);
        this.controller.setHold?.(true); // オンラインでは CPU はサーバーが進めるので、待たせない
        $('#round').showModal();
    }

    showLog() {
        this.renderLog();
        $('#log').showModal();
        const list = $('#log-list');
        list.scrollTop = list.scrollHeight;
    }

    renderLog() {
        if (!this.view) return;
        const h = this.view.history?.at(-1);
        $('#log-round').innerHTML = h ? `<h3>第${h.round}回の結果</h3>${this.roundHtml(this.view, h)}` : '';
        $('#log-list').innerHTML = this.view.logs.map(text => `<li>${escapeHtml(text)}</li>`).join('');
    }

    showResult() {
        const view = this.controller?.getView();
        if (!view || this.resultShown) return;
        this.resultShown = true;
        const won = view.winners.includes(view.you);
        $('#result-title').textContent = won ? (view.winners.length > 1 ? '引き分け（勝ち）' : 'あなたの勝ち') : `${view.winners.map(i => view.players[i].name).join('・')}の勝ち`;
        const order = view.players.map((_, i) => i).sort((a, b) => view.players[b].money - view.players[a].money);
        const head = view.history.map(h => `<th>${h.round}回</th>`).join('');
        const rows = order.map(i => {
            const cls = [view.winners.includes(i) ? 'win' : '', i === view.you ? 'you' : ''].join(' ');
            return `<tr class="${cls}"><th><span class="dot" style="--c:${COLORS[i]}"></span>${escapeHtml(view.players[i].name)}</th>${view.history.map(h => `<td>${h.paid[i]}</td>`).join('')}<td class="total">${view.players[i].money}</td></tr>`;
        }).join('');
        $('#result-table').innerHTML = `<table><thead><tr><th></th>${head}<th>所持金</th></tr></thead><tbody>${rows}</tbody></table>
            <p class="note">各回の数は、絵を売った額。</p>`;
        $('#result').showModal();
    }

    toast(message) {
        const toast = $('#toast');
        toast.textContent = message;
        toast.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
    }
}
