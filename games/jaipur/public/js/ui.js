/**
 * 画面（タイトル・ゲーム・ラウンドの結果・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 選び方：市場の商品と、返す手札・ラクダをタップで選ぶと、操作の欄に今できる操作が1つだけ出る
 * - 市場の商品1枚 → 取る / 市場のラクダ → ラクダを全部取る
 * - 市場の商品2枚以上＋返す手札・ラクダ → 交換（通らないときは理由を短く出す）
 * - 手札だけ（1種類） → 売る。市場で何も選んでいないときに手札を押すと、その種類をまとめて選ぶ
 */

import { GOODS, CAMEL, PRECIOUS, NAMES, HAND_LIMIT, SEALS_TO_WIN, CAMEL_BONUS, GOODS_TOKENS, bonusSize } from './game.js';
import { normalizeLevel } from './cpu-player.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { currentUser, recordResult } from './netplay/user-stats.js';
import { symbolsSvg, icon, cardHtml, cardBackHtml, tokenHtml, sealHtml } from './art.js';
import { renderHelpPictures as renderHelpScenes } from './help-pictures.js';
import { captureAnchors, playEvents } from './animator.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const CPU_NAME = 'CPU1';
const LEVEL_KEY = 'jaipur.level';
const START_KEY = 'jaipur.settings.start';
const ROUND_DIALOG_DELAY_MS = 700;

const $ = (selector) => document.querySelector(selector);
const sum = (list) => list.reduce((s, v) => s + v, 0);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const emptySelection = () => ({ market: [], camels: false, hand: [], giveCamels: 0 });

function loadLevel() {
    try {
        return normalizeLevel(localStorage.getItem(LEVEL_KEY));
    } catch {
        return 'normal';
    }
}

export default class UI {
    constructor() {
        this.level = loadLevel();
        this.controller = null;
        this.view = null;
        this.sel = emptySelection();
        this.lastSeq = 0;
        this.dialogTimer = null;
        this.roundPending = false;  // ラウンドが終わって、結果の窓が出るまで
        this.finished = false;      // 最後の結果の窓を出した（閉じても開き直せる）
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ジャイプル',
            game: 'jaipur',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: 2,
            maxPlayers: 2,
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
        this.bindStatic();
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
        this.sel = emptySelection();
        this.view = null;
        this.dialogTimer?.();
        this.dialogTimer = null;
        this.roundPending = false;
        this.finished = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は動かさない
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    renderLevel() {
        document.querySelectorAll('#level [data-level]').forEach(button => {
            const on = button.dataset.level === this.level;
            button.classList.toggle('on', on);
            button.setAttribute('aria-checked', String(on));
        });
    }

    newGame() {
        saveStartSettings(START_KEY, { level: this.level });
        this.startGame({ players: [{ name: currentUser() || 'あなた', isCPU: false }, { name: CPU_NAME, isCPU: true }], options: {}, level: this.level });
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        this.dialogTimer?.();
        this.dialogTimer = null;
        this.roundPending = false;
        this.finished = false;
        ['#round-result', '#result'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('#level').addEventListener('click', (event) => {
            const button = event.target.closest('[data-level]');
            if (!button) return;
            this.level = normalizeLevel(button.dataset.level);
            try {
                localStorage.setItem(LEVEL_KEY, this.level);
            } catch { /* 保存できない環境でも遊べるようにする */ }
            this.renderLevel();
        });
        this.renderLevel();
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
        $('#again').addEventListener('click', () => this.playAgain());
        $('#result-look').addEventListener('click', () => $('#result').close());
        // 閉じたら（盤を見る）、操作の欄に「結果」と「もう一度」を出す
        $('#result').addEventListener('close', () => this.render());
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#next-round').addEventListener('click', () => $('#round-result').close());
        // 戻る操作（Esc など）で閉じたときも、「次へ」と同じように進める（進めないと、止まったままになる）
        $('#round-result').addEventListener('close', () => {
            this.render(); // 閉じたら、自分の番の操作を受け付ける
            this.controller?.resume();
        });

        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result' || dialog.id === 'round-result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#market').addEventListener('click', (event) => {
            const card = event.target.closest('[data-market]');
            if (card) this.pickMarket(Number(card.dataset.market));
        });
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('[data-hand]');
            if (card) this.pickHand(Number(card.dataset.hand));
        });
        $('#herd').addEventListener('click', () => this.pickHerd());
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'cancel') {
                music.play('cancel');
                this.hinted = false;
                this.sel = emptySelection();
                this.render();
            } else if (button.dataset.act === 'result') {
                $('#result').showModal();
            } else if (button.dataset.act === 'again') {
                this.playAgain();
            } else if (button.dataset.act === 'go') {
                const action = this.analyze();
                if (action?.ok) this.send(action.command);
            }
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    playAgain() {
        if (!this.controller?.isOnline) return this.startSameGame();
        if ($('#result').open) $('#result').close();
        this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
    }

    // 端末内の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    startSameGame() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.level;
        this.level = normalizeLevel(loadStartSettings(START_KEY).level);
        try {
            this.newGame();
        } finally {
            this.level = chosen;
        }
    }

    send(command) {
        this.hinted = false;
        this.sel = emptySelection();
        this.controller?.send(command);
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['leather', 'spice', 'diamond', 'gold', 'camel'].map((type, i) => cardHtml(type, { cls: `fan fan-${i}` })).join('');
    }

    renderHelpPictures() {
        $('#help-goods').innerHTML = GOODS.map(g => `<div class="help-good">${cardHtml(g, { cls: 'tiny' })}<span class="help-tokens">${
            this.tokenRow(g)}</span></div>`).join('');
        renderHelpScenes($('#help'));
    }

    tokenRow(good) {
        return GOODS_TOKENS[good].join('・');
    }

    // ---- 選ぶ ----

    myTurn() {
        const view = this.view;
        return !!view && view.phase === 'play' && view.current === view.you && !this.roundPending && !$('#round-result').open;
    }

    me() {
        return this.view.players[this.view.you];
    }

    pickMarket(index) {
        if (!this.myTurn()) return;
        music.play('select');
        this.hinted = false;
        const card = this.view.market[index];
        if (card === CAMEL) {
            // ラクダは全部まとめて取るので、ラクダを押したら「ラクダを全部取る」だけにする
            this.sel = this.sel.camels ? emptySelection() : { ...emptySelection(), camels: true };
        } else {
            const market = this.sel.market.includes(index) ? this.sel.market.filter(i => i !== index) : [...this.sel.market, index];
            this.sel = { ...this.sel, camels: false, market };
            if (market.length === 0) this.sel.giveCamels = 0;
        }
        this.render();
    }

    pickHand(index) {
        if (!this.myTurn()) return;
        music.play('select');
        this.hinted = false;
        const hand = this.me().hand;
        const sel = this.sel;
        sel.camels = false;
        if (sel.hand.includes(index)) {
            sel.hand = sel.hand.filter(i => i !== index);
        } else if (sel.market.length === 0 && sel.giveCamels === 0) {
            // 売るつもり：その種類をまとめて選ぶ（ほかの種類を選んでいたら入れ替える）
            const type = hand[index];
            const sameType = sel.hand.length > 0 && hand[sel.hand[0]] === type;
            sel.hand = sameType ? [...sel.hand, index] : hand.map((t, i) => (t === type ? i : -1)).filter(i => i >= 0);
        } else {
            sel.hand = [...sel.hand, index];
        }
        this.render();
    }

    pickHerd() {
        if (!this.myTurn() || this.sel.market.length === 0) return;
        music.play('select');
        this.hinted = false;
        // 押すたびに返すラクダを1頭ずつ増やし、群れの数を超えたら0に戻す
        const herd = this.me().herd;
        this.sel.giveCamels = this.sel.giveCamels >= herd ? 0 : this.sel.giveCamels + 1;
        this.render();
    }

    // 今の選び方でできる操作。{ kind, ok, command, label, reason }
    analyze() {
        const view = this.view;
        const me = this.me();
        const sel = this.sel;
        if (sel.camels) {
            const n = view.market.filter(c => c === CAMEL).length;
            return { kind: 'camels', ok: true, command: { type: 'camels' }, label: `ラクダを全部取る（${n}）` };
        }
        const k = sel.market.length;
        const handTypes = sel.hand.map(i => me.hand[i]);
        const give = sel.hand.length + sel.giveCamels;
        if (k === 0 && sel.giveCamels === 0 && sel.hand.length > 0) {
            const types = [...new Set(handTypes)];
            if (types.length > 1) return { kind: 'sell', ok: false, label: '売る', reason: '1種類ずつ' };
            const good = types[0];
            const n = sel.hand.length;
            const points = sum(view.goodsTokens[good].slice(0, n));
            const bonus = bonusSize(n) && view.bonusCounts[bonusSize(n)] > 0 ? '＋ボーナス' : '';
            if (PRECIOUS.includes(good) && n < 2) return { kind: 'sell', ok: false, label: `売る ${n}枚`, reason: `${NAMES[good]}は2枚から` };
            return { kind: 'sell', ok: true, command: { type: 'sell', good, count: n }, label: `売る ${n}枚`, note: `${points}点${bonus}` };
        }
        if (k === 1 && give === 0) {
            const ok = me.hand.length < HAND_LIMIT;
            return { kind: 'take', ok, command: { type: 'take', index: sel.market[0] }, label: '取る', reason: ok ? '' : `手札は${HAND_LIMIT}枚まで` };
        }
        if (k >= 1) {
            const counts = {};
            handTypes.forEach(t => { counts[t] = (counts[t] ?? 0) + 1; });
            if (sel.giveCamels > 0) counts[CAMEL] = sel.giveCamels;
            const taken = sel.market.map(i => view.market[i]);
            const label = `交換 ${k}⇄${give}`;
            const command = { type: 'exchange', take: [...sel.market], give: counts };
            let reason = '';
            if (k < 2) reason = '2枚以上取る';
            else if (give < k) reason = `あと${k - give}枚返す`;
            else if (give > k) reason = `返すのは${k}枚`;
            else if (handTypes.some(t => taken.includes(t))) reason = '同じ種類は返せない';
            else if (me.hand.length - sel.hand.length + k > HAND_LIMIT) reason = `手札が${HAND_LIMIT}枚を超える`;
            return { kind: 'exchange', ok: reason === '', command, label, reason };
        }
        return null;
    }

    // おすすめの手を、そのまま選んだ状態にする（操作の欄のボタンを押せば打てる）
    showHint() {
        if (!this.myTurn() || this.controller?.isOnline) return;
        const command = this.controller.suggest();
        if (!command) return;
        music.play('select');
        const hand = this.me().hand;
        const sel = emptySelection();
        if (command.type === 'camels') sel.camels = true;
        else if (command.type === 'take') sel.market = [command.index];
        else if (command.type === 'sell') sel.hand = hand.map((t, i) => (t === command.good ? i : -1)).filter(i => i >= 0);
        else if (command.type === 'exchange') {
            sel.market = [...command.take];
            Object.entries(command.give).forEach(([type, n]) => {
                if (type === CAMEL) sel.giveCamels = n;
                else hand.forEach((t, i) => { if (t === type && sel.hand.filter(k => hand[k] === type).length < n) sel.hand.push(i); });
            });
        }
        this.sel = sel;
        this.hinted = true;
        this.render();
    }

    // ---- 描く ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const before = captureAnchors();
        this.view = view;
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        const roundEnd = fresh.find(e => e.type === 'roundEnd');
        if (roundEnd) this.roundPending = true; // 描く前に立てる
        if (!this.myTurn()) {
            this.sel = emptySelection();
            this.hinted = false;
        }
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !this.myTurn();
        this.validateSelection();

        this.renderTop();
        this.renderRival();
        this.renderStacks();
        this.renderMarket();
        this.renderMe();
        this.renderHand();
        this.renderActions();

        this.lastSeq = view.events.at(-1)?.seq ?? this.lastSeq;
        this.playSound(fresh);
        const end = fresh.find(e => e.type === 'end');
        if (end) this.recordLocalResult(end.winner);
        if (roundEnd) {
            // ラウンドが終わったときは、新しいラウンドが配られているので動かさず、結果を出す。見ている間は CPU を止める
            this.controller.pause();
            this.dialogTimer?.();
            this.dialogTimer = Motion.afterIdle(() => {
                this.dialogTimer = null;
                this.showRoundResult(roundEnd, fresh.some(e => e.type === 'end'), this.endReason(fresh, roundEnd));
            }, ROUND_DIALOG_DELAY_MS);
        } else {
            playEvents(fresh, before, { you: view.you });
            // 終局のあとで読み込み直したときは、終わりの出来事が届かないので、ビューから結果を出す
            if (view.phase === 'end' && !this.finished && !this.dialogTimer) this.showEndedResult();
        }
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(winner) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        const outcome = winner === null ? 'draw' : winner === this.view.you ? 'win' : 'loss';
        recordResult({ game: 'jaipur', id: `jaipur-${controller.game.options.seed}`, outcome });
    }

    // 1つの更新に1つの音。自分の手は取る・売る、相手の手は notify、自分の番になったら turn
    playSound(fresh) {
        const view = this.view;
        const end = fresh.find(e => e.type === 'end');
        if (end) return music.play(end.winner === view.you ? 'win' : 'lose');
        if (fresh.some(e => e.type === 'roundEnd')) return music.play('notify');
        const last = fresh.filter(e => ['take', 'camels', 'exchange', 'sell'].includes(e.type)).at(-1);
        if (!last) return;
        if (last.seat === view.you) return music.play(last.type === 'sell' ? 'gain' : last.type === 'exchange' ? 'place' : 'draw');
        music.play(this.myTurn() ? 'turn' : 'notify');
    }

    // 選んでいたものが、場の変化で選べなくなったら外す
    validateSelection() {
        const sel = this.sel;
        const me = this.view.players[this.view.you];
        sel.market = sel.market.filter(i => this.view.market[i] && this.view.market[i] !== CAMEL);
        sel.hand = sel.hand.filter(i => i < me.hand.length);
        sel.giveCamels = Math.min(sel.giveCamels, me.herd);
        if (sel.camels && !this.view.market.includes(CAMEL)) sel.camels = false;
    }

    renderTop() {
        const view = this.view;
        const seals = (p) => Array.from({ length: SEALS_TO_WIN }, (_, i) => sealHtml(i < p.seals)).join('');
        const me = this.me();
        const rival = view.players[1 - view.you];
        $('#round-info').textContent = `第${view.round}R`; // 幅が狭いので「ラウンド」とは書かない（2行に折れる）
        $('#seals').innerHTML = `<span class="seal-group" title="あなたの印">${seals(me)}</span><span class="vs">対</span><span class="seal-group" title="${escapeHtml(rival.name)}の印">${seals(rival)}</span>`;
    }

    renderRival() {
        const view = this.view;
        const rival = view.players[1 - view.you];
        const active = view.current === rival.id && view.phase === 'play';
        $('#rival').className = `rival ${active ? 'active' : ''}`;
        $('#rival').innerHTML = `
            <span class="r-name">${escapeHtml(rival.name)}</span>
            <span id="rival-hand" class="rival-hand" title="手札">${cardBackHtml('mini')}<b>${rival.handCount}</b></span>
            <span id="rival-herd" class="herd-count" title="ラクダ">${icon('camel')}<b>${rival.herd}</b></span>
            <span id="rival-score" class="score" title="点数（ボーナスは伏せたまま）"><b>${rival.tokenPoints}</b>点${rival.bonus.length ? `<span class="bonus-count">＋${tokenHtml('bonus', null, 'small')}×${rival.bonus.length}</span>` : ''}</span>`;
    }

    renderStacks() {
        const view = this.view;
        const goods = GOODS.map(g => {
            const tokens = view.goodsTokens[g];
            return `<div class="stack" data-stack="${g}" title="${NAMES[g]}">
                ${tokens.length ? tokenHtml(g, tokens[0]) : `<span class="token empty">×</span>`}<span class="stack-left">${tokens.length}</span></div>`;
        }).join('');
        const bonus = [3, 4, 5].map(size => `<div class="stack" data-stack="b${size}" title="${size}枚売りのボーナス">
            ${tokenHtml(`bonus b${size}`, `×${size}`, view.bonusCounts[size] ? '' : 'used')}<span class="stack-left">${view.bonusCounts[size]}</span></div>`).join('');
        $('#stacks').innerHTML = `<div class="stack-row">${goods}</div>
            <div class="stack-row second">${bonus}<div class="stack camel-token" title="ラクダの多い人に${CAMEL_BONUS}点">${tokenHtml('camel', CAMEL_BONUS)}</div>
            <div id="deck" class="deck" title="山札">${cardBackHtml('mini')}<b>${view.deckCount}</b></div></div>`;
    }

    renderMarket() {
        const view = this.view;
        const sel = this.sel;
        const mine = this.myTurn();
        $('#market').innerHTML = view.market.map((card, i) => {
            if (card === null) return '<div class="slot-empty"></div>';
            const picked = card === CAMEL ? sel.camels : sel.market.includes(i);
            // 何も選んでいないときは、ラクダの札に取り方を書く
            const guide = mine && card === CAMEL && !this.sel.camels && this.sel.market.length === 0 ? 'take-camels' : '';
            return cardHtml(card, { cls: `${picked ? 'picked' : ''} ${mine ? 'tappable' : ''} ${guide}`, attrs: `data-market="${i}" ${mine ? 'role="button"' : ''}` });
        }).join('');
    }

    renderMe() {
        const view = this.view;
        const me = this.me();
        const active = view.current === me.id && view.phase === 'play';
        const give = this.sel.giveCamels;
        const canGive = this.myTurn() && this.sel.market.length > 0 && me.herd > 0;
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#herd').className = `herd ${canGive ? 'tappable' : ''} ${give ? 'picked' : ''}`;
        $('#herd').innerHTML = `${icon('camel')}<b>${me.herd}</b>${give ? `<span class="give-badge">返す${give}</span>` : ''}`;
        const bonus = me.bonus.length ? `<span class="bonus-list">${me.bonus.map(b => tokenHtml(`bonus b${b.size}`, b.value, 'small')).join('')}</span>` : '';
        $('#my-score').innerHTML = `<b>${me.tokenPoints + (me.bonusPoints ?? 0)}</b>点${bonus}`;
        $('#hand-count').textContent = `${me.hand.length}/${HAND_LIMIT}`;
    }

    renderHand() {
        const me = this.me();
        const mine = this.myTurn();
        $('#hand').innerHTML = me.hand.map((card, i) => cardHtml(card, {
            cls: `${this.sel.hand.includes(i) ? 'picked' : ''} ${mine ? 'tappable' : ''}`,
            attrs: `data-hand="${i}" ${mine ? 'role="button"' : ''}`
        })).join('');
    }

    renderActions() {
        const view = this.view;
        const cancel = '<button class="btn small ghost" data-act="cancel" aria-label="やめる">×</button>';
        let html;
        const log = `<span class="act-log">${escapeHtml(view.logs.at(-1) ?? '')}</span>`;
        if (view.phase === 'end' && this.finished) {
            html = '<button class="btn small secondary" data-act="result">結果</button><button class="btn small primary" data-act="again">もう一度</button>';
        } else if (!this.myTurn()) {
            html = log;
        } else {
            const action = this.analyze();
            if (!action) {
                // 自分の番だと分かるように知らせ、直前の相手の手も下に残す
                html = `<span class="act-turn"><span class="act-note">あなたの番：市場から取るか、手札を売る</span>${log}</span>`;
            } else {
                const note = action.ok ? (action.note ? `<span class="act-note">${action.note}</span>` : '') : (action.reason ? `<span class="act-reason">${action.reason}</span>` : '');
                html = `${note}<button class="btn small primary${this.hinted && action.ok ? ' suggested' : ''}" data-act="go" ${action.ok ? '' : 'disabled'}>${action.label}</button>${cancel}`;
            }
        }
        $('#actions').innerHTML = html;
    }

    // ---- ダイアログ ----

    // ラウンドが終わった理由と、最後の手
    endReason(fresh, roundEnd) {
        const reason = { tokens: 'トークンの山が3つなくなりました', deck: '山札が尽きました' }[roundEnd.reason];
        if (!reason) return '';
        const last = fresh.slice(0, fresh.indexOf(roundEnd)).filter(e => ['take', 'camels', 'exchange', 'sell'].includes(e.type)).at(-1);
        if (!last) return reason;
        const what = last.type === 'sell' ? `${NAMES[last.good]}を${last.count}枚売って`
            : last.type === 'take' ? `${NAMES[last.card]}を取って`
                : last.type === 'camels' ? `ラクダを${last.indices.length}頭取って` : '交換して';
        return `${this.view.players[last.seat].name}が${what}、${reason}`;
    }

    // 合計が同じときの、勝ちの決め方
    tieNote(event) {
        const [a, b] = event.results;
        if (event.winner === null || a.score !== b.score) return '';
        const by = a.bonus !== b.bonus ? 'ボーナスのトークン' : '商品のトークン';
        return `合計が同点のため、${by}が多い${this.view.players[event.winner].name}の勝ち`;
    }

    showRoundResult(event, gameOver, reason = '') {
        this.roundPending = false;
        const view = this.view;
        const order = [view.you, 1 - view.you];
        const rows = order.map(seat => {
            const r = event.results.find(x => x.seat === seat);
            const p = view.players[seat];
            const goodsPoints = r.score - sum(r.bonusValues) - (r.camelToken ? CAMEL_BONUS : 0);
            return `<tr class="${event.winner === seat ? 'winner' : ''}">
                <th>${escapeHtml(p.name)}</th><td>${goodsPoints}</td>
                <td>${r.bonusValues.length ? r.bonusValues.join('+') : '−'}</td>
                <td>${r.camelToken ? CAMEL_BONUS : '−'}<small class="herd-note">${r.herd}頭</small></td><td class="total">${r.score}</td></tr>`;
        }).join('');
        const title = event.winner === null ? `第${event.round}ラウンドは引き分け` : `第${event.round}ラウンドは${escapeHtml(view.players[event.winner].name)}の勝ち`;
        $('#round-title').innerHTML = title;
        $('#round-reason').textContent = [reason, this.tieNote(event)].filter(Boolean).join('。');
        $('#round-table').innerHTML = `<thead><tr><th></th><th>商品</th><th>ボーナス</th><th>${icon('camel', 'th-icon')}</th><th>合計</th></tr></thead><tbody>${rows}</tbody>`;
        $('#round-seals').innerHTML = order.map(seat => `<span class="seal-line">${escapeHtml(view.players[seat].name)} ${
            Array.from({ length: SEALS_TO_WIN }, (_, i) => sealHtml(i < event.seals[seat])).join('')}</span>`).join('');
        if (gameOver) {
            this.showResult(event);
            return;
        }
        if (!$('#round-result').open) $('#round-result').showModal();
        this.render();
    }

    showEndedResult() {
        const view = this.view;
        const last = view.history?.at(-1);
        if (last) this.showRoundResult({ ...last, seals: view.players.map(p => p.seals) }, true);
        else {
            // 内訳のない古いビューでも、結果の窓と「もう一度」は出す
            ['#round-reason', '#round-table', '#round-seals'].forEach(id => { $(id).textContent = ''; });
            this.showResult(null);
        }
        this.renderActions();
    }

    showResult(event) {
        const view = this.view;
        const youWon = view.winner === view.you;
        $('#result-title').textContent = youWon ? 'あなたの勝ち' : view.players[view.winner] ? `${view.players[view.winner].name}の勝ち` : '終局';
        $('#result-round').textContent = !event ? '' : event.winner === null ? `第${event.round}ラウンドは引き分け` : `第${event.round}ラウンドは${view.players[event.winner].name}の勝ち`;
        $('#result-reason').textContent = $('#round-reason').textContent;
        $('#result-table').innerHTML = $('#round-table').innerHTML;
        this.finished = true;
        $('#result-seals').innerHTML = $('#round-seals').innerHTML;
        if (!$('#result').open) $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2000);
    }
}
