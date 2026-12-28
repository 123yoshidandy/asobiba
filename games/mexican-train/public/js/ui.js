/**
 * 画面（タイトル・ゲーム・局の結果・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 場は、列の見出しと牌の並びを1本ずつ縦に並べる（ほかの人の列・メキシカン・トレイン・自分の列）。自分の手札は下に立てて置く
 */

import { handPoints, MEXICAN, CHICKEN, ROUND_CHOICES, normalizeVariant } from './game.js';
import { LEVELS, normalizeLevel, suggestFromView } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { tileHtml, backHtml, hubHtml, trackHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'mexican-train';
const SETTINGS_KEY = 'mexican-train.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const COUNTS = { 2: '2人', 3: '3人', 4: '4人' };
const VARIANT_LABELS = { mexican: 'メキシカン', [CHICKEN]: 'チキンフット' };
const ROUND_LABELS = { 1: '1局', 4: '4局', 13: '13局' };
// 再生の間（ミリ秒）
const STEP_MS = { deal: 700, play: 560, draw: 650, pass: 850, roundEnd: 900 };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
// data-train の文字列を、列の id（席の番号か 'M'。チキンフットの枝は 'a1' など）に戻す
const trainIdOf = (text) => (/^\d+$/.test(text) ? Number(text) : text);
const branchName = (id) => `枝${id.slice(1)}`;

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return {
            count: [2, 3, 4].includes(saved.count) ? saved.count : 4,
            level: normalizeLevel(saved.level),
            rounds: ROUND_CHOICES.includes(saved.rounds) ? saved.rounds : 1,
            variant: normalizeVariant(saved.variant)
        };
    } catch {
        return { count: 4, level: 'normal', rounds: 1, variant: 'mexican' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

const options = (map) => Object.entries(map).map(([value, label]) => ({ value, label }));

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.display = null;    // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];        // まだ再生していないイベント
        this.timer = null;
        this.paused = false;    // 局の結果を見ている間は、再生を止める
        this.lastSeq = 0;
        this.picked = null;     // 出すために選んだ牌
        this.hint = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'メキシカン・トレイン',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: 2,
            maxPlayers: 4,
            settings: [
                { key: 'variant', label: 'ルール', options: options(VARIANT_LABELS) },
                { key: 'level', label: 'CPU の強さ', options: options(LEVELS) },
                { key: 'rounds', label: '局数', options: options(ROUND_LABELS) }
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
        this.picked = null;
        this.queue = [];
        this.paused = false;
        this.couldAct = false;
        this.scroll = {};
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
        const { count, level, rounds, variant } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { rounds, variant }, level });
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
        this.paused = false;
        ['#result', '#round-dialog', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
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
        choose('#variant', 'variant', normalizeVariant);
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
        // 「次へ」でも、Esc や「戻る」でも、窓が閉じたら1回だけ先へ進める
        $('#round-next').addEventListener('click', () => $('#round-dialog').close());
        $('#round-dialog').addEventListener('close', () => {
            if ($('#round-dialog').open || !this.controller || !this.paused) return;
            this.paused = false;
            this.pump();
        });
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => this.showLog());

        // ダイアログは外側のタップと「閉じる」で閉じる（結果は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result' || dialog.id === 'round-dialog') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#hint').addEventListener('click', () => this.showHint());
        $('#hand').addEventListener('click', (event) => {
            const tile = event.target.closest('.tile[data-tile]');
            if (tile) this.pickTile(tile.dataset.tile);
        });
        $('#tracks').addEventListener('click', (event) => {
            const track = event.target.closest('.track[data-train]');
            if (track) this.pickTrain(trainIdOf(track.dataset.train));
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act="play"]');
            if (!button || button.disabled || !this.canAct()) return;
            if (this.picked) this.playPicked(trainIdOf(button.dataset.train));
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const segment = (id, map, current, extra = '') => {
            $(id).innerHTML = Object.entries(map).map(([value, label]) =>
                `<button data-value="${value}" ${extra ? `data-${extra}="${value}"` : ''} role="radio" aria-checked="${value === String(current)}" class="${value === String(current) ? 'on' : ''}">${label}</button>`).join('');
        };
        segment('#count', COUNTS, this.settings.count);
        segment('#level', LEVELS, this.settings.level, 'level');
        segment('#rounds', ROUND_LABELS, this.settings.rounds);
        segment('#variant', VARIANT_LABELS, this.settings.variant);
    }

    // タイトルの絵：エンジンから伸びる、つながった3枚の牌
    renderTitleArt() {
        $('#title-art').innerHTML = hubHtml(12) + [['12-5', 12, 5], ['5-9', 5, 9], ['9-9', 9, 9]].map(([tile, a, b]) => tileHtml(tile, { a, b })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping;
    }

    // 自分の番で、操作できるか
    canAct() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.you !== null && view.turn === view.you;
    }

    // tile を出せる列
    trainsOf(tile) {
        return this.view.legal.moves.filter(m => m.tile === tile).map(m => m.train);
    }

    trainLabel(id) {
        if (this.view.variant === CHICKEN) return branchName(id);
        return id === MEXICAN ? 'メキシカン・トレイン' : id === this.view.you ? 'あなたの列' : `${this.view.players[id].name}の列`;
    }

    // 出せない理由
    whyNot() {
        const open = this.view.openDouble;
        if (open !== null && this.view.variant === CHICKEN) return `鶏の足がそろうまで、${branchName(open)}にだけ出せます`;
        if (open !== null) return `ダブルが開いています。${this.trainLabel(open)}に出せる牌を出します`;
        return '出せる列の端とつながっていません';
    }

    pickTile(tile) {
        if (!this.canAct()) return;
        const trains = this.trainsOf(tile);
        if (trains.length === 0) {
            music.play('error');
            this.toast(this.whyNot());
            return;
        }
        // 選んだ牌をもう一度押したら出す（出せる列が1つのとき）
        if (this.picked === tile) {
            if (trains.length === 1) return this.playPicked(trains[0]);
            music.play('error');
            this.toast(this.view.variant === CHICKEN ? '光っている枝を押して、出す枝を選んでください' : '光っている列を押して、出す列を選んでください');
            return;
        }
        music.play('select');
        this.picked = tile;
        this.renderPick();
    }

    // 列を押す：選んだ牌がそこに出せれば出す。選んでいなければ、そこに出せる牌が1種類のときに選ぶ
    pickTrain(train) {
        if (!this.canAct()) return;
        if (this.picked && this.trainsOf(this.picked).includes(train)) return this.playPicked(train);
        const tiles = [...new Set(this.view.legal.moves.filter(m => m.train === train).map(m => m.tile))];
        if (tiles.length === 1) {
            music.play('select');
            this.picked = tiles[0];
            return this.renderPick();
        }
        music.play('error');
        if (tiles.length === 0) {
            const open = this.view.openDouble;
            this.toast(open !== null && open !== train ? this.whyNot() : 'その列には、今出せる牌がありません');
        } else {
            this.toast('出す牌を選んでください');
        }
    }

    playPicked(train) {
        const tile = this.picked;
        if (!tile || !this.trainsOf(tile).includes(train)) return;
        this.picked = null;
        this.controller?.send({ type: 'play', tile, train });
    }

    renderPick() {
        this.renderTracks();
        this.renderHand();
        this.renderActions();
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        this.recordLocalResult(this.view); // 勝敗は、結果の窓を待たずに記録する（窓が出る前に戻っても残る）
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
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

    fromView(view) {
        return { ...structuredClone(view), says: null, fresh: [] };
    }

    // イベントの状態に、自分の手札と、席の吹き出し（says）・置かれたばかりの牌（fresh）を足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: event.hand ?? [], says: null, fresh: [], ...change };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        const name = (seat) => (seat === you ? 'あなた' : this.view.players[seat].name);
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event);
            this.render();
            this.dealIn();
            this.toast(`${event.state.rounds > 1 ? `第${event.round + 1}局（エンジン ${event.engine}）　` : ''}${name(event.first)}から始めます`);
            return STEP_MS.deal;
        case 'play': {
            const from = event.seat === you ? rectOf($(`#hand .tile[data-tile="${event.tile}"]`)) : rectOf(this.seatElement(event.seat));
            this.display = this.withState(event, { fresh: [event.tile] });
            this.scrollEnd(event.train);
            this.render();
            if (this.display.variant === CHICKEN) this.showTrack(event.train);
            const target = $(`.track[data-train="${event.train}"] .tile[data-tile="${event.tile}"]`);
            fly(tileHtml(event.tile, { a: event.a, b: event.b }), from, rectOf(target), { hide: target, size: rectOf(target) });
            if (event.double) this.toast(this.display.variant === CHICKEN ? `${name(event.seat)}：ぞろ目。足を3枚受けます` : `${name(event.seat)}：ダブル。続けてもう1枚`);
            return STEP_MS.play;
        }
        case 'draw': {
            const before = this.display?.hand ?? [];
            this.display = this.withState(event, { says: { seat: event.seat, text: '引いた' } });
            this.render();
            const added = event.seat === you ? this.display.hand.find(tile => !before.includes(tile)) : null;
            const to = event.seat === you ? rectOf($(`#hand .tile[data-tile="${added}"]`)) : rectOf(this.seatElement(event.seat));
            fly(backHtml(), rectOf($('#status .st-pile')), to);
            this.toast(`${name(event.seat)}は出せる牌がなく、山札から1枚引きました`);
            return STEP_MS.draw;
        }
        case 'pass':
            this.display = this.withState(event, { says: { seat: event.seat, text: 'パス' } });
            this.render();
            this.toast(this.display.variant === CHICKEN ? `${name(event.seat)}は出せないのでパス` : `${name(event.seat)}は出せないのでパス。自分の列に目印が付きます`);
            return STEP_MS.pass;
        case 'roundEnd':
            this.display = this.withState(event);
            this.render();
            if (event.final) return STEP_MS.roundEnd;
            this.showRoundResult(event);
            return null;
        case 'end':
            this.display = this.withState(event);
            this.render();
            this.showResult();
            return null;
        default:
            return 0;
        }
    }

    // 出来事の音。自分の牌は置く、ほかの人の手は notify
    playSound(event) {
        const you = this.view.you;
        const mine = event.seat === you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'play': return music.play(mine ? 'place' : 'notify');
        case 'draw': return mine ? music.play('draw') : undefined;
        case 'pass': return music.play(mine ? 'cancel' : 'notify');
        case 'roundEnd': return event.final ? undefined : music.play('notify');
        case 'end': {
            const rank = event.ranking.find(r => r.seat === you)?.rank;
            if (rank === undefined) return music.play('notify');
            return music.play(rank === 1 ? 'win' : 'lose');
        }
        }
    }

    // ほかの人の牌が出てくる場所（チキンフットは、上の席の札）
    seatElement(seat) {
        return $(`#seats [data-seat="${seat}"]`) ?? $(`.track[data-train="${seat}"] .t-head`);
    }

    // チキンフットの枝は増えるので、縦に送って見せる
    showTrack(id) {
        const root = $('#tracks');
        const row = root.querySelector(`.track[data-train="${id}"]`);
        if (!row) return;
        const top = row.offsetTop - root.offsetTop;
        if (top < root.scrollTop) root.scrollTop = top;
        else if (top + row.offsetHeight > root.scrollTop + root.clientHeight) root.scrollTop = top + row.offsetHeight - root.clientHeight;
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canAct()) return;
        const command = suggestFromView(this.view);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.view.moves, command };
        this.picked = command.tile;
        this.renderPick();
        if (this.view.variant === CHICKEN) this.showTrack(command.train);
    }

    // おすすめの牌・列・ボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canAct();
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || hint.at !== this.view?.moves || !can) {
            this.hint = null;
            return;
        }
        const c = hint.command;
        $(`#hand .tile[data-tile="${c.tile}"]`)?.classList.add('recommended');
        $(`#tracks .track[data-train="${c.train}"]`)?.classList.add('recommended');
        const buttons = document.querySelectorAll('#actions [data-act="play"]');
        (buttons.length === 1 ? buttons[0] : null)?.classList.add('recommended');
    }

    // 配った手札を、左から順に置く
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#hand .tile').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(260), delay: Motion.ms(i * 30), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    // 再生が終わったあと：選んでいた牌を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const can = this.canAct();
        if (!can || !this.trainsOf(this.picked).length) this.picked = null;
        // 出せる牌が1種類だけなら、選んだ状態にしておく
        if (can) {
            const tiles = [...new Set(this.view.legal.moves.map(m => m.tile))];
            if (tiles.length === 1) this.picked = tiles[0];
        }
        this.renderPick();
        // 出せる枝が画面の外なら、見えるところへ送る
        if (can && this.view.variant === CHICKEN) this.showTrack(this.view.legal.moves[0].train);
        // 自分が操作できるようになったら知らせる
        if (can && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = can;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult();
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderStatus();
        this.renderTracks();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        const you = this.view.you;
        $('#turn-info').textContent = d.phase === 'end' ? '結果' : d.turn === you ? 'あなたの番' : `${d.players[d.turn]?.name ?? ''}の番`;
    }

    // 局・エンジン・山札・自分の残りの点
    renderStatus() {
        const d = this.display;
        const you = this.view.you;
        const mine = you === null ? '' : `<span class="st-mine">残り<b>${handPoints(d.hand)}</b>点</span>`;
        $('#status').innerHTML = `${d.rounds > 1 ? `<span class="st-round">第${d.round + 1}局<small>/${d.rounds}</small></span>` : ''}
            <span class="st-engine">エンジン${hubHtml(d.engine)}</span>
            <span class="st-pile" aria-label="山札 ${d.boneyard}枚">${backHtml('tiny')}山札<b>${d.boneyard}</b></span>${mine}`;
    }

    // 次の再生で端まで送る列（牌が増えた列は、右端が見えるように）
    scrollEnd(train) {
        this.scroll ??= {};
        this.scroll[train] = { atEnd: true };
    }

    saysHtml(seat) {
        const says = this.display.says;
        return says && says.seat === seat ? `<span class="says">${escapeHtml(says.text)}</span>` : '';
    }

    // 列：ほかの人 → メキシカン・トレイン → 自分、の順に縦に並べる（自分の列が手札の近く）
    renderTracks() {
        const d = this.display;
        if (!d) return;
        const root = $('#tracks');
        const chicken = d.variant === CHICKEN;
        root.classList.toggle('chicken', chicken);
        const top = root.scrollTop;
        // 描き直しても、見ていた位置（端まで見ていた列は、端）を保つ
        this.scroll ??= {};
        root.querySelectorAll('.track').forEach(row => {
            const scroller = row.querySelector('.t-scroll');
            const id = row.dataset.train;
            if (this.scroll[id]?.atEnd) return;
            this.scroll[id] = { left: scroller.scrollLeft, atEnd: scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 4 };
        });
        const you = this.view.you;
        const seats = d.players.map(p => p.id);
        const others = you === null ? seats : Array.from({ length: seats.length - 1 }, (_, i) => seats[(you + 1 + i) % seats.length]);
        const order = chicken ? d.trains.map(t => t.id) : [...others, MEXICAN, ...(you === null ? [] : [you])];
        this.renderSeats();
        const can = this.canAct();
        const moves = can ? this.view.legal.moves : [];
        $('#tracks').style.setProperty('--rows', order.length);
        root.innerHTML = order.map(id => {
            const train = d.trains.find(t => t.id === id);
            const p = chicken || id === MEXICAN ? null : d.players[id];
            const mine = moves.some(m => m.train === id);
            const target = !!this.picked && moves.some(m => m.train === id && m.tile === this.picked);
            const active = d.phase === 'play' && p && d.turn === id;
            const title = chicken ? branchName(id) : p ? escapeHtml(p.name) : 'メキシカン・トレイン';
            const foot = chicken && d.openDouble === id;
            const meta = p ? `${you === null || id !== you ? `<span class="t-count" aria-label="残り${p.count}枚">${backHtml('tiny')}<b>${p.count}</b></span>` : ''}${d.rounds > 1 ? `<span class="t-total">計${p.total}点</span>` : ''}` : '';
            return trackHtml({
                id, title, meta: foot ? `<span class="t-total">足あと${d.toes}枚</span>` : meta, says: p ? this.saysHtml(id) : '', tiles: train.tiles, engine: chicken ? train.from : d.engine, end: train.end,
                marker: train.marker, open: d.openDouble === id, openLabel: chicken ? 'ぞろ目' : 'ダブル',
                cls: `${id === MEXICAN ? 'mexican' : ''} ${id === you ? 'me' : ''} ${active ? 'active' : ''} ${mine ? 'mine' : ''} ${target ? 'target' : ''}`,
                fresh: d.fresh, endCls: `${mine ? 'mine' : ''} ${target ? 'target' : ''}`,
                endAttrs: `aria-label="${chicken ? title : p ? `${escapeHtml(p.name)}の列` : 'メキシカン・トレイン'}の端：${train.end}"`
            }).replace('class="track', mine ? 'role="button" class="track' : 'class="track');
        }).join('');
        root.querySelectorAll('.track').forEach(row => {
            const scroller = row.querySelector('.t-scroll');
            const saved = this.scroll[row.dataset.train];
            scroller.scrollLeft = !saved || saved.atEnd ? scroller.scrollWidth : saved.left;
            if (saved?.atEnd) delete this.scroll[row.dataset.train];
        });
        root.scrollTop = chicken ? top : 0;
    }

    // チキンフットは自分の列がないので、全員の残りの枚数などを上に並べる
    renderSeats() {
        const d = this.display;
        const bar = $('#seats');
        bar.hidden = d.variant !== CHICKEN;
        if (bar.hidden) {
            bar.innerHTML = '';
            return;
        }
        const you = this.view.you;
        bar.innerHTML = d.players.map(p => `<span class="seat ${d.turn === p.id ? 'active' : ''}" data-seat="${p.id}"><span class="seat-name">${p.id === you ? 'あなた' : escapeHtml(p.name)}</span>${backHtml('tiny')}<b>${p.count}</b>${d.rounds > 1 ? `<small>計${p.total}</small>` : ''}${this.saysHtml(p.id)}</span>`).join('');
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const can = this.canAct();
        const playable = (tile) => this.view.legal.moves.some(m => m.tile === tile);
        const n = d.hand.length;
        const rows = n <= 16 ? 2 : n <= 27 ? 3 : 4;
        $('#hand').style.setProperty('--hk', Math.max(1, Math.ceil(n / rows)));
        $('#hand').style.setProperty('--hrows', Math.max(1, Math.min(rows, n)));
        $('#hand').className = `hand ${can ? 'playable' : ''}`;
        $('#hand').innerHTML = d.hand.map(tile => {
            const cls = [can && !playable(tile) ? 'disabled' : '', tile === this.picked ? 'picked' : ''].join(' ');
            return tileHtml(tile, { cls, vertical: true, attrs: can ? 'role="button"' : '' });
        }).join('');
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
        const d = this.display;
        if (!view || !d) return;
        let html = '';
        if (this.canAct()) {
            const trains = this.picked ? this.trainsOf(this.picked) : [];
            const open = view.openDouble === null ? '' : `<span class="act-note">${view.variant === CHICKEN ? `鶏の足：あと${view.toes}枚` : 'ダブルが開いています'}</span>`;
            if (trains.length === 1) {
                html = `${open}<button class="btn primary" data-act="play" data-train="${trains[0]}">出す<small>${escapeHtml(this.trainLabel(trains[0]))}</small></button>`;
            } else if (trains.length > 1) {
                html = `${open}<span class="act-label">光っている${view.variant === CHICKEN ? '枝' : '列'}を押して出す</span>`;
            } else {
                html = `${open}<span class="act-label">出す牌を選んでください</span>`;
            }
        } else if (this.idle() && view.phase === 'play') {
            html = `<span class="act-label muted">${escapeHtml(view.players[view.turn].name)}の番</span>`;
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    showLog() {
        $('#log').innerHTML = (this.view?.logs ?? []).map(line => `<li>${escapeHtml(line)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    // 局の終わり（局数が2以上のとき）：この局の点と、ここまでの合計
    showRoundResult(event) {
        const view = this.view;
        const you = view.you;
        const state = event.state;
        this.paused = true;
        $('#round-title').textContent = `第${event.round + 1}局の結果`;
        $('#round-note').textContent = event.reason === 'out'
            ? `${event.out === you ? 'あなた' : state.players[event.out].name}が手札を出し切りました`
            : 'だれも出せなくなりました（詰まり）。手札の目の合計が点になります';
        const order = [...state.players].sort((a, b) => a.roundPoints - b.roundPoints || a.id - b.id);
        $('#round-list').innerHTML = order.map(p => {
            const tiles = p.remaining.map(tile => tileHtml(tile, { cls: 'mini' })).join('');
            return `<li class="${event.winners.includes(p.id) ? 'winner' : ''} ${p.id === you ? 'mine' : ''}">
                <span class="r-name">${escapeHtml(p.name)}</span>
                <span class="r-how ${p.status}">${p.status === 'out' ? '出し切り　0点' : `${p.roundPoints}点`}</span>
                <span class="r-total">合計<b>${p.total}</b>点</span>
                <span class="r-tiles">${tiles}</span></li>`;
        }).join('');
        $('#round-next').textContent = `第${event.round + 2}局へ`;
        $('#round-dialog').showModal();
    }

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
        const view = this.view;
        if (view.phase !== 'end') return;
        this.recordLocalResult(view);
        if ($('#result').open || this.resultClosed) return;
        const you = view.you;
        const mine = view.ranking.find(r => r.seat === you);
        const allTied = view.winners.length === view.players.length;
        const multi = view.rounds > 1;
        $('#result-title').textContent = !mine ? '結果' : allTied ? '引き分け' : mine.rank === 1 ? (view.winners.length > 1 ? '同点で1位' : 'あなたの勝ち') : `あなたは${mine.rank}位`;
        $('#result-note').textContent = multi
            ? `${view.rounds}局の合計が少ない人の勝ちです`
            : view.reason === 'out'
                ? '手札を出し切った人の勝ちです'
                : 'だれも出せなくなりました（詰まり）。残りの点が少ない人の勝ちです';
        $('#result-list').innerHTML = view.ranking.map(({ seat, rank }) => {
            const p = view.players[seat];
            const perRound = multi ? `<span class="r-rounds">各局：${view.history.map(h => h.points[seat]).join('・')}</span>` : '';
            const how = multi ? `合計${p.total}点` : p.status === 'out' ? '出し切り' : `${p.total}点`;
            const tiles = p.remaining.map(tile => tileHtml(tile, { cls: 'mini' })).join('');
            return `<li class="${rank === 1 ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
                <b class="r-rank">${rank}位</b>
                <span class="r-name">${escapeHtml(p.name)}</span>
                <span class="r-how ${multi ? '' : p.status}">${how}</span>
                ${perRound}
                <span class="r-tiles">${tiles}</span></li>`;
        }).join('');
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
