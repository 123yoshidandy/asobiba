/**
 * 画面（タイトル・ゲーム・ラウンドの結果・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 出す：手札を1枚押すと、その色の自分の探検（置けるとき）と捨て場が光る。列を押すか、下のボタンで決める
 * 引く：引ける捨て場の一番上が光る。捨て場を押すか、下の「山札から引く」
 */

import { CARDS, COLOR_NAMES, colorsOf, ROUND_OPTIONS, DEFAULT_ROUNDS, expeditionScore, canPlace, cardName, EXPEDITION_COST, LONG_BONUS, LONG_COUNT } from './game.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { symbolsSvg, icon, cardHtml, chipHtml, cardBackHtml } from './art.js';
import { renderHelpPictures as renderHelpScenes } from './help-pictures.js';
import { captureAnchors, playEvents } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const CPU_NAME = 'CPU1';
const SETTINGS_KEY = 'lost-cities.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const DRAW_LOCK_MS = 400;   // 出した直後は引かない（「出す」の2度押しで山札から引かないように）
const ROUND_DIALOG_DELAY_MS = 700;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
const scoreClass = (n) => (n > 0 ? 'plus' : n < 0 ? 'minus' : 'zero');

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { rounds: ROUND_OPTIONS.includes(saved.rounds) ? saved.rounds : DEFAULT_ROUNDS, level: normalizeLevel(saved.level), sixth: saved.sixth === true };
    } catch {
        return { rounds: DEFAULT_ROUNDS, level: 'normal', sixth: false };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// 1つの探検の点の式。出した数字がそのまま並ぶ：（3+5+7−20）×2+20
function formula(cards) {
    const values = cards.map(id => CARDS[id].value);
    const wagers = values.filter(v => v === 0).length;
    const numbers = values.filter(v => v > 0).join('+') || '0';
    return `(${numbers}−${EXPEDITION_COST})${wagers ? `×${wagers + 1}` : ''}${cards.length >= LONG_COUNT ? `+${LONG_BONUS}` : ''}`;
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.picked = null;    // 手札から選んだカード
        this.lastSeq = 0;
        this.dialogTimer = null;
        this.roundPending = false;  // ラウンドが終わって、結果の窓が出るまで
        this.finished = false;      // 最後の結果の窓を出した（閉じても開き直せる）
        this.wasDrawing = false;
        this.drawOpenAt = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ロストシティ',
            game: 'lost-cities',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [{ key: 'sixth', label: '探検', options: [{ value: 0, label: '5色' }, { value: 1, label: '6色（紫も）' }] }, cpuLevelSetting()],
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
        this.renderRoundsSelect();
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
        this.picked = null;
        this.view = null;
        this.dialogTimer?.();
        this.dialogTimer = null;
        this.roundPending = false;
        this.finished = false;
        this.wasDrawing = false;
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

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        this.startGame({ players: [{ name: currentUser() || 'あなた', isCPU: false }, { name: CPU_NAME, isCPU: true }], options: { rounds: this.settings.rounds, ...(this.settings.sixth && { sixth: true }) }, level: this.settings.level });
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
        $('#rounds-select').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-rounds]');
            if (!button) return;
            this.settings.rounds = Number(button.dataset.rounds);
            saveSettings(this.settings);
            this.renderRoundsSelect();
        });
        $('#colors-select').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-colors]');
            if (!button) return;
            this.settings.sixth = button.dataset.colors === '6';
            saveSettings(this.settings);
            this.renderRoundsSelect();
        });
        $('#cpu-level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-level]');
            if (!button) return;
            this.settings.level = normalizeLevel(button.dataset.level);
            saveSettings(this.settings);
            this.renderRoundsSelect();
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

        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('[data-card]');
            if (!card || !this.myTurn('play')) return;
            const id = Number(card.dataset.card);
            music.play(this.picked === id ? 'cancel' : 'select');
            this.picked = this.picked === id ? null : id;
            this.render();
        });
        $('#my-expeditions').addEventListener('click', (event) => {
            const column = event.target.closest('[data-color]');
            if (column && this.picked !== null && CARDS[this.picked].color === column.dataset.color) this.playPicked('expedition');
        });
        $('#discards').addEventListener('click', (event) => {
            const pile = event.target.closest('[data-color]');
            if (!pile) return;
            const color = pile.dataset.color;
            if (this.myTurn('play') && this.picked !== null && CARDS[this.picked].color === color) this.playPicked('discard');
            else if (this.myTurn('draw') && performance.now() >= this.drawOpenAt) {
                if (this.canDrawFrom(color)) this.controller?.send({ type: 'draw', from: color });
                else if (this.view.discards[color].length > 0) this.toast('今捨てたカードは引けません');
            }
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            const act = button.dataset.act;
            if (act === 'expedition' || act === 'discard') this.playPicked(act);
            else if (act === 'deck' && performance.now() >= this.drawOpenAt) this.controller?.send({ type: 'draw', from: 'deck' });
            else if (act === 'result') $('#result').showModal();
            else if (act === 'again') this.playAgain();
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
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY) };
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    // 自分の手のあとの、相手の手（このラウンドの出来事から。自分が次の手を打つと消える）
    rivalMove() {
        const view = this.view;
        const events = view.events;
        let start = events.length;
        while (start > 0) {
            const e = events[start - 1];
            if (e.type === 'deal' || (e.seat === view.you && (e.type === 'play' || e.type === 'draw'))) break;
            start--;
        }
        const moves = events.slice(start).filter(e => e.seat !== view.you);
        const play = moves.find(e => e.type === 'play');
        if (!play) return null;
        const draw = moves.find(e => e.type === 'draw');
        const to = play.to === 'expedition' ? '探検に出し' : '捨て';
        const drawn = !draw ? '' : draw.from === 'deck' ? '、山札から引いた' : `、${cardName(draw.card)}を引いた`;
        const text = `${view.players[play.seat].name}：${cardName(play.card)}を${to}${drawn || 'た'}`;
        return { play, text };
    }

    renderRoundsSelect() {
        document.querySelectorAll('#rounds-select button').forEach(button => {
            button.setAttribute('aria-checked', String(Number(button.dataset.rounds) === this.settings.rounds));
        });
        document.querySelectorAll('#colors-select button').forEach(button => {
            button.setAttribute('aria-checked', String((button.dataset.colors === '6') === this.settings.sixth));
        });
        document.querySelectorAll('#cpu-level button').forEach(button => {
            button.setAttribute('aria-checked', String(button.dataset.level === this.settings.level));
        });
    }

    renderTitleArt() {
        const ids = [['yellow', 4], ['blue', 0], ['white', 7], ['green', 8], ['red', 9]].map(([color, value]) => CARDS.find(c => c.color === color && c.value === value).id);
        $('#title-art').innerHTML = ids.map((id, i) => cardHtml(id, { cls: `fan fan-${i}` })).join('');
    }

    renderHelpPictures() {
        renderHelpScenes($('#help'));
    }

    // ---- 状態 ----

    myTurn(phase) {
        const view = this.view;
        return !!view && view.current === view.you && view.phase === phase && !this.roundPending && !$('#round-result').open;
    }

    me() {
        return this.view.players[this.view.you];
    }

    canDrawFrom(color) {
        const pile = this.view.discards[color];
        return pile.length > 0 && pile.at(-1) !== this.view.justDiscarded;
    }

    playPicked(to) {
        const card = this.picked;
        if (card === null || !this.myTurn('play')) return;
        this.picked = null;
        this.controller?.send({ type: 'play', card, to });
    }

    // ---- ヒント ----

    // おすすめの手を示す。出す手なら、そのカードを選んでおき、出し先のボタンを光らせる
    showHint() {
        if (!this.myTurn('play') && !this.myTurn('draw')) return;
        const command = this.controller?.isOnline ? null : this.controller?.suggest();
        if (!command) return;
        music.play('select');
        this.hint = { at: this.view.logCount, command };
        if (command.type === 'play') this.picked = command.card;
        this.render();
    }

    renderHint() {
        const playing = this.myTurn('play') || this.myTurn('draw');
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !playing;
        if (this.hint && this.hint.at !== this.view.logCount) this.hint = null;
        const c = this.hint?.command;
        if (!c || !playing) return;
        if (c.type === 'play' && this.picked === c.card) $(`#actions [data-act="${c.to}"]`)?.classList.add('suggested');
        if (c.type === 'draw') (c.from === 'deck' ? $('#actions [data-act="deck"]') : $(`#discards [data-color="${c.from}"]`))?.classList.add('suggested');
    }

    // ---- 描く ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const before = captureAnchors();
        this.view = view;
        // 列の数（6色目があれば6）
        const count = colorsOf(view).length;
        $('#screen-game').style.setProperty('--colors', String(count));
        $('#screen-game').classList.toggle('six', count > 5);
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        const roundEnd = fresh.find(e => e.type === 'roundEnd');
        if (roundEnd) this.roundPending = true; // 描く前に立てる
        const drawing = this.myTurn('draw');
        if (drawing && !this.wasDrawing) this.drawOpenAt = performance.now() + DRAW_LOCK_MS;
        this.wasDrawing = drawing;
        if (!this.myTurn('play') || (this.picked !== null && !this.me().hand.includes(this.picked))) this.picked = null;

        this.renderTop();
        this.renderRival();
        this.renderExpeditions();
        this.renderDiscards();
        this.renderHand();
        this.renderActions();
        this.renderHint();

        this.lastSeq = view.events.at(-1)?.seq ?? this.lastSeq;
        this.playSound(fresh);
        if (fresh.some(e => e.type === 'end')) this.recordLocalResult(view);
        if (roundEnd) {
            // ラウンドが終わったときは、新しいラウンドが配られているので動かさず、結果を出す。見ている間は CPU を止める
            this.controller.pause();
            this.dialogTimer?.();
            this.dialogTimer = Motion.afterIdle(() => {
                this.dialogTimer = null;
                this.showRoundResult(roundEnd, fresh.some(e => e.type === 'end'));
            }, ROUND_DIALOG_DELAY_MS);
        } else {
            playEvents(fresh, before, { you: view.you });
            // 終局のあとで読み込み直したときは、終わりの出来事が届かないので、ビューから結果を出す
            if (view.phase === 'end' && !this.finished && !this.dialogTimer) this.showEndedResult();
        }
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({
            game: 'lost-cities',
            id: `lost-cities-${controller.game.options.seed}${controller.game.options.sixth ? '-six' : ''}`,
            outcome: outcomeFromWinners(view.winners, view.you, view.players.length)
        });
    }

    // 1つの更新に1つの音。自分は出す・捨てる・引く、相手の手は notify、自分の番になったら turn
    playSound(fresh) {
        const view = this.view;
        const end = fresh.find(e => e.type === 'end');
        if (end) return music.play(end.winners.includes(view.you) ? 'win' : 'lose');
        if (fresh.some(e => e.type === 'roundEnd')) return music.play('notify');
        const last = fresh.filter(e => e.type === 'play' || e.type === 'draw').at(-1);
        if (!last) return;
        if (last.seat === view.you) return music.play(last.type === 'draw' ? 'draw' : last.to === 'discard' ? 'pay' : 'place');
        music.play(this.myTurn('play') ? 'turn' : 'notify');
    }

    renderTop() {
        const view = this.view;
        const me = this.me();
        const rival = view.players[1 - view.you];
        $('#round-info').innerHTML = `第${view.round}<span class="of">/${view.rounds}</span>`; // 「ラウンド」まで入れると、合計が負の2桁どうしのとき帯がはみ出す
        $('#totals').innerHTML = `<span title="あなたの合計">${me.total}</span><span class="vs">対</span><span title="${escapeHtml(rival.name)}の合計">${rival.total}</span>`;
        $('#deck').innerHTML = `${cardBackHtml('mini')}<b>${view.deckCount}</b>`;
    }

    renderRival() {
        const view = this.view;
        const rival = view.players[1 - view.you];
        const round = colorsOf(view).reduce((s, c) => s + rival.scores[c], 0);
        $('#rival').className = `rival ${view.current === rival.id && view.phase !== 'end' ? 'active' : ''}`;
        $('#rival').innerHTML = `<span class="r-name">${escapeHtml(rival.name)}</span>
            <span id="rival-hand" class="rival-hand" title="手札">${cardBackHtml('mini')}<b>${rival.handCount}</b></span>
            <span class="round-score ${scoreClass(round)}" title="このラウンドの得点">${signed(round)}</span>`;
    }

    // 探検の列。自分の列は、選んだカードを置いたときの得点の見込みも出す
    renderExpeditions() {
        const view = this.view;
        const me = this.me();
        const rival = view.players[1 - view.you];
        const picked = this.picked;
        const move = this.rivalMove()?.play;
        const marked = move?.to === 'expedition' ? move.card : null;
        const chip = (id) => (id === marked ? chipHtml(id).replace('class="chip ', 'class="chip last ') : chipHtml(id));
        const column = (player, color, mine) => {
            const cards = player.expeditions[color];
            const score = player.scores[color];
            let preview = '';
            let target = false;
            if (mine && picked !== null && CARDS[picked].color === color && canPlace(cards, picked)) {
                target = true;
                preview = `<span class="preview">→${signed(expeditionScore([...cards, picked]))}</span>`;
            }
            const scoreHtml = `<span class="exp-score ${cards.length ? scoreClass(score) : 'none'}">${cards.length ? signed(score) : '−'}${preview}</span>`;
            return `<div class="exp c-${color} ${target ? 'target' : ''}" data-color="${color}" ${target ? 'role="button"' : ''}>
                ${mine ? '' : scoreHtml}<div class="chips">${cards.map(chip).join('')}</div>${mine ? scoreHtml : ''}</div>`;
        };
        const colors = colorsOf(view);
        $('#rival-expeditions').innerHTML = colors.map(c => column(rival, c, false)).join('');
        $('#my-expeditions').innerHTML = colors.map(c => column(me, c, true)).join('');
        const round = colors.reduce((s, c) => s + me.scores[c], 0);
        $('#my-round').className = `round-score ${scoreClass(round)}`;
        $('#my-round').textContent = signed(round);
        $('#me-label').className = `me-label ${view.current === me.id && view.phase !== 'end' ? 'active' : ''}`;
    }

    renderDiscards() {
        const view = this.view;
        const picked = this.picked;
        const drawing = this.myTurn('draw');
        const move = this.rivalMove()?.play;
        $('#discards').innerHTML = colorsOf(view).map(color => {
            const pile = view.discards[color];
            const top = pile.at(-1);
            const target = (picked !== null && CARDS[picked].color === color) || (drawing && this.canDrawFrom(color));
            const body = top === undefined ? icon(color, 'pile-icon') : cardHtml(top, { cls: 'pile-card' });
            const count = pile.length > 1 ? `<span class="pile-count">${pile.length}</span>` : '';
            const last = move?.to === 'discard' && top === move.card;
            return `<div class="pile c-${color} ${target ? 'target' : ''} ${last ? 'last' : ''}" data-color="${color}" ${target ? 'role="button"' : ''} aria-label="${COLOR_NAMES[color]}の捨て場">${body}${count}</div>`;
        }).join('');
    }

    renderHand() {
        const me = this.me();
        const playing = this.myTurn('play');
        $('#hand').className = `hand ${playing ? 'playable' : ''}`;
        $('#hand').innerHTML = me.hand.map(id => cardHtml(id, { cls: id === this.picked ? 'picked' : '', attrs: playing ? 'role="button"' : '' })).join('');
    }

    renderActions() {
        const view = this.view;
        let html;
        if (view.phase === 'end' && this.finished) {
            html = '<button class="btn small secondary" data-act="result">結果</button><button class="btn small primary" data-act="again">もう一度</button>';
        } else if (this.myTurn('play') && this.picked !== null) {
            const me = this.me();
            const { color } = CARDS[this.picked];
            const cards = me.expeditions[color];
            const ok = canPlace(cards, this.picked);
            const label = ok ? `出す ${cards.length ? signed(expeditionScore(cards)) : '0'}→${signed(expeditionScore([...cards, this.picked]))}` : '出す';
            const reason = ok ? '' : `<span class="act-reason">${CARDS[this.picked].value === 0 ? '握手は数字より前' : '小さい順のみ'}</span>`;
            html = `${reason}<button class="btn small primary" data-act="expedition" ${ok ? '' : 'disabled'}>${label}</button>
                <button class="btn small secondary" data-act="discard">捨てる</button>`;
        } else if (this.myTurn('draw')) {
            html = `<button class="btn small primary" data-act="deck">山札から引く（残り${view.deckCount}）</button>`;
        } else {
            html = `<span class="act-log">${escapeHtml(this.rivalMove()?.text ?? view.logs.at(-1) ?? '')}</span>`;
        }
        $('#actions').innerHTML = html;
    }

    // ---- ダイアログ ----

    scoreTable(event) {
        const view = this.view;
        const order = [view.you, 1 - view.you];
        const results = order.map(seat => event.results.find(r => r.seat === seat));
        const head = `<tr><th></th>${order.map(seat => `<th>${escapeHtml(view.players[seat].name)}</th>`).join('')}</tr>`;
        const rows = colorsOf(view).map(color => `<tr><th>${icon(color, `th-icon c-${color}`)}</th>${results.map(r => {
            const started = r.expeditions[color].length > 0;
            return `<td class="${started ? scoreClass(r.scores[color]) : 'none'}">${started ? `${signed(r.scores[color])}<small class="formula">${formula(r.expeditions[color])}</small>` : '−'}</td>`;
        }).join('')}</tr>`).join('');
        const sum = `<tr class="sum"><th>ラウンド</th>${results.map(r => `<td>${signed(r.score)}</td>`).join('')}</tr>`;
        const total = `<tr class="total"><th>合計</th>${results.map(r => `<td>${r.total}</td>`).join('')}</tr>`;
        const past = (view.history ?? []).filter(h => h.round < event.round).map(h => `<tr class="past"><th>第${h.round}ラウンド</th>${
            order.map(seat => `<td>${signed(h.results.find(r => r.seat === seat).score)}</td>`).join('')}</tr>`).join('');
        return `<thead>${head}</thead><tbody>${rows}${past}${sum}${total}</tbody>`;
    }

    showRoundResult(event, gameOver) {
        this.roundPending = false;
        if (gameOver) return this.showResult(event);
        $('#round-title').textContent = `第${event.round}ラウンドの結果`;
        $('#round-table').innerHTML = this.scoreTable(event);
        if (!$('#round-result').open) $('#round-result').showModal();
        this.render();
    }

    showEndedResult() {
        // 内訳のない古いビューでも、結果の窓と「もう一度」は出す
        this.showResult(this.view.history?.at(-1) ?? null);
        this.renderActions();
    }

    showResult(event) {
        const view = this.view;
        const youWon = view.winners.length === 1 && view.winners[0] === view.you;
        $('#result-title').textContent = view.winners.length > 1 ? '引き分け' : youWon ? 'あなたの勝ち' : view.players[view.winners[0]] ? `${view.players[view.winners[0]].name}の勝ち` : '終局';
        $('#result-table').innerHTML = event ? this.scoreTable(event) : '';
        this.finished = true;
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
