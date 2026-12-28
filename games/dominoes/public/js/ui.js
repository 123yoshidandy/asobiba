/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 場は、牌の列（左端から右端へ、折り返しながら並べる）。ほかの人の席は上に横に並べ、自分の手札は下に立てて置く
 */

import { tileText, handPoints, armsOpen, openEnds, SIDE_NAMES } from './game.js';
import { LEVELS, normalizeLevel, suggestFromView } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { tileHtml, endHtml, startHtml, backHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'dominoes';
const SETTINGS_KEY = 'dominoes.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const COUNTS = { 2: '2人', 3: '3人', 4: '4人' };
const SPINNER = { off: 'なし', on: 'あり' };
const FIVES = { off: '1局勝負', on: 'オールファイブ' };
// タイトルでは、四方に伸ばすとオールファイブを1つの列で選ぶ
const RULES = { off: '1本の列', on: '四方に', fives: 'オールファイブ' };
// 再生の間（ミリ秒）
const STEP_MS = { deal: 650, play: 560, pass: 850 };
const SIDE_ARROWS = { L: '◀ ', R: '▶ ', U: '▲ ', D: '▼ ' };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { count: [2, 3, 4].includes(saved.count) ? saved.count : 4, level: normalizeLevel(saved.level), spinner: saved.spinner === 'on' ? 'on' : 'off', fives: saved.fives === 'on' ? 'on' : 'off' };
    } catch {
        return { count: 4, level: 'normal', spinner: 'off', fives: 'off' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// パスで全員に分かった、持っていない目
const missingHtml = (p) => (p.missing?.length ? `<span class="s-missing" title="パスで分かった、持っていない目">なし ${p.missing.join(' ')}</span>` : '');

const options = (map) => Object.entries(map).map(([value, label]) => ({ value, label }));

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.display = null;    // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];        // まだ再生していないイベント
        this.timer = null;
        this.lastSeq = 0;
        this.picked = null;     // 出すために選んだ牌
        this.lastPlayed = null; // 直前に置かれた牌（次に誰かが置くまで、印を残す）
        this.resultShown = false;
        this.paused = false;    // 局の結果を見ている間は、再生を止める
        this.hint = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ドミノ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: 2,
            maxPlayers: 4,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: options(LEVELS) },
                { key: 'spinner', label: '四方に伸ばす', options: options(SPINNER) },
                { key: 'fives', label: '勝負', options: options(FIVES) }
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
        if ($('#hand-result').open) $('#hand-result').close();
        this.couldAct = false;
        this.resultShown = false;
        this.view = this.controller.getView();
        this.lastPlayed = this.view.events.filter(e => e.type === 'play').at(-1)?.tile ?? null;
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は再生しない
        this.display = this.fromView(this.view);
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.dealIn();
        this.afterIdle();
        this.announceStart();
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // 始めの知らせ。開始の出来事は再生しないので、場が空なら、ここで出す
    announceStart() {
        const view = this.view;
        const deal = view.events.find(e => e.type === 'deal');
        if (!deal || view.phase !== 'play' || view.table.length > 0) return;
        const name = deal.first === view.you ? 'あなた' : view.players[deal.first].name;
        this.toast(deal.opener ? `${name}から始めます。最初の1枚は ${tileText(deal.opener)}` : `${name}から始めます`);
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level, spinner, fives } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { ...(spinner === 'on' && { spinner: true }), ...(fives === 'on' && { fives: true }) }, level });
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
        clearTimeout(this.timer);
        this.timer = null;
        this.lastPlayed = null;
        this.resultShown = false;
        this.paused = false;
        ['#result', '#hand-result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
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
        $('#rule').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            const { value } = button.dataset;
            this.settings.fives = value === 'fives' ? 'on' : 'off';
            if (value !== 'fives') this.settings.spinner = value === 'on' ? 'on' : 'off'; // オールファイブの前の選びは残す
            saveSettings(this.settings);
            this.renderSetup();
        });
        // 局の結果を閉じたら、続きを再生する
        $('#hand-result').addEventListener('close', () => {
            if (!this.paused) return;
            this.paused = false;
            this.pump();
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
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        $('#result-board').addEventListener('click', () => $('#result').close());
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
        $('#hand').addEventListener('click', (event) => {
            const tile = event.target.closest('.tile[data-tile]');
            if (tile) this.pickTile(tile.dataset.tile);
        });
        $('#board').addEventListener('click', (event) => {
            const end = event.target.closest('.end[data-side]');
            if (end) this.pickSide(end.dataset.side);
        });
        $('#actions').addEventListener('click', (event) => {
            // 終局のあと、盤の画面に出すボタン
            if (event.target.closest('button[data-act="again"]')) return $('#again').click();
            if (event.target.closest('button[data-act="result"]')) return this.showResult();
            const button = event.target.closest('button[data-act="play"]');
            if (!button || button.disabled || !this.canAct()) return;
            if (this.picked) this.playPicked(button.dataset.side);
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const segment = (id, map, current) => {
            $(id).innerHTML = Object.entries(map).map(([value, label]) =>
                `<button data-value="${value}" ${id === '#level' ? `data-level="${value}"` : ''} role="radio" aria-checked="${value === String(current)}" class="${value === String(current) ? 'on' : ''}">${label}</button>`).join('');
        };
        segment('#count', COUNTS, this.settings.count);
        segment('#level', LEVELS, this.settings.level);
        segment('#rule', RULES, this.settings.fives === 'on' ? 'fives' : this.settings.spinner);
    }

    // タイトルの絵：つながった3枚の牌
    renderTitleArt() {
        $('#title-art').innerHTML = [['24', 2, 4], ['14', 4, 1], ['16', 1, 6]].map(([tile, a, b]) => tileHtml(tile, { a, b })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    // 自分の番で、操作できるか
    canAct() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.you !== null && view.turn === view.you;
    }

    // tile を出せる側（L・R・U・D）
    sidesOf(tile) {
        return this.view.legal.moves.filter(m => m.tile === tile).map(m => m.side);
    }

    pickTile(tile) {
        if (!this.canAct()) return;
        const sides = this.sidesOf(tile);
        if (sides.length === 0) {
            music.play('error');
            const opener = this.view.legal.moves[0]?.tile;
            this.toast(this.view.table.length === 0 && opener ? `最初は ${tileText(opener)} を出します` : '列の端の目とつながっていません');
            return;
        }
        // 選んだ牌をもう一度押したら出す（出せる側が1つのとき）
        if (this.picked === tile) {
            if (sides.length === 1) return this.playPicked(sides[0]);
            music.play('error');
            this.toast(`置く側（${sides.map(s => SIDE_NAMES[s]).join('・')}）を選んでください`);
            return;
        }
        music.play('select');
        this.picked = tile;
        this.renderPick();
    }

    // 列の端を押す：選んだ牌がそこに出せれば出す。選んでいなければ、そこに出せる牌が1つのときに選ぶ
    pickSide(side) {
        if (!this.canAct()) return;
        if (this.picked && this.sidesOf(this.picked).includes(side)) return this.playPicked(side);
        const tiles = [...new Set(this.view.legal.moves.filter(m => m.side === side).map(m => m.tile))];
        if (tiles.length === 1) {
            music.play('select');
            this.picked = tiles[0];
            return this.renderPick();
        }
        music.play('error');
        this.toast(tiles.length === 0 ? 'そこには出せる牌がありません' : '出す牌を選んでください');
    }

    playPicked(side) {
        const tile = this.picked;
        if (!tile || !this.sidesOf(tile).includes(side)) return;
        this.picked = null;
        this.controller?.send({ type: 'play', tile, side });
    }

    renderPick() {
        this.renderBoard();
        this.renderHand();
        this.renderActions();
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.queue.push(...fresh);
        if (this.timer === null && !this.paused) this.pump();
    }

    // イベントを1つ再生し、間を置いて次へ。なくなったらビューにそろえる
    pump() {
        this.timer = null;
        if (!this.controller) return;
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
        return { ...structuredClone(view), says: null, fresh: this.freshTiles() };
    }

    // イベントの状態に、自分の手札と、席の吹き出し（says）・置かれたばかりの牌（fresh）を足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: event.hand ?? [], says: null, fresh: this.freshTiles(), ...change };
    }

    freshTiles() {
        return this.lastPlayed ? [this.lastPlayed] : [];
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        const name = (seat) => (seat === you ? 'あなた' : this.view.players[seat].name);
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.lastPlayed = null;
            this.display = this.withState(event);
            this.render();
            this.dealIn();
            this.toast(event.opener ? `${name(event.first)}から始めます（${tileText(event.opener)}）` : `第${event.round}局：${name(event.first)}から始めます`);
            return STEP_MS.deal;
        case 'play': {
            const from = event.seat === you ? rectOf($(`#hand .tile[data-tile="${event.tile}"]`)) : rectOf(this.seatEl(event.seat));
            this.lastPlayed = event.tile;
            this.display = this.withState(event);
            this.render();
            const target = $(`#board .tile[data-tile="${event.tile}"]`);
            fly(tileHtml(event.tile, { a: event.a, b: event.b }), from, rectOf(target), { hide: target, size: rectOf(target) });
            if (event.scored) this.toast(`${name(event.seat)}に${event.scored}点`);
            return STEP_MS.play;
        }
        case 'pass':
            this.display = this.withState(event, { says: { seat: event.seat, text: 'パス' } });
            this.render();
            this.toast(`${name(event.seat)}は出せる牌がなくてパス`);
            return STEP_MS.pass;
        case 'handEnd':
            this.display = this.withState(event);
            this.render();
            this.showHandResult(event);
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
        case 'pass': return music.play(mine ? 'cancel' : 'notify');
        case 'end': {
            const rank = event.ranking.find(r => r.seat === you)?.rank;
            if (rank === undefined) return music.play('notify');
            return music.play(rank === 1 ? 'win' : 'lose');
        }
        }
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
    }

    // おすすめの牌・端・ボタンに .recommended を付ける。盤面が進んだら消す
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
        $(`#board .end[data-side="${c.side}"]`)?.classList.add('recommended');
        const buttons = document.querySelectorAll('#actions [data-act="play"]');
        (buttons.length === 1 ? buttons[0] : $(`#actions [data-act="play"][data-side="${c.side}"]`))?.classList.add('recommended');
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-seat="${seat}"]`);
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
        if (!can || !this.sidesOf(this.picked).length) this.picked = null;
        // 出せる牌が1種類だけなら、選んだ状態にしておく
        if (can) {
            const tiles = [...new Set(this.view.legal.moves.map(m => m.tile))];
            if (tiles.length === 1) this.picked = tiles[0];
        }
        this.renderPick();
        // 自分が操作できるようになったら知らせる
        if (can && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = can;
        if (this.view.phase !== 'end') this.resultShown = false;
        else if (!this.resultShown) this.showResult();
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderSeats();
        this.renderBoard();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        const you = this.view.you;
        $('#turn-info').textContent = d.phase === 'end' ? '結果' : d.turn === you ? 'あなたの番' : `${d.players[d.turn].name}の番`;
    }

    saysHtml(seat) {
        const says = this.display.says;
        return says && says.seat === seat ? `<span class="says">${escapeHtml(says.text)}</span>` : '';
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you ?? 0;
        const count = d.players.length;
        const skip = this.view.you === null ? 0 : 1;
        const others = Array.from({ length: count - skip }, (_, i) => d.players[(you + skip + i) % count]);
        $('#seats').innerHTML = others.map(p => {
            const active = d.phase === 'play' && d.turn === p.id;
            return `<div class="seat ${active ? 'active' : ''}" data-seat="${p.id}">
                <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${d.fives ? `<b class="s-score" aria-label="得点${p.score}">${p.score}点</b>` : ''}${active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : ''}</div>
                <div class="s-info"><span class="s-count" aria-label="残り${p.count}枚">${backHtml('tiny')}<b>${p.count}</b></span>${p.points !== null ? `<span class="s-points">${p.points}点</span>` : missingHtml(p)}</div>
                ${this.saysHtml(p.id)}
            </div>`;
        }).join('');
    }

    // 場：牌の列を、左端から右端へ、折り返しながら並べる。両端の目の印は、出せるときに光る
    renderBoard() {
        const d = this.display;
        if (!d) return;
        const can = this.canAct();
        const moves = can ? this.view.legal.moves : [];
        const mark = (side) => {
            const mine = moves.some(m => m.side === side);
            const target = this.picked && moves.some(m => m.side === side && m.tile === this.picked);
            return { cls: `${mine ? 'mine' : ''} ${target ? 'target' : ''}`, attrs: mine ? 'role="button"' : '' };
        };
        const endOf = (side, pip) => {
            const { cls, attrs } = mark(side);
            return endHtml(pip, side, { cls, attrs: `${attrs} data-label="${SIDE_NAMES[side]}" aria-label="${SIDE_NAMES[side]}の端：${pip}"` });
        };
        const tileOfEntry = (entry) => {
            const spinner = entry.tile === d.spinner;
            const html = tileHtml(entry.tile, { a: entry.a, b: entry.b, cls: `${d.fresh.includes(entry.tile) ? 'fresh' : ''}${spinner ? ' spinner' : ''}` });
            return spinner ? html.replace('aria-label="', 'aria-label="軸の') : html;
        };
        const over = d.phase === 'end';
        let html;
        let arms = [];
        if (d.table.length === 0) {
            html = startHtml(mark('R'));
        } else {
            const tiles = d.table.map(tileOfEntry);
            html = over ? tiles.join('') : endOf('L', d.ends[0]) + tiles.join('') + endOf('R', d.ends[1]);
            // 軸の上下の列は、本線の上と下の段に、軸から外へ向かって左から並べる
            if (d.arms && armsOpen(d.table, d.spinner)) {
                const pips = Object.fromEntries(openEnds(d.table, d).map(e => [e.side, e.pip]));
                arms = ['U', 'D'].map(side => ({
                    side,
                    count: d.arms[side].length + 2,
                    html: `<div class="arm" role="group" aria-label="軸の${SIDE_NAMES[side]}の列"><span class="arm-name">軸の${SIDE_NAMES[side]}</span>${d.arms[side].map(tileOfEntry).join('')}${over ? '' : endOf(side, pips[side])}</div>`
                }));
                html = arms[0].html + `<div class="main-line">${html}</div>` + arms[1].html;
            }
        }
        // 数に合わせて、1段に並べる枚数を決める（牌の大きさは CSS が決める）
        const n = d.table.length + 2;
        const all = n + arms.reduce((sum, arm) => sum + arm.count, 0);
        const k = all <= 8 ? 4 : all <= 15 ? 5 : all <= 24 ? 6 : 8;
        const rows = arms.length
            ? [n, ...arms.map(arm => arm.count)].reduce((sum, c) => sum + Math.ceil(c / k), 0)
            : Math.ceil(n / k) + (n > 8 ? 0 : 1);
        $('#board').style.setProperty('--k', k);
        $('#board').style.setProperty('--rows', rows);
        $('#board').innerHTML = html;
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
        const active = d.phase === 'play' && d.turn === you;
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${this.saysHtml(you)}
            <span class="me-info">${d.fives ? `<span class="s-points">得点 <b>${me.score}</b>/${d.fives.target}</span>` : ''}<span class="s-points">残りの点 <b>${handPoints(d.hand)}</b></span></span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const can = this.canAct();
        const playable = (tile) => this.view.legal.moves.some(m => m.tile === tile);
        $('#hand').className = `hand ${can ? 'playable' : ''}`;
        // 7枚より多いときは、2段までは牌を細くし、24px より細くなるときは段を増やす
        const fit = Math.max(7, Math.floor((($('#hand').clientWidth || 340) + 4) / 28));
        $('#hand').style.setProperty('--cols', Math.min(fit, Math.max(7, Math.ceil(d.hand.length / 2))));
        $('#hand').innerHTML = d.hand.map(tile => {
            const cls = [can && !playable(tile) ? 'disabled' : '', tile === this.picked ? 'picked' : ''].join(' ');
            return tileHtml(tile, { cls, vertical: true, attrs: can ? 'role="button"' : '' });
        }).join('');
    }

    renderActions() {
        const view = this.view;
        const d = this.display;
        if (!view || !d) return;
        let html = '';
        if (view.phase === 'end' && d.phase === 'end') {
            const spectator = Boolean(this.controller?.lobby?.spectator);
            html = `${spectator ? '' : '<button class="btn primary" data-act="again">もう一度</button>'}<button class="btn secondary" data-act="result">結果</button>`;
        } else if (this.canAct()) {
            const sides = this.picked ? this.sidesOf(this.picked) : [];
            if (sides.length > 1 && view.arms) {
                const pips = Object.fromEntries(openEnds(view.table, view).map(e => [e.side, e.pip]));
                html = sides.map(side => `<button class="btn primary side" data-act="play" data-side="${side}" aria-label="${SIDE_NAMES[side]}に出す（端は${pips[side]}）">${SIDE_ARROWS[side]}${SIDE_NAMES[side]}<small>${pips[side]}</small></button>`).join('');
            } else if (sides.length === 1) {
                html = `<button class="btn primary" data-act="play" data-side="${sides[0]}">出す</button>`;
            } else if (sides.length === 2) {
                const [left, right] = view.ends;
                html = `<button class="btn primary" data-act="play" data-side="L">◀ 左に出す<small>${left}</small></button>
                    <button class="btn primary" data-act="play" data-side="R">右に出す ▶<small>${right}</small></button>`;
            } else {
                html = '<span class="act-label">出す牌を選んでください</span>';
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

    // オールファイブの局の結果（全員の残りの牌と得点）
    showHandResult(event) {
        const you = this.view.you;
        const players = event.state.players;
        $('#hand-title').textContent = `第${event.round}局の結果`;
        const taker = event.winner === you ? 'あなた' : players[event.winner]?.name;
        $('#hand-note').textContent = event.winner === null
            ? '詰まり。残りの点が並んだので、点は入りません'
            : `${event.reason === 'out' ? `${taker}が出し切りました` : `詰まり。残りの点が少ない${taker}の勝ちです`}（+${event.bonus}点）`;
        $('#hand-list').innerHTML = players.map((p, seat) => `<li class="${seat === event.winner ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(p.name)}</span>
            <span class="r-how">${p.score}点</span>
            <span class="r-tiles">${event.remaining[seat].map(tile => tileHtml(tile, { cls: 'mini' })).join('')}</span></li>`).join('');
        this.paused = true;
        if (!$('#hand-result').open) $('#hand-result').showModal();
    }

    showResult() {
        const view = this.view;
        if (view.phase !== 'end') return;
        this.recordLocalResult(view);
        this.resultShown = true;
        if ($('#result').open) return;
        const you = view.you;
        const mine = view.ranking.find(r => r.seat === you);
        const allTied = view.winners.length === view.players.length;
        $('#result-title').textContent = !mine ? '結果' : allTied ? '引き分け' : mine.rank === 1 ? (view.winners.length > 1 ? '同点で1位' : 'あなたの勝ち') : `あなたは${mine.rank}位`;
        $('#result-note').textContent = view.fives ? `先に${view.fives.target}点に達した人の勝ちです` : view.reason === 'out'
            ? '手札を出し切った人の勝ちです'
            : 'だれも出せなくなりました（詰まり）。残りの点が少ない人の勝ちです';
        $('#result-list').innerHTML = view.ranking.map(({ seat, rank }) => {
            const p = view.players[seat];
            const how = view.fives ? `${p.score}点` : p.status === 'out' ? '出し切り' : `${p.points}点`;
            const tiles = p.remaining.map(tile => tileHtml(tile, { cls: 'mini' })).join('');
            return `<li class="${rank === 1 ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
                <b class="r-rank">${rank}位</b>
                <span class="r-name">${escapeHtml(p.name)}</span>
                <span class="r-how ${p.status}">${how}</span>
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
