/**
 * 画面（タイトル・ゲーム・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 */

import { MIN_PLAYERS, MAX_PLAYERS, HAZARDS, HAZARD_NAMES } from './game.js';
import { LEVELS, normalizeLevel, suggest, bustRisk } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, gemIcon, chestIcon, hazardIcon, cardHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'ruins-treasure';
const SETTINGS_KEY = 'ruins-treasure.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4', 'CPU5'];
// 再生の間（ミリ秒）
const STEP_MS = { round: 500, reveal: 650, decide: 1000, bust: 1400, roundEnd: 2600 };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    const fallback = { count: 4, level: 'normal' };
    try {
        const saved = loadJson(key, {});
        return {
            count: Number.isInteger(saved.count) && saved.count >= MIN_PLAYERS && saved.count <= MAX_PLAYERS ? saved.count : fallback.count,
            level: normalizeLevel(saved.level)
        };
    } catch {
        return fallback;
    }
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.display = null;    // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];        // まだ再生していないイベント
        this.timer = null;
        this.lastSeq = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'インカの黄金',
            game: 'ruins-treasure',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [cpuLevelSetting()],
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
        $('#title-art').innerHTML = [{ type: 'hazard', kind: 'snake' }, { type: 'treasure', value: 15 }, { type: 'hazard', kind: 'fire' }]
            .map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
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
        clearTimeout(this.timer);
        this.timer = null;
        this.controller = controller;
        this.hint = null;
        this.queue = [];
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
        const { count, level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: {}, level });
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
        if ($('#result').open) $('#result').close();
        if ($('#log').open) $('#log').close();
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
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());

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
        $('#open-log').addEventListener('click', () => this.showLog());
        $('#actions').addEventListener('click', (event) => {
            const end = event.target.closest('[data-end]')?.dataset.end;
            if (end === 'result') return $('#result').showModal();
            if (end === 'again') return $('#again').click();
            const button = event.target.closest('button[data-go]');
            if (button && !button.disabled && this.canChoose()) this.controller?.send({ type: 'choose', go: button.dataset.go === '1' });
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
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
            `<button data-level="${key}" role="radio" aria-checked="${key === this.settings.level}" class="${key === this.settings.level ? 'on' : ''}">${label}</button>`).join('');
    }

    // ---- 操作と再生 ----

    idle() {
        return this.queue.length === 0 && this.timer === null;
    }

    canChoose() {
        return !!this.view?.options && this.idle();
    }

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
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
            this.display = this.fromView(this.view);
            this.render();
            this.afterIdle();
            return;
        }
        const event = this.queue.shift();
        // 次があるあいだは timer を立てたままにして、操作を受け付けない
        this.timer = 0;
        const wait = this.step(event);
        if (wait === 0) return this.pump();
        Motion.read(wait);
        this.timer = setTimeout(() => this.pump(), wait);
    }

    fromView(view) {
        return { ...structuredClone(view), choices: null, summary: null };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す
    step(event) {
        this.playSound(event);
        const next = { ...structuredClone(event.state), you: this.view.you, history: this.display.history, choices: null, summary: null };
        switch (event.type) {
        case 'chosen':
            this.display.players[event.seat].chosen = true;
            this.renderPlayers();
            this.renderMe();
            return 0;
        case 'round':
            this.display = next;
            this.render();
            return STEP_MS.round;
        case 'reveal':
            this.display = next;
            this.render();
            this.dealIn();
            return STEP_MS.reveal;
        case 'decide':
            this.display = { ...next, choices: event.choices };
            this.render();
            event.leaving.forEach((seat, i) => fly(chestIcon(), rectOf($('#pool')), rectOf(this.seatEl(seat)), { delay: i * 70, size: { width: 30, height: 30 } }));
            return STEP_MS.decide;
        case 'bust':
            this.display = next;
            this.render();
            this.shake($('#table'));
            return STEP_MS.bust;
        case 'roundEnd':
            this.display = { ...next, history: [...this.display.history.filter(h => h.round !== event.round), event.entry], summary: event.entry };
            this.render();
            return STEP_MS.roundEnd;
        case 'end':
            this.display = next;
            this.display.history = this.view.history;
            this.render();
            return 600;
        default:
            return 0;
        }
    }

    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'reveal':
            return music.play(event.card.type === 'treasure' ? 'draw' : 'notify');
        case 'decide':
            if (event.leaving.includes(you)) music.play('gain');
            else if (event.leaving.length > 0) music.play('notify');
            return;
        case 'chosen':
            if (event.seat === you) music.play('place');
            return;
        case 'bust':
            return music.play(event.seats.includes(you) ? 'error' : 'notify');
        case 'end':
            return music.play(you === null ? 'notify' : this.view.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- 記録と精算の内訳 ----

    showLog() {
        if (!this.view) return;
        this.renderLog();
        $('#log').showModal();
        const list = $('#log-list');
        list.scrollTop = list.scrollHeight;
    }

    renderLog() {
        $('#log-table').innerHTML = this.breakdownHtml(this.display?.history ?? []);
        $('#log-list').innerHTML = (this.view?.logs ?? []).map(text => `<li>${escapeHtml(text)}</li>`).join('');
    }

    // 探検ごとの持ち帰り（失った回は × と失った数）
    breakdownHtml(history) {
        if (history.length === 0) return '';
        const players = this.view.players;
        const cell = (row) => (row.lost > 0 ? `<td class="lost">×${row.lost}</td>` : `<td>${row.banked}</td>`);
        return `<table class="breakdown"><thead><tr><th>探検</th>${history.map(h => `<th>${h.round}${h.hazard ? hazardIcon(h.hazard) : ''}</th>`).join('')}<th>計</th></tr></thead>
            <tbody>${players.map(p => `<tr class="${p.id === this.view.you ? 'mine' : ''}"><th>${escapeHtml(p.name)}</th>${history.map(h => cell(h.players[p.id])).join('')}
            <td><b>${history.reduce((s, h) => s + h.players[p.id].banked, 0)}</b></td></tr>`).join('')}</tbody></table>`;
    }

    // ---- ヒント ----

    showHint() {
        if (this.controller?.isOnline || !this.canChoose()) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, go: command.go };
        this.markHint();
        const risk = Math.round(bustRisk(this.view) * 100);
        this.toast(`おすすめは「${command.go ? '進む' : '戻る'}」。次の札で終わる割合は ${risk}%`);
    }

    markHint() {
        const hint = this.hint;
        const can = this.canChoose();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        if (!hint || this.controller?.isOnline || !can || hint.at !== this.controller?.game.commands.length) return;
        $(`#actions [data-go="${hint.go ? 1 : 0}"]`)?.classList.add('recommended');
    }

    // ---- 描く ----

    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`[data-player="${seat}"]`);
    }

    dealIn() {
        const card = $('#table .path > .card:last-child');
        if (!card || reducedMotion()) return;
        card.animate([{ transform: 'translateY(-20px) rotateY(80deg)', opacity: 0 }, { transform: 'none', opacity: 1 }],
            { duration: Motion.ms(360), easing: 'cubic-bezier(.2,.8,.3,1)' });
    }

    shake(el) {
        if (reducedMotion()) return;
        el.animate([0, -9, 8, -6, 4, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: Motion.ms(420) });
    }

    afterIdle() {
        const view = this.view;
        this.render();
        if ($('#log').open) this.renderLog();
        const canAct = this.canChoose();
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.1 });
        this.couldAct = canAct;
        if (view.phase === 'end' && !$('#result').open) this.showResult();
    }

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderPlayers();
        this.renderTable();
        this.renderMe();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#phase-info').innerHTML = d.phase === 'end' ? '結果' : `探検<b>${d.round}</b><span class="of">/ ${d.rounds}</span>`;
    }

    // 進む・戻る・中・外の印
    badge(p) {
        const d = this.display;
        if (d.choices && d.choices[p.id] !== null) return d.choices[p.id] ? '<span class="badge go">進む</span>' : '<span class="badge back">戻る</span>';
        if (d.phase === 'end') return '';
        if (!p.inside) return '<span class="badge out">外</span>';
        return p.chosen ? '<span class="badge done">決めた</span>' : '<span class="badge in">考え中</span>';
    }

    counts(p) {
        return `<span class="num held" title="手元の宝（まだ持ち帰っていない）">${gemIcon()}<b>${p.held}</b></span>
            <span class="num saved" title="持ち帰った宝">${chestIcon()}<b>${p.saved}</b></span>`;
    }

    renderPlayers() {
        const d = this.display;
        const others = d.players.filter(p => p.id !== this.view.you);
        const el = $('#players');
        el.style.setProperty('--cols', others.length === 4 ? 2 : Math.min(3, others.length));
        el.innerHTML = others.map(p => `<div class="player ${p.inside ? '' : 'out'}" data-player="${p.id}">
                <div class="p-head"><span class="p-name">${escapeHtml(p.name)}</span></div>
                <div class="p-counts">${this.counts(p)}</div>
                <div class="p-status">${this.badge(p)}</div>
            </div>`).join('');
    }

    renderTable() {
        const d = this.display;
        const el = $('#table');
        if (d.summary) {
            const h = d.summary;
            el.innerHTML = `<div class="summary"><h3>探検${h.round}の精算</h3>
                <p>${h.hazard ? `${hazardIcon(h.hazard)}${HAZARD_NAMES[h.hazard]}で終わりました` : '全員が戻りました'}</p>
                <ul>${h.players.map(row => `<li><span class="p-name">${escapeHtml(d.players[row.seat].name)}</span>
                    ${row.lost > 0 ? `<span class="lost">${row.lost}を失う</span>` : `<span class="detail">分け前${row.split}＋道${row.path}</span><b>${row.banked}</b>`}</li>`).join('')}</ul></div>`;
            return;
        }
        const seen = d.path.filter(c => c.type === 'hazard').map(c => c.kind);
        const chips = HAZARDS.map(kind => {
            const n = seen.filter(k => k === kind).length;
            const left = 3 - d.removed.filter(k => k === kind).length;
            return `<span class="chip ${n > 0 ? 'on' : ''}" title="${HAZARD_NAMES[kind]}：山と道に${left}枚">${hazardIcon(kind)}<b>${n}</b><small>/${left}</small></span>`;
        }).join('');
        // 札の中の名前は小さいので、災いが出たことは文でも知らせる
        const last = d.path.at(-1);
        const warning = last?.type !== 'hazard' ? '' : `<p class="warning">${HAZARD_NAMES[last.kind]}が${seen.filter(k => k === last.kind).length >= 2 ? '2枚目。探検は終わり' : '出た。もう1枚で探検は終わり'}</p>`;
        el.innerHTML = `<div class="chips" aria-label="出た災い（同じものが2枚で終わり）">${chips}</div>${warning}
            <div class="path ${d.path.length > 10 ? 'many' : ''}">${d.path.map(c => cardHtml(c)).join('')}</div>
            <div class="pool" id="pool">道の余り<span class="num">${gemIcon()}<b>${d.pool}</b></span></div>`;
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        if (!me) return;
        $('#me').className = `me ${this.canChoose() ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>
            <span class="me-count">手元 <span class="num held">${gemIcon()}<b>${me.held}</b></span></span>
            <span class="me-count">持ち帰り <span class="num saved">${chestIcon()}<b>${me.saved}</b></span></span>
            ${this.badge(me)}`;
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
        if (this.renderEndActions()) return;
        const view = this.view;
        const d = this.display;
        if (!view || !d) return;
        let html = '';
        if (this.canChoose()) {
            const me = view.players[view.you];
            html = `<button type="button" class="btn pass" data-go="0">戻る<span class="sub">手元の${me.held}を持ち帰る</span></button>
                <button type="button" class="btn primary" data-go="1">進む<span class="sub">次の札をめくる</span></button>`;
        } else if (this.idle() && view.phase !== 'end') {
            const waiting = view.players[view.you]?.inside ? 'ほかの人を待っています' : '戻りました。ほかの人の探検を見ています';
            html = `<span class="act-label muted">${view.you === null ? '観戦しています' : waiting}</span>`;
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- 結果 ----

    // ローカル対戦の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する（id はシードから作り、2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        this.recordLocalResult(this.view);
        const view = this.view;
        if (!view || view.phase !== 'end' || $('#result').open) return;
        const name = (seat) => view.players[seat].name;
        const ranked = [...view.results].sort((a, b) => b.score - a.score);
        const won = view.winners.includes(view.you);
        $('#result-title').textContent = view.winners.length > 1
            ? (won ? 'あなたも同点の1位' : '同点の1位')
            : (won ? 'あなたの勝ち' : `${name(view.winners[0])}の勝ち`);
        $('#result-list').innerHTML = ranked.map(r => `<li class="${view.winners.includes(r.seat) ? 'winner' : ''} ${r.seat === view.you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(name(r.seat))}</span><b class="r-score">${chestIcon()}${r.score}</b></li>`).join('');
        $('#result-table').innerHTML = this.breakdownHtml(view.history);
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
    }
}
