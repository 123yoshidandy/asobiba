/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の、見てよい札だけの状態が付いている）
 * 画面は上から、親の表示と山札・ほかの席・自分の席（札と合計）・ボタン。子は全員が同時に進め、そのあと親が進める
 */

import { evaluate, handName, OUTCOME_TEXT, signed, ROUND_COUNTS, MIN_PLAYERS, MAX_PLAYERS, DEFAULT_ROUNDS } from './game.js';
import { LEVELS, normalizeLevel, adviceFromView, suggestFromView } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'oicho-kabu';
const SETTINGS_KEY = 'oicho-kabu.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4', 'CPU5'];
const COUNTS = Object.fromEntries(Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => [MIN_PLAYERS + i, `${MIN_PLAYERS + i}人`]));
const ROUNDS = Object.fromEntries(ROUND_COUNTS.map(n => [n, `${n}回`]));
// 再生の間（ミリ秒）
const STEP_MS = { shuffle: 600, round: 350, deal: 420, hit: 480, stand: 260, parentTurn: 500, reveal: 900, settle: 1400, timeup: 500, final: 2800 };
const ACTION_LABELS = { hit: 'もう1枚', stand: '勝負', next: '次のラウンド' };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));


function loadSettings(key = SETTINGS_KEY) {
    const fallback = { count: 4, level: 'normal', rounds: DEFAULT_ROUNDS };
    try {
        const saved = loadJson(key, {});
        return {
            count: Object.hasOwn(COUNTS, saved.count) ? Number(saved.count) : fallback.count,
            level: normalizeLevel(saved.level),
            rounds: ROUND_COUNTS.includes(saved.rounds) ? saved.rounds : fallback.rounds
        };
    } catch {
        return fallback;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

const options = (map) => Object.entries(map).map(([value, label]) => ({ value, label }));

// 札の位置の一覧（新しく置かれた札を見つけるため）
function positionsOf(state) {
    const list = [];
    state.players.forEach(p => p.cards.forEach((card, i) => list.push({ pos: `p${p.id}-${i}`, card })));
    return list;
}

// 結果の見出し
export function resultTitle(mine, ranking) {
    if (!mine) return '結果';
    if (mine.rank !== 1) return 'あなたの負け';
    const top = ranking.filter(r => r.rank === 1).length;
    return top === 1 ? 'あなたの勝ち' : top === ranking.length ? '引き分け' : 'あなたは同点で1位';
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.display = null;    // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];        // まだ再生していないイベント
        this.timer = null;
        this.current = null;    // 再生している出来事
        this.actionsHtml = null; // 操作の欄に描いた中身（同じなら描き直さない）
        this.lastSeq = 0;
        this.hint = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'おいちょかぶ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 0,      // CPU の手は、届いた出来事を画面が順に再生して見せる（ここでは待たせない）
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: options(LEVELS) },
                { key: 'rounds', label: '回数', options: options(ROUNDS) }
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
        this.hint = null;
        this.queue = [];
        this.current = null;
        this.lastSettle = null;
        this.couldAct = false;
        this.view = this.controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は再生しない
        this.display = this.fromView(this.view);
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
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
        const { count, level, rounds } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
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
        this.resultClosed = false;
        this.controller?.stop();
        this.controller = null;
        clearTimeout(this.timer);
        this.timer = null;
        this.current = null;
        ['#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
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
        choose('#count', 'count', Number);
        choose('#level', 'level', normalizeLevel);
        choose('#rounds', 'rounds', Number);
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
            if (!this.controller?.isOnline) return this.playAgain();
            $('#result').close();
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => this.showLog());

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
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled || !this.canUse()) return;
            this.act(button.dataset.act);
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const segment = (id, optionsMap, current) => {
            $(id).innerHTML = Object.entries(optionsMap).map(([value, label]) =>
                `<button data-value="${value}" ${id === '#level' ? `data-level="${value}"` : ''} role="radio" aria-checked="${value === String(current)}" class="${value === String(current) ? 'on' : ''}">${label}</button>`).join('');
        };
        segment('#count', COUNTS, this.settings.count);
        segment('#level', LEVELS, this.settings.level);
        segment('#rounds', ROUNDS, this.settings.rounds);
    }

    renderTitleArt() {
        $('#title-art').innerHTML = `${cardHtml('9S', { cls: 'fan fan-0', pips: true })}${cardHtml('1H', { cls: 'fan fan-1', pips: true })}`;
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping;
    }

    // 自分が操作できるか（再生が終わっていて、ゲームが終わっていない）
    canAct() {
        const view = this.view;
        return !!view && this.idle() && view.phase !== 'end' && view.you !== null;
    }

    // ほかの席の「もう1枚」「勝負」を見せているだけで、自分はまだ選べるか（子は同時に進めるので、待たせない）
    // このとき自分の札と回は、画面と今の状態で同じ
    choosingMeanwhile() {
        const view = this.view;
        if (!view || view.you === null || view.phase !== 'play' || !view.legal.stand) return false;
        const others = e => (e.type === 'hit' || e.type === 'stand') && e.seat !== view.you;
        return !!this.current && others(this.current) && this.queue.every(others);
    }

    // 操作のボタンを使えるか
    canUse() {
        return this.canAct() || this.choosingMeanwhile();
    }

    act(type) {
        const { legal } = this.view;
        if (!legal[type]) {
            music.play('error');
            return;
        }
        // seen は、どの回の結果を見て「次へ」を押したか（オンラインで、遅れて届いた「次へ」が次の回の結果を飛ばさないように）
        this.controller?.send(type === 'next' ? { type, seen: this.view.round } : { type });
        this.renderActions(); // 再生の途中に押したときも、すぐボタンを片付ける
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        this.recordLocalResult(this.view); // 勝敗は、結果の窓を待たずに記録する（窓が出る前に戻っても残る）
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.queue.push(...fresh);
        if (this.timer === null) this.pump();
    }

    // イベントを1つ再生し、間を置いて次へ。なくなったらビューにそろえる
    pump() {
        this.timer = null;
        if (!this.controller) return;
        if (this.queue.length === 0) {
            this.current = null;
            this.display = this.fromView(this.view);
            this.render();
            this.afterIdle();
            return;
        }
        const event = this.queue.shift();
        this.current = event;
        let delay;
        this.stepping = true; // 描いているあいだは、操作を受け付けない見た目にする
        try {
            delay = this.step(event);
        } finally {
            this.stepping = false;
        }
        if (delay === null) return;
        // たまった出来事（CPU がまとめて進めたとき）は、速く流す
        const wait = this.queue.length > 8 ? delay * 0.4 : delay;
        if (wait === 0) return this.pump();
        Motion.read(delay);
        this.timer = setTimeout(() => this.pump(), wait);
    }

    fromView(view) {
        return { ...structuredClone(view), says: null };
    }

    // イベントの状態に、席の吹き出し（says）を足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, says: null, ...change };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const before = this.display;
        this.playSound(event);
        switch (event.type) {
        case 'shuffle':
            this.display = this.withState(event);
            this.render();
            if (this.view.round > 0 && before && before.round > 0) this.toast('山札をシャッフルしました');
            return STEP_MS.shuffle;
        case 'round':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.round;
        case 'deal': {
            this.display = this.withState(event);
            this.render();
            const count = this.flyNew(before, this.display);
            return STEP_MS.deal + count * 130;
        }
        case 'hit': {
            this.display = this.withState(event, { says: { seat: event.seat, text: 'もう1枚' } });
            this.render();
            const count = this.flyNew(before, this.display);
            return STEP_MS.hit + Math.max(0, count - 1) * 120;
        }
        case 'stand':
            this.display = this.withState(event, { says: { seat: event.seat, text: '勝負' } });
            this.render();
            return STEP_MS.stand;
        case 'parentTurn':
            this.display = this.withState(event);
            this.render();
            this.toast(event.seat === this.view.you ? 'あなた（親）の番です' : `親（${this.view.players[event.seat].name}）の番です`);
            return STEP_MS.parentTurn;
        case 'reveal':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.reveal;
        case 'settle':
            this.display = this.withState(event);
            this.render();
            if (this.view.you !== null) this.toast(this.settleText(event.state.players[this.view.you]));
            // 最後の回は「次のラウンド」がないので、清算を読めるだけ待ってから結果を出す
            if (this.queue[0]?.type !== 'end') return STEP_MS.settle;
            this.lastSettle = event;
            return STEP_MS.final;
        case 'timeup':
            this.display = this.withState(event);
            this.render();
            this.toast('時間切れです');
            return STEP_MS.timeup;
        case 'end':
            this.display = this.withState(event);
            this.render();
            this.showResult();
            return null;
        default:
            return 0;
        }
    }

    // 新しく置かれた札を、山札から飛ばす。飛ばした枚数を返す
    flyNew(before, after) {
        if (!before || reducedMotion()) return 0;
        const known = new Set(positionsOf(before).map(item => item.pos));
        const fresh = positionsOf(after).filter(item => !known.has(item.pos));
        const from = rectOf($('#shoe'));
        fresh.forEach((item, i) => {
            const target = $(`[data-pos="${item.pos}"]`);
            fly(backHtml(), from, rectOf(target), { delay: i * 130, hide: target, size: rectOf(target) });
        });
        return fresh.length;
    }

    settleText(me) {
        return `${OUTCOME_TEXT[me.outcome]}（${signed(me.delta)}）`;
    }

    // 出来事の音。自分のことは大きく、ほかの席は控えめ
    playSound(event) {
        const you = this.view.you;
        const mine = event.seat === you;
        switch (event.type) {
        case 'shuffle': return music.play('shuffle');
        case 'deal': return music.play('draw');
        case 'hit': return music.play('draw');
        case 'stand': return mine ? music.play('select') : undefined;
        case 'parentTurn': return music.play('notify');
        case 'reveal': return music.play('notify');
        case 'settle': {
            const me = you === null ? null : event.state.players[you];
            if (!me) return undefined;
            return music.play(me.delta > 0 ? 'gain' : me.delta < 0 ? 'pay' : 'cancel');
        }
        case 'end': {
            const mineRank = event.ranking.find(r => r.seat === you);
            if (!mineRank) return music.play('notify');
            return music.play(mineRank.rank === 1 ? 'win' : 'lose');
        }
        default: return undefined;
        }
    }

    // ---- ヒント ----

    // ヒントを出した場面。ほかの子の操作では変わらない（回・段階・自分の札の枚数）
    hintKey() {
        const view = this.view;
        return `${view?.round}/${view?.phase}/${view?.players?.[view.you]?.cards.length}`;
    }

    showHint() {
        if (!this.canUse()) return;
        const advice = adviceFromView(this.view);
        if (!advice) return;
        const { command, win } = advice;
        music.play('select');
        this.hint = { key: this.hintKey(), command };
        const pct = (v) => `${Math.round(v * 100)}%`;
        this.toast(command.type === 'next' ? '次のラウンドへ進みましょう'
            : `出た札を数えると「${ACTION_LABELS[command.type]}」がおすすめ（勝つ見込み：${win.hit === null ? '' : `引く ${pct(win.hit)}・`}勝負 ${pct(win.stand)}）`);
        this.renderActions();
    }

    // おすすめのボタンに .recommended を付ける。自分の札か回が変わったら消す
    markHint() {
        const can = this.canUse() && suggestFromView(this.view) !== null;
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || hint.key !== this.hintKey()) {
            this.hint = null;
            return;
        }
        if (!can) return;
        $(`#actions [data-act="${hint.command.type}"]`)?.classList.add('recommended');
    }

    // 再生が終わったあと
    afterIdle() {
        const can = this.canAct();
        const acting = can && (this.view.legal.stand || this.view.legal.next);
        this.renderHand();
        this.renderActions();
        // 自分が操作できるようになったら知らせる
        if (acting && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = !!acting;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult();
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderDealer();
        this.renderSeats();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#turn-info').textContent = d.phase === 'end' ? '結果' : `${d.round} / ${d.rules.rounds} 回戦`;
    }

    saysHtml(seat) {
        const says = this.display.says;
        return says && says.seat === seat ? `<span class="says">${escapeHtml(says.text)}</span>` : '';
    }

    cardsHtml(cards, prefix, { pips = false } = {}) {
        return cards.map((card, i) => (card
            ? cardHtml(card, { attrs: `data-pos="${prefix}-${i}"`, pips })
            : backHtml('', `data-pos="${prefix}-${i}"`))).join('');
    }

    // 親の表示と山札（札の飛んでくる元）
    renderDealer() {
        const d = this.display;
        const parent = d.players[d.parent];
        const who = parent.id === this.view.you ? 'あなた' : escapeHtml(parent.name);
        $('#dealer').innerHTML = `<span class="d-parent"><b class="badge">親</b><span class="d-name">${who}</span></span>
            <span id="shoe" class="shoe" role="img" aria-label="山札の残り ${d.deckLeft}枚" title="山札の残り">${backHtml('tiny')}<b>${d.deckLeft}</b></span>`;
    }

    // 勝負のあとの結果の札のように、手の名前と増減を出す
    outcomeHtml(p) {
        if (!p.outcome) return '';
        return `<span class="outcome ${p.outcome}">${OUTCOME_TEXT[p.outcome]} ${signed(p.delta)}</span>`;
    }

    seatState(p) {
        const d = this.display;
        if (d.revealed) return `<b class="h-total">${handName(p.cards)}</b>`;
        if (p.done) return '<span class="s-note ok">勝負</span>';
        if (d.phase === 'play' && p.id === d.parent && !d.parentTurn) return '<span class="s-note">子を待っています</span>';
        return '<span class="s-note">考え中<span class="thinking" aria-hidden="true"><i></i><i></i><i></i></span></span>';
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you;
        const others = d.players.filter(p => p.id !== you);
        $('#seats').dataset.n = others.length;
        $('#seats').innerHTML = others.map(p => {
            const waiting = d.phase === 'play' && !p.done && (p.id !== d.parent || d.parentTurn);
            return `<div class="seat ${p.id === d.parent ? 'is-parent' : ''} ${waiting ? 'active' : ''}" data-seat="${p.id}">
                <div class="s-head"><span class="s-name">${p.id === d.parent ? '<b class="badge">親</b>' : ''}${escapeHtml(p.name)}</span><span class="s-pts" title="ポイント">${signed(p.total)}</span></div>
                <div class="s-body"><div class="mini-cards">${this.cardsHtml(p.cards, `p${p.id}`)}</div>
                    <div class="h-info">${this.seatState(p)}</div>${this.outcomeHtml(p)}</div>
                ${this.saysHtml(p.id)}
            </div>`;
        }).join('');
    }

    renderMe() {
        const d = this.display;
        const you = this.view.you;
        if (you === null) {
            $('#me').className = 'me';
            $('#me').innerHTML = '<span class="me-name">観戦中</span>';
            return;
        }
        const me = d.players[you];
        const waiting = d.phase === 'play' && !me.done && (you !== d.parent || d.parentTurn);
        $('#me').className = `me ${waiting ? 'active' : ''}`;
        $('#me').innerHTML = `${you === d.parent ? '<b class="badge">親</b>' : ''}<span class="me-name">${escapeHtml(me.name)}</span>${this.saysHtml(you)}
            <span class="me-info"><span class="s-pts" title="ポイント">${signed(me.total)}</span></span>`;
    }

    // 自分の札（自分には見える）と、合計
    renderHand() {
        const d = this.display;
        if (!d) return;
        const you = this.view.you;
        const box = $('#hand');
        if (you === null) {
            box.innerHTML = '';
            return;
        }
        const me = d.players[you];
        if (me.cards.length === 0) {
            box.innerHTML = '';
            return;
        }
        const hand = evaluate(me.cards);
        const special = hand.kind !== 'normal';
        box.innerHTML = `<div class="hand-box ${me.done ? 'done' : ''}">
            <div class="mini-cards">${this.cardsHtml(me.cards, `p${you}`, { pips: true })}</div>
            <div class="h-info"><b class="h-total ${special ? 'special' : ''}">${handName(me.cards)}</b>
                <span class="h-sum">下1桁 ${hand.digit}</span>${this.outcomeHtml(me)}</div>
        </div>`;
    }

    // 終局の盤を見ている間の、操作の欄（観戦者には「もう一度」を出さない）
    renderEndActions() {
        const spectator = [this.view.you, this.view.seat].includes(null);
        const again = spectator ? '' : '<button type="button" class="btn primary" data-end="again">もう一度</button>';
        this.actionsHtml = null;
        $('#actions').innerHTML = `<button type="button" class="btn secondary" data-end="result">結果</button>${again}`;
    }

    renderActions() {
        // 終局の盤を見ている間は、「結果」と「もう一度」を出す
        if (this.view?.phase !== 'end') this.resultClosed = false;
        else if (this.resultClosed) return this.renderEndActions();
        const view = this.view;
        const d = this.display;
        if (!view || !d) return;
        let html = '';
        if (this.canUse()) {
            const { legal } = view;
            if (legal.stand) {
                html = ['hit', 'stand'].map(type =>
                    `<button class="btn ${type === 'hit' ? 'secondary' : 'primary'}" data-act="${type}" ${legal[type] ? '' : 'disabled'}>${ACTION_LABELS[type]}</button>`).join('');
            } else if (legal.next) {
                html = `<button class="btn primary" data-act="next">${ACTION_LABELS.next}</button>`;
            } else if (view.phase === 'play') {
                const me = view.players[view.you];
                html = `<span class="act-label muted">${me.done ? 'ほかの人を待っています' : view.you === view.parent ? '子が選び終えるのを待っています' : 'ほかの人を待っています'}</span>`;
            } else {
                html = '<span class="act-label muted">ほかの人を待っています</span>';
            }
        } else if (this.idle() && view.phase !== 'end') {
            html = '<span class="act-label muted">進んでいます</span>';
        }
        // 同じ中身なら描き直さない（ほかの子が進むたびに作り直すと、押している途中の押下が効かなくなる）
        if (html !== this.actionsHtml) $('#actions').innerHTML = html;
        this.actionsHtml = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    showLog() {
        $('#log').innerHTML = (this.view?.logs ?? []).map(line => `<li>${escapeHtml(line)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。1位なら勝ち、1位が同点なら引き分け、ほかは負け
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        const mine = view.ranking.find(r => r.seat === view.you);
        const tied = view.ranking.filter(r => r.rank === 1).length > 1;
        recordResult({ game: GAME, id, outcome: mine.rank !== 1 ? 'loss' : tied ? 'draw' : 'win' });
    }

    showResult() {
        const view = this.view;
        if (view.phase !== 'end') return;
        this.recordLocalResult(view);
        if ($('#result').open || this.resultClosed) return;
        const you = view.you;
        const mine = view.ranking.find(r => r.seat === you);
        $('#result-title').textContent = resultTitle(mine, view.ranking);
        // 最後の回の増減（再開した直後などで分からないときは出さない）
        const lastNet = (p) => p?.delta;
        const lastHtml = (seat) => {
            const net = lastNet(this.lastSettle?.state?.players?.[seat]);
            return Number.isFinite(net) ? `<span class="r-last">最後 ${signed(net)}</span>` : '';
        };
        $('#result-list').innerHTML = view.ranking.map(({ seat, rank, total }) => `<li class="${rank === 1 ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <b class="r-rank">${rank}位</b>
            <span class="r-name">${escapeHtml(view.players[seat].name)}</span>
            ${lastHtml(seat)}<span class="r-how"><small class="${total >= 0 ? 'plus' : 'minus'}">${signed(total)}</small></span></li>`).join('');
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
    }
}
