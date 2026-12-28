/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 当てる手は、相手の伏せた札を押してから、下の数を押す
 */

import { MIN_PLAYERS, MAX_PLAYERS, VALUES, tileId, colorName, BLACK, WHITE } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { tileHtml } from './art.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'hidden-row';
const SETTINGS_KEY = 'hidden-row.settings';
const START_KEY = `${SETTINGS_KEY}.start`;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (value) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(Number(value)) || 2));
const valueOf = (id) => id >> 1;

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), count: clampCount(saved.count ?? 2) };
    } catch {
        return { level: 'normal', count: 2 };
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
        this.pick = null;   // 選んだ相手の札 { target, index }
        this.hint = null;
        this.seen = null;   // 音のための、直前に描いた状態
        this.bar = null;
        this.barKey = null;
        this.logLines = [];
        this.logSeen = 0;
        this.online = new NetplayLobby({
            title: 'アルゴ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1200,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [{ key: 'cpuLevel', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }],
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
        $('#title-art').innerHTML = [[BLACK, 1], [WHITE, null], [BLACK, null], [WHITE, 7], [BLACK, null]].map(([color, value]) => tileHtml(color, value)).join('');
        renderHelpPictures($('#help'));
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
            controller = new LocalGameController(setup, {
                onUpdate: () => this.onUpdate(),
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

    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        else document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.pick = null;
        this.hint = null;
        this.seen = null;
        this.lookedAt = null; // オンラインの再戦は同じコントローラーなので、前の対局の「盤を見る」を忘れる
        this.barKey = null;
        this.logLines = [];
        this.logSeen = 0;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.onUpdate();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const cpus = Array.from({ length: this.settings.count - 1 }, (_, i) => ({ name: `CPU${i + 1}`, isCPU: true }));
        this.startGame({ players: [{ name: currentUser() || 'あなた', isCPU: false }, ...cpus], options: {}, level: this.settings.level });
    }

    // 「もう一度」：終わった対局を始めたときの設定で始める
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = loadSettings(START_KEY);
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        this.view = null;
        this.stopBar();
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
        choose('#level', 'level', normalizeLevel);
        choose('#count', 'count', clampCount);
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
            this.online.rematch();
        });
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result').addEventListener('close', () => {
            if ($('#result').open || this.view?.phase !== 'end') return;
            this.lookedAt = this.controller;
            this.render();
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
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });
        $('#hint').addEventListener('click', () => this.showHint());
        $('#seats').addEventListener('click', (event) => {
            const tile = event.target.closest('button[data-index]');
            if (tile && !tile.disabled) this.select(Number(tile.dataset.target), Number(tile.dataset.index));
        });
        $('#mine').addEventListener('click', (event) => {
            const tile = event.target.closest('button[data-index]');
            if (tile && !tile.disabled) this.send({ type: 'reveal', index: Number(tile.dataset.index) });
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button');
            if (!button || button.disabled) return;
            const { value, act, end } = button.dataset;
            // 操作した直後の2回目の押しは、同じ場所に出た次のボタンに当たるので捨てる（キーボードは detail が 0）
            if (event.detail > 0 && performance.now() - this.sentAt < 400) return;
            if (end === 'result') return $('#result').showModal();
            if (end === 'again') return $('#again').click();
            if (act === 'stop') return this.send({ type: 'stop' });
            if (value !== undefined && this.pick) this.send({ type: 'guess', ...this.pick, value: Number(value) });
        });
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const segment = (id, options, current) => {
            $(id).innerHTML = options.map(([value, label]) =>
                `<button data-value="${value}" ${id === '#level' ? `data-level="${value}"` : ''} role="radio" aria-checked="${String(value) === String(current)}" class="${String(value) === String(current) ? 'on' : ''}">${label}</button>`).join('');
        };
        segment('#count', Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => [MIN_PLAYERS + i, `${MIN_PLAYERS + i}人`]), this.settings.count);
        segment('#level', Object.entries(LEVELS), this.settings.level);
    }

    // ---- 操作 ----

    canAct() {
        const view = this.view;
        return !!view && view.phase !== 'end' && view.you !== null && view.turn === view.you;
    }

    canGuess() {
        return this.canAct() && (this.view.phase === 'guess' || this.view.phase === 'decide');
    }

    select(target, index) {
        if (!this.canGuess()) return;
        music.play('select');
        this.pick = { target, index };
        this.render();
    }

    send(command) {
        if (!this.canAct()) return;
        this.pick = null;
        this.hint = null;
        this.sentAt = performance.now();
        this.controller.send(command);
    }

    hintText(command) {
        if (command.type === 'stop') return '止める';
        if (command.type === 'reveal') return `自分の左から${command.index + 1}番目を表にする`;
        return `${this.view.players[command.target].name}の左から${command.index + 1}番目を「${command.value}」`;
    }

    // おすすめの印は読み上げに伝わらないので、文でも知らせる（画面には出さない）
    sayHint(text) {
        const el = $('#hint-say');
        el.textContent = `おすすめ：${text}`;
        clearTimeout(this.sayTimer);
        this.sayTimer = setTimeout(() => { el.textContent = ''; }, 4000);
    }

    showHint() {
        if (!this.canAct() || this.controller.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        if (command.type === 'guess') this.pick = { target: command.target, index: command.index };
        this.sayHint(this.hintText(command));
        this.render();
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        const view = this.controller.getView();
        this.view = view;
        this.collectLogs();
        this.recordLocalResult(view);
        const before = this.seen;
        this.seen = { turn: view.turn, last: view.last?.seq ?? 0, phase: view.phase };
        // 相手の札が表になったら、選び直し
        if (this.pick && view.players[this.pick.target]?.row[this.pick.index]?.open !== false) this.pick = null;
        if (before && before.last !== this.seen.last) this.pick = null;
        this.render();
        if (before) this.effects(before, view);
        this.timeBar(view);
        if (view.phase === 'end' && !$('#result').open) this.showResult();
    }

    effects(before, view) {
        const last = view.last;
        if (last && last.seq !== before.last) {
            if (last.kind === 'hit') music.play('capture');
            else if (last.kind === 'miss') music.play('pay');
            else music.play('place');
            if (last.kind === 'hit') this.bump(`#seats button[data-target="${last.target}"][data-index="${last.index}"]`);
        }
        if (view.phase === 'end' && before.phase !== 'end' && view.you !== null) music.play(view.winners.includes(view.you) ? 'win' : 'lose', { delay: 0.3 });
        else if (view.phase !== 'end' && view.turn === view.you && before.turn !== view.turn) music.play('turn', { delay: 0.3 });
    }

    bump(selector) {
        const el = document.querySelector(selector);
        if (!el || !Motion.enabled()) return;
        Motion.pulse(el, { scale: 1.2 });
    }

    collectLogs() {
        const view = this.view;
        const added = Math.min(view.logCount - this.logSeen, view.logs.length);
        if (added > 0) this.logLines.push(...view.logs.slice(-added));
        this.logSeen = view.logCount;
    }

    // 持ち時間の残り（オンライン対戦のときだけ期限がある）
    timeBar(view) {
        const key = view.deadline && view.phase !== 'end' ? String(view.deadline) : null;
        if (key === this.barKey) return;
        this.stopBar();
        this.barKey = key;
        if (!key) return;
        $('#window').hidden = false;
        this.bar = $('#window i').animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: view.turnMs, easing: 'linear', fill: 'forwards' });
    }

    stopBar() {
        this.bar?.cancel();
        this.bar = null;
        this.barKey = null;
        $('#window').hidden = true;
    }

    // ---- 描く ----

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : escapeHtml(this.view.players[seat].name);
    }

    // この色の数が、自分に見えている札にあるか
    visible(color, value) {
        const id = tileId(color, value);
        const view = this.view;
        return view.drawn?.id === id || view.players.some(p => p.row.some(t => t.id === id));
    }

    rowHtml(p, mine, hint) {
        const view = this.view;
        const last = view.last;
        return p.row.map((tile, index) => {
            const value = tile.id === null ? null : valueOf(tile.id);
            const hidden = !tile.open;
            const usable = mine ? this.canAct() && view.phase === 'penalty' && hidden : this.canGuess() && hidden;
            const picked = !mine && this.pick?.target === p.id && this.pick.index === index;
            const recommended = hint && mine && hint.type === 'reveal' && hint.index === index;
            // 直前に変わった札：当てられた札・自分で表にした札・列に入った札
            const fresh = !!last && ((last.kind === 'hit' && last.target === p.id && last.index === index)
                || (last.kind === 'reveal' && last.seat === p.id && last.index === index)
                || (last.seat === p.id && last.added === index));
            const cls = [tile.open ? 'open' : '', picked ? 'pick' : '', recommended || (picked && hint?.type === 'guess') ? 'recommended' : '', fresh ? 'fresh' : ''].join(' ');
            const label = `${mine ? '自分' : p.name}の左から${index + 1}番目、${colorName(tile.color)}の${value === null ? '伏せ札' : value}${tile.open ? '（表）' : ''}`;
            return tileHtml(tile.color, value, {
                tag: 'button', cls, label: escapeHtml(label),
                attrs: `data-target="${p.id}" data-index="${index}" ${usable ? '' : 'disabled'}`
            });
        }).join('');
    }

    render() {
        const view = this.view;
        if (!view) return;
        const can = this.canAct();
        const hint = can && this.hint && this.hint.at === this.controller.game?.commands.length ? this.hint.command : null;
        if (!hint) this.hint = null;
        const me = view.you === null ? null : view.players[view.you];

        $('#mode-info').textContent = view.phase === 'end' ? '終了' : can ? 'あなたの番' : `${view.players[view.turn].name}の番`;
        const count = view.players.length;
        const others = Array.from({ length: me ? count - 1 : count }, (_, i) => view.players[me ? (view.you + i + 1) % count : i]);
        $('#seats').dataset.count = String(others.length);
        $('#seats').innerHTML = others.map(p => `<div class="seat ${view.phase !== 'end' && view.turn === p.id ? 'active' : ''} ${p.alive ? '' : 'out'}" data-seat="${p.id}">
            <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span><span class="s-left">${p.alive ? `伏せ ${p.row.filter(t => !t.open).length}枚` : '脱落'}</span></div>
            <div class="row-tiles">${this.rowHtml(p, false, hint)}</div></div>`).join('');

        $('#message').innerHTML = this.messageHtml(view);
        const drawn = view.drawn && view.phase !== 'end'
            ? `<span class="label">${view.turn === view.you ? '引いた札' : `${this.nameOf(view.turn)}の引いた札`}</span>${tileHtml(view.drawn.color, view.drawn.id === null ? null : valueOf(view.drawn.id))}`
            : '<span class="label">引いた札はありません</span>';
        $('#drawn').innerHTML = `${drawn}<span class="deck">山 ${view.deckCount}枚</span>`;
        $('#mine').className = `mine ${view.phase !== 'end' && view.you !== null && view.turn === view.you ? 'active' : ''}`;
        $('#mine').innerHTML = me ? `<div class="s-head"><span class="s-name">あなたの列</span><span class="s-left">${me.alive ? '赤い線の札は表' : '脱落'}</span></div><div class="row-tiles">${this.rowHtml(me, true, hint)}</div>` : '<div class="s-head">観戦しています</div>';
        $('#hint').hidden = Boolean(this.controller.isOnline);
        $('#hint').disabled = !can;
        this.renderActions(hint);
    }

    messageHtml(view) {
        if (view.phase === 'end') return `<div><b>${view.winners.map(seat => this.nameOf(seat)).join('・')}</b>の勝ち</div>`;
        const lines = [];
        const last = view.last;
        if (last) {
            const who = `<b>${this.nameOf(last.seat)}</b>`;
            if (last.kind === 'hit' || (last.kind === 'miss' && last.target !== null)) {
                lines.push(`${who}が<b>${this.nameOf(last.target)}</b>の左から${last.index + 1}番目を「${last.value}」→ <b class="${last.kind}">${last.kind === 'hit' ? '当たり' : 'はずれ'}</b>`);
            } else if (last.kind === 'miss') lines.push(`${who}は時間切れ`);
            else if (last.kind === 'stop') lines.push(`${who}は止めた`);
            else lines.push(`${who}は${colorName(last.color)}の ${last.value} を表にした`);
        }
        if (view.turn !== view.you) lines.push(`<b>${this.nameOf(view.turn)}</b>が考えています`);
        else if (view.phase === 'penalty') lines.push('はずれ。自分の伏せ札を1枚選んで表にします');
        else if (view.phase === 'decide') lines.push('当たり。続けて当てるか、止めるかを選びます');
        else lines.push(this.pick ? '数を押して言い当てます' : '相手の伏せ札を押します');
        return lines.map(line => `<div>${line}</div>`).join('');
    }

    renderActions(hint) {
        const view = this.view;
        const label = (text) => `<span class="act-label">${text}</span>`;
        const stop = view.phase === 'decide' && this.canAct()
            ? `<button type="button" class="btn secondary ${hint?.type === 'stop' ? 'recommended' : ''}" data-act="stop">止める</button>` : '';
        let html;
        if (view.phase === 'end') {
            html = this.lookedAt && this.lookedAt === this.controller
                ? '<button type="button" class="btn secondary" data-end="result">結果</button>' + (view.you === null ? '' : '<button type="button" class="btn primary" data-end="again">もう一度</button>')
                : label('終わりました');
        } else if (!this.canAct()) html = label(view.you === null ? '観戦しています' : 'ほかの人の番です');
        else if (view.phase === 'penalty') html = label('下の自分の札を押します');
        else if (this.pick) {
            const tile = view.players[this.pick.target].row[this.pick.index];
            const pad = Array.from({ length: VALUES }, (_, v) => {
                const no = this.visible(tile.color, v) || tile.not.includes(v);
                const mark = hint?.type === 'guess' && hint.value === v ? 'recommended' : '';
                return `<button type="button" class="num ${tile.color === BLACK ? 'black' : 'white'} ${mark}" data-value="${v}" ${no ? 'disabled' : ''}>${v}</button>`;
            }).join('');
            html = `<div class="pad" aria-label="${colorName(tile.color)}の数">${pad}</div>${stop}`;
        } else html = stop || label('相手の伏せ札を押して、数を選びます');
        $('#actions').innerHTML = html;
    }

    // ---- 結果 ----

    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return;
        const view = this.view;
        $('#result-title').textContent = view.you !== null && view.winners.includes(view.you) ? '勝ち！' : `${view.winners.map(id => view.players[id].name).join('・')}の勝ち`;
        $('#result-note').textContent = '最後まで伏せ札が残った人の勝ち';
        const order = [...view.winners, ...[...view.outOrder].reverse()];
        $('#result-list').innerHTML = order.map((seat, i) => {
            const p = view.players[seat];
            return `<li class="${view.winners.includes(seat) ? 'winner' : ''} ${seat === view.you ? 'mine' : ''}"><span class="r-place">${i + 1}位</span><span class="r-name">${escapeHtml(p.name)}</span><span class="r-card">${p.alive ? `伏せ ${p.row.filter(t => !t.open).length}枚` : '全部表'}</span></li>`;
        }).join('');
        // 観戦している人には「もう一度」を出さない
        $('#again').hidden = view.you === null;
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
