/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import { MIN_PLAYERS, MAX_PLAYERS, TILES, DICE, STAR, faceValue, faceLabel } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { dieSvg, dieName, tileHtml, goneHtml } from './art.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'dice-harvest';
const SETTINGS_KEY = 'dice-harvest.settings';
const START_KEY = `${SETTINGS_KEY}.start`;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (value) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(Number(value)) || 3));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), count: clampCount(saved.count ?? 3) };
    } catch {
        return { level: 'normal', count: 3 };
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
        this.hint = null;
        this.seen = null;   // 音と動きのための、直前に描いた状態
        this.bar = null;
        this.barKey = null;
        this.logLines = [];
        this.logSeen = 0;
        this.online = new NetplayLobby({
            title: 'ヘックメック',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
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
        $('#title-art').innerHTML = `<div class="t-tiles">${[22, 26, 30, 34].map(t => tileHtml(t)).join('')}</div><div class="t-dice">${[STAR, 5, 4, STAR, 3].map(f => `<span class="die">${dieSvg(f)}</span>`).join('')}</div>`;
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
        this.hint = null;
        this.lookedAt = null;   // 前の対局で結果の窓を閉じた印を持ち越さない（再戦は同じコントローラー）
        this.seen = null;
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
        if (loadStartSettings(START_KEY)) {
            const chosen = this.settings;
            this.settings = loadSettings(START_KEY);
            try {
                this.newGame();
            } finally {
                this.settings = chosen;
            }
            return;
        }
        this.newGame();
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
            this.renderActions();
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
        $('#rolled').addEventListener('click', (event) => {
            const die = event.target.closest('button[data-face]');
            if (die && !die.disabled) this.send({ type: 'keep', face: Number(die.dataset.face) });
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button');
            if (!button || button.disabled) return;
            const { act, from, end } = button.dataset;
            if (end === 'result') return $('#result').showModal();
            if (end === 'again') return $('#again').click();
            if (act) this.send(act === 'steal' ? { type: 'steal', from: Number(from) } : { type: act });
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

    send(command) {
        if (!this.canAct()) return;
        this.hint = null;
        this.controller.send(command);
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
        this.sayHint(this.hintText(command));
        this.render();
    }

    hintText(command) {
        switch (command.type) {
        case 'roll': return 'もう一度振る';
        case 'keep': return `${dieName(command.face)}を取り置く`;
        case 'take': return `${this.view.takable} のタイルを取る`;
        case 'steal': return 'タイルを奪う';
        default: return '';
        }
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        const view = this.controller.getView();
        this.view = view;
        this.collectLogs();
        this.recordLocalResult(view);
        const before = this.seen;
        this.seen = { turn: view.turn, rolled: view.rolled.join(''), kept: view.kept.length, last: view.last?.seq ?? 0, phase: view.phase };
        this.render();
        if (before) this.effects(before, view);
        this.timeBar(view);
        if (view.phase === 'end' && !$('#result').open) this.showResult();
    }

    // 変わったことに合わせて、音と動きを出す
    effects(before, view) {
        if (view.last && view.last.seq !== before.last) {
            if (view.last.kind === 'bust') music.play('pay');
            else music.play(view.last.kind === 'steal' ? 'capture' : 'gain');
        } else if (view.rolled.length > 0 && view.rolled.join('') !== before.rolled) {
            music.play('dice');
            this.shake();
        } else if (view.kept.length > before.kept) music.play('place');
        if (view.phase === 'end' && before.phase !== 'end' && view.you !== null) music.play(view.winners.includes(view.you) ? 'win' : 'lose', { delay: 0.3 });
        else if (view.turn === view.you && before.turn !== view.turn) music.play('turn', { delay: 0.3 });
    }

    shake() {
        if (!Motion.enabled()) return;
        document.querySelectorAll('#rolled .die').forEach((el, i) => {
            Motion.track(el.animate([{ transform: 'translateY(-18px) rotate(-90deg)', opacity: 0.2 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(320), delay: Motion.ms(i * 30), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' }), Motion.ms(320 + i * 30));
        });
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

    render() {
        const view = this.view;
        if (!view) return;
        const can = this.canAct();
        const hint = can && this.hint && this.hint.at === this.controller.game?.commands.length ? this.hint.command : null;
        if (!hint) this.hint = null;

        $('#mode-info').textContent = view.phase === 'end' ? '終了' : can ? 'あなたの番' : `${view.players[view.turn].name}の番`;
        $('#seats').innerHTML = view.players.map(p => `<div class="seat ${view.phase !== 'end' && view.turn === p.id ? 'active' : ''} ${p.id === view.you ? 'mine' : ''} ${view.winners.includes(p.id) ? 'winner' : ''}" data-seat="${p.id}">
            <span class="s-info"><span class="s-name">${escapeHtml(p.name)}</span><span class="s-points"><b>${p.points}</b>点・${p.count}枚</span></span>
            ${p.top === null ? '' : tileHtml(p.top, { cls: view.stealable.includes(p.id) ? 'take' : '' })}</div>`).join('');
        $('#board').innerHTML = TILES.map(t => (view.center.includes(t) ? tileHtml(t, { cls: can && view.takable === t ? 'take' : '' }) : goneHtml(t))).join('');
        $('#message').innerHTML = this.messageHtml(view);
        $('#kept').innerHTML = Array.from({ length: DICE }, (_, i) => `<span class="die">${dieSvg(view.kept[i] ?? 0)}</span>`).join('');
        $('#total').innerHTML = `合計 <b>${view.total}</b>`;
        $('#rolled').innerHTML = view.phase === 'pick'
            ? view.rolled.map(face => {
                const usable = view.pickable.includes(face);
                const label = `${dieName(face)}を取り置く（合計 ${view.total + faceValue(face) * view.rolled.filter(f => f === face).length}）`;
                return `<button type="button" class="die ${usable ? '' : 'used'} ${hint?.type === 'keep' && hint.face === face ? 'recommended' : ''}" data-face="${face}" ${usable && can ? '' : 'disabled'} aria-label="${usable ? label : `${faceLabel(face)}は選べません`}">${dieSvg(face)}</button>`;
            }).join('')
            : '';
        $('#hint').hidden = Boolean(this.controller.isOnline);
        $('#hint').disabled = !can;
        $('#advice').hidden = !hint;
        if (hint) $('#advice').innerHTML = `おすすめ：<b>${escapeHtml(this.hintText(hint))}</b>`;
        this.renderActions(hint);
    }

    messageHtml(view) {
        if (view.phase === 'end') return `<div><b>${view.winners.map(seat => this.nameOf(seat)).join('・')}</b>の勝ち</div>`;
        const lines = [];
        const last = view.last;
        // 次の番の人がまだ何もしていない間は、前の番の結果を出す
        if (last && view.kept.length === 0 && view.phase === 'roll') {
            const who = `<b>${this.nameOf(last.seat)}</b>`;
            if (last.kind === 'take') lines.push(`${who}が合計 ${last.total} で <b>${last.tile}</b> を取った`);
            else if (last.kind === 'steal') lines.push(`${who}が<b>${this.nameOf(last.from)}</b>の <b>${last.tile}</b> を奪った`);
            else {
                const dice = [...last.kept, ...last.rolled].map(f => `<span class="die">${dieSvg(f)}</span>`).join('');
                lines.push(`${who}は失敗 ${dice}`);
                const parts = [last.returned === null ? '' : `${last.returned} を返した`, last.flipped === null ? '' : `${last.flipped} が裏返った`].filter(Boolean);
                if (parts.length) lines.push(parts.join('・'));
            }
        }
        if (view.phase === 'pick') lines.push(view.turn === view.you ? '取り置く目のサイコロを押します' : `<b>${this.nameOf(view.turn)}</b>が目を選んでいます`);
        else if (view.kept.length > 0) lines.push(view.hasStar ? 'タイルを取るか、残りを振ります' : '星がないと、タイルは取れません');
        else if (lines.length < 2) lines.push(view.turn === view.you ? 'サイコロを振ってください' : `<b>${this.nameOf(view.turn)}</b>の番`);
        return lines.slice(0, 2).map(line => `<div>${line}</div>`).join('');
    }

    renderActions(hint = null) {
        const view = this.view;
        if (!view) return;
        const label = (text) => `<span class="act-label">${text}</span>`;
        let html = '';
        if (view.phase === 'end') {
            if (this.lookedAt && this.lookedAt === this.controller) {
                html = '<button type="button" class="btn secondary" data-end="result">結果</button>'
                    + (view.you === null ? '' : '<button type="button" class="btn primary" data-end="again">もう一度</button>');
            } else html = label('終わりました');
        } else if (!this.canAct()) html = label(view.you === null ? '観戦しています' : 'ほかの人の番です');
        else if (view.phase === 'pick') html = label('目を1種類選んでください');
        else {
            const mark = (type) => (hint?.type === type ? 'recommended' : '');
            if (view.diceLeft > 0) html += `<button type="button" class="btn ${view.kept.length ? 'secondary' : 'primary'} ${mark('roll')}" data-act="roll"><span>${view.kept.length ? `残り${view.diceLeft}個を振る` : 'サイコロを振る'}</span></button>`;
            if (view.takable !== null) html += `<button type="button" class="btn primary ${mark('take')}" data-act="take"><span>${view.takable} を取る</span></button>`;
            view.stealable.forEach(seat => { html += `<button type="button" class="btn danger ${mark('steal')}" data-act="steal" data-from="${seat}"><span>${this.nameOf(seat)}の${view.total}を奪う</span></button>`; });
        }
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
        const tied = view.winners.length > 1;
        $('#result-title').textContent = view.you !== null && view.winners.includes(view.you)
            ? (tied ? '同点で1位' : '優勝！')
            : `${view.winners.map(id => view.players[id].name).join('・')}の勝ち`;
        $('#result-note').textContent = 'タイルの点の合計で勝負（同じなら、大きい数のタイル）';
        const order = [...view.players].sort((a, b) => b.points - a.points || b.best - a.best || a.id - b.id);
        let place = 0;
        $('#result-list').innerHTML = order.map((p, i) => {
            const prev = order[i - 1];
            if (!prev || prev.points !== p.points || prev.best !== p.best) place = i + 1;
            return `<li class="${view.winners.includes(p.id) ? 'winner' : ''} ${p.id === view.you ? 'mine' : ''}"><span class="r-place">${place}位</span><span class="r-name">${escapeHtml(p.name)}</span><span class="r-card">${p.points}点（${p.count}枚）</span></li>`;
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
