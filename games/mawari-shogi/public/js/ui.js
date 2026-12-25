/**
 * 画面（タイトル・ゲーム・最後の結果・記録・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 届いた出来事（振る・進む・飛ぶ・出世・寝る・起きる・休み）を、描いたあとに動きで見せる
 */

import { MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { COURSES, COURSE_IDS, RULES, RULE_IDS, LAP, normalizeCourse, normalizeRule } from './course.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { loadRecords } from './records.js';
import { titleArt, komaSvg, SEAT_COLORS } from './art.js';
import { boardSvg, throwSvg, tokenPosition } from './board-view.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';

const SETTINGS_KEY = 'mawari-shogi.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const MIN_CPUS = MIN_PLAYERS - 1;
const MAX_CPUS = MAX_PLAYERS - 1;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const ROLL_MS = 750;            // 駒を振る動きの時間
const HOP_MS = 110;             // 駒が1マス進む時間
const FLY_MS = 500;             // 角から角へ飛ぶ時間
const NOTICE_MS = 600;          // 出世・休みを見せる間
const RESULT_DELAY_MS = 900;
const MAX_ANIMATED_EVENTS = 14;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reducedMotion = () => !Motion.enabled();

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    return {
        opponent: saved.opponent === 'duo' ? 'duo' : 'cpu',
        cpus: Number.isInteger(saved.cpus) && saved.cpus >= MIN_CPUS && saved.cpus <= MAX_CPUS ? saved.cpus : 1,
        course: normalizeCourse(saved.course),
        ...Object.fromEntries(RULE_IDS.map(id => [id, normalizeRule(id, saved[id])]))
    };
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.lastSeq = 0;
        this.tokens = [];
        this.boardKey = '';
        this.shownThrow = null;   // 盤の真ん中に出している振り駒
        this.busy = false;
        this.busyTimer = null;
        this.lastRecord = null;
        this.resultTimer = null;
        this.timers = [];
        this.bindStatic();
        this.online = new NetplayLobby({
            title: 'まわり将棋',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1800,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'course', label: 'コース', options: COURSE_IDS.map(id => ({ value: id, label: COURSES[id].label })) },
                ...RULE_IDS.map(id => ({ key: id, label: RULES[id].label, options: [{ value: 'on', label: 'あり' }, { value: 'off', label: 'なし' }] }))
            ],
            onStart: (controller) => this.begin(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => this.showTitle()
        });
        $('#title-art').innerHTML = titleArt();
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
                },
                onRecord: (record) => { this.lastRecord = record; }
            });
        } catch (error) {
            // 保存が壊れていたら消して、タイトルに戻る
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.begin(controller);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    begin(controller) {
        if (this.controller !== controller) this.stopGame();
        // オンラインの再戦は同じコントローラーで始まるので、前の結果の窓をここで閉じる
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = this.controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は動かさない
        this.shownThrow = this.view.lastThrow;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.boardKey = '';
        this.render();
        this.afterRender();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { opponent, cpus, course } = this.settings;
        const players = opponent === 'duo'
            ? [{ name: currentUser() || '1人目', isCPU: false }, { name: '2人目', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, cpus).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { course, ...Object.fromEntries(RULE_IDS.map(id => [id, this.settings[id]])) } });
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
        this.lastRecord = null;
        this.resultTimer?.();
        this.resultTimer = null;
        this.clearTimers();
        this.busy = false;
        if ($('#result').open) $('#result').close();
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('#cpus-down').addEventListener('click', () => this.changeSetting({ cpus: this.settings.cpus - 1 }));
        $('#cpus-up').addEventListener('click', () => this.changeSetting({ cpus: this.settings.cpus + 1 }));
        $('#opponent').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-opponent]');
            if (button) this.changeSetting({ opponent: button.dataset.opponent });
        });
        $('#course-pick').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-course]');
            if (button) this.changeSetting({ course: button.dataset.course });
        });
        $('#rule-pick').addEventListener('click', (event) => {
            const id = event.target.closest('button[data-rule]')?.dataset.rule;
            if (id) this.changeSetting({ [id]: !this.settings[id] });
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
            document.querySelectorAll('dialog[open]').forEach(d => d.close());
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle())); // オンラインは確かめてから部屋を出る
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-records').addEventListener('click', () => this.showRecords());

        // ダイアログは外側のタップと「閉じる」で閉じる（結果は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act="roll"]');
            if (button && !button.disabled && this.myTurn() && !this.busy) this.controller?.send({ type: 'roll' });
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    changeSetting(change) {
        const next = { ...this.settings, ...change };
        next.cpus = Math.min(MAX_CPUS, Math.max(MIN_CPUS, next.cpus));
        this.settings = next;
        saveJson(SETTINGS_KEY, next);
        this.renderSetup();
    }

    renderSetup() {
        const { opponent, cpus, course } = this.settings;
        const radio = (items, current, attr) => items.map(([key, label]) =>
            `<button type="button" ${attr}="${key}" role="radio" aria-checked="${key === current}" class="${key === current ? 'on' : ''}">${label}</button>`).join('');
        $('#opponent').innerHTML = radio([['cpu', 'CPU'], ['duo', '1台で2人']], opponent, 'data-opponent');
        $('#cpu-row').hidden = opponent === 'duo';
        $('#cpus-value').textContent = `CPU ${cpus}人`;
        $('#cpus-down').disabled = cpus <= MIN_CPUS;
        $('#cpus-up').disabled = cpus >= MAX_CPUS;
        $('#course-pick').innerHTML = radio(COURSE_IDS.map(id => [id, `${COURSES[id].label}（${COURSES[id].ranks.at(-1)}まで）`]), course, 'data-course');
        $('#rule-pick').innerHTML = RULE_IDS.map(id =>
            `<button type="button" data-rule="${id}" aria-pressed="${this.settings[id]}" class="${this.settings[id] ? 'on' : ''}" title="${RULES[id].note}">${RULES[id].label}</button>`).join('');
        const records = loadRecords();
        $('#best-line').textContent = records.plays === 0 ? '' : `${records.wins}勝 / ${records.plays}回`;
    }

    // ---- 更新 ----

    myTurn() {
        const view = this.view;
        return !!view && view.phase !== 'end' && view.turn === view.you && !view.players[view.turn].isCPU;
    }

    // 1台を回して遊んでいる（「あなた」と呼ばず、名前で呼ぶ）
    shared() {
        return !this.controller?.isOnline && this.view.players.filter(p => !p.isCPU).length > 1;
    }

    nameOf(seat) {
        return seat === this.view.you && !this.shared() ? 'あなた' : this.view.players[seat]?.name ?? '';
    }

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        const animate = fresh.length > 0 && fresh.length <= MAX_ANIMATED_EVENTS;
        if (!animate) this.shownThrow = this.view.lastThrow;
        if (animate) this.busy = true;
        this.render();
        if (animate) this.animate(fresh);
        this.afterRender();
    }

    // 出来事を時間順に、見出し・効果音・駒の動きで見せる
    animate(events) {
        const view = this.view;
        const moves = new Map(); // seat → [{ time, pos }]
        const framesOf = (seat, from) => {
            if (!moves.has(seat)) moves.set(seat, [{ time: 0, pos: from }]);
            return moves.get(seat);
        };
        const hop = (seat, from, startAt, endAt, pos) => {
            const frames = framesOf(seat, from);
            if (startAt > frames.at(-1).time) frames.push({ time: startAt, pos: frames.at(-1).pos });
            frames.push({ time: endAt, pos });
        };
        const notice = (at, text, kind, sound) => this.later(at, () => {
            this.banner(text, kind);
            if (sound) music.play(sound);
        });
        let t = 0;
        for (const e of events) {
            if (e.type === 'roll') {
                this.shownThrow = { seat: e.seat, faces: e.faces, spill: e.spill, value: e.value };
                this.renderThrow(true);
                music.play('dice');
                t += ROLL_MS;
                if (e.spill) notice(t, '駒が重なった…', 'bad', 'cancel');
            } else if (e.type === 'move') {
                for (let i = 1; i <= e.steps; i++) {
                    hop(e.seat, e.from, t, t + HOP_MS, (e.from + i) % LAP);
                    if (i % 2 === 1) this.later(t + HOP_MS, () => music.play('select'));
                    t += HOP_MS;
                }
            } else if (e.type === 'jump') {
                notice(t, '角で飛ぶ！', '', 'gain');
                hop(e.seat, e.from, t + 200, t + 200 + FLY_MS, e.to);
                t += 200 + FLY_MS;
            } else if (e.type === 'promote') {
                notice(t, `${this.nameOf(e.seat)}：${view.ranks[e.rank]}に出世！`, 'choice', 'draw');
                t += NOTICE_MS;
            } else if (e.type === 'sleep') {
                notice(t, `${this.nameOf(e.seat)}は追い越されて休み`, 'bad', 'pay');
                t += NOTICE_MS;
            } else if (e.type === 'wake') {
                notice(t, `${this.nameOf(e.seat)}が起きた`, '', 'notify');
                t += NOTICE_MS;
            } else if (e.type === 'rest') {
                notice(t, `${this.nameOf(e.seat)}は1回休み`, 'bad', 'notify');
                t += NOTICE_MS;
            } else if (e.type === 'turn') {
                if (e.again) {
                    notice(t, '裏がない！もう一度', '', 'gain');
                    t += NOTICE_MS;
                } else if (e.seat === view.you && t > 0) this.later(t, () => music.play('turn'));
            } else if (e.type === 'end') {
                this.later(t + 100, () => music.play(e.winners.includes(view.you) ? 'win' : 'lose'));
                t += 300;
            }
        }
        for (const [seat, frames] of moves) {
            const el = this.tokens[seat];
            if (!el || frames.length < 2 || reducedMotion()) continue;
            const duration = Math.max(1, frames.at(-1).time);
            const keyframes = frames.map(f => {
                const p = tokenPosition(seat, f.pos);
                return { left: `${p.left}%`, top: `${p.top}%`, offset: f.time / duration };
            });
            const last = tokenPosition(seat, view.players[seat].pos, view.players[seat].asleep);
            Object.assign(keyframes.at(-1), { left: `${last.left}%`, top: `${last.top}%` });
            el.animate(keyframes, { duration: Motion.ms(duration), easing: 'linear', fill: 'backwards' });
        }
        Motion.read(t);
        this.setBusy(t);
    }

    setBusy(ms) {
        this.busy = true;
        clearTimeout(this.busyTimer);
        this.timers = this.timers.filter(x => x !== this.busyTimer);
        this.busyTimer = this.later(ms, () => {
            this.busy = false;
            this.renderStatus();
            this.renderActions();
        });
        this.renderStatus();
        this.renderActions();
    }

    later(ms, fn) {
        const id = setTimeout(() => {
            this.timers = this.timers.filter(x => x !== id);
            fn();
        }, ms);
        this.timers.push(id);
        return id;
    }

    clearTimers() {
        this.timers.forEach(clearTimeout);
        this.timers = [];
    }

    afterRender() {
        if (this.view.phase === 'end' && !$('#result').open) {
            this.recordLocalResult(this.view);
            this.resultTimer?.();
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // ---- 描く ----

    render() {
        if (!this.view) return;
        this.ensureBoard();
        this.renderTop();
        this.renderPlayers();
        this.placeTokens();
        this.renderThrow(false);
        this.renderStatus();
        this.renderActions();
    }

    ensureBoard() {
        const view = this.view;
        const key = view.players.map(p => p.home).join(',');
        if (this.boardKey === key && this.tokens.length === view.players.length && this.tokens.every(t => t?.isConnected)) return;
        this.boardKey = key;
        const el = $('#board');
        el.innerHTML = boardSvg(view.players.map(p => p.home))
            + view.players.map(p => `<span class="token" data-seat="${p.id}" role="img"></span>`).join('');
        this.tokens = view.players.map(p => el.querySelector(`.token[data-seat="${p.id}"]`));
    }

    renderThrow(tossing) {
        const el = $('#board .throw');
        el.classList.toggle('tossing', tossing && !reducedMotion());
        el.innerHTML = throwSvg(this.shownThrow, this.lastSeq);
    }

    renderTop() {
        const view = this.view;
        $('#round-info').innerHTML = view.phase === 'end' ? '<b>終了</b>' : `<b>${view.round}</b><small>／${view.maxRounds}巡</small>`;
    }

    renderPlayers() {
        const view = this.view;
        $('#players').style.setProperty('--players', view.players.length);
        $('#players').innerHTML = view.players.map(p => {
            const cls = [view.turn === p.id ? 'cur' : '', p.id === view.you && !this.shared() ? 'mine' : '', view.winners.includes(p.id) ? 'win' : ''].join(' ');
            const toGo = p.progress >= view.goal ? '上がり' : p.asleep ? '休み' : `角まで${LAP - (p.progress % LAP)}`;
            return `<div class="pchip ${cls}" data-seat="${p.id}">
                <span class="p-dot" aria-hidden="true">${komaSvg(view.ranks[p.rank], SEAT_COLORS[p.id])}</span>
                <span class="p-name">${escapeHtml(p.name)}</span>
                <span class="p-left">${toGo}</span>
                <span class="p-bar" aria-hidden="true"><i style="width:${Math.min(100, Math.round(p.progress / view.goal * 100))}%"></i></span>
            </div>`;
        }).join('');
    }

    placeTokens() {
        const view = this.view;
        view.players.forEach(p => {
            const el = this.tokens[p.id];
            if (!el) return;
            const pos = tokenPosition(p.id, p.pos, p.asleep);
            el.style.left = `${pos.left}%`;
            el.style.top = `${pos.top}%`;
            el.innerHTML = komaSvg(view.ranks[p.rank], SEAT_COLORS[p.id], { asleep: p.asleep });
            el.classList.toggle('cur', view.turn === p.id);
            el.classList.toggle('sleeping', p.asleep);
            el.setAttribute('aria-label', `${p.name}の${view.ranks[p.rank]}${p.asleep ? '（休み）' : ''}`);
        });
    }

    renderStatus() {
        $('#status').textContent = this.statusText();
    }

    statusText() {
        const view = this.view;
        if (view.phase === 'end') return '';
        if (this.busy) return '';
        if (this.myTurn()) return this.shared() ? `${view.players[view.turn].name}の番：駒を振ろう` : '駒を振ろう';
        return `${view.players[view.turn].name}の番`;
    }

    renderEndActions() {
        const spectator = [this.view.you, this.view.seat].includes(null);
        const again = spectator ? '' : '<button type="button" class="btn primary" data-end="again">もう一度</button>';
        $('#actions').innerHTML = `<button type="button" class="btn secondary" data-end="result">結果</button>${again}`;
    }

    renderActions() {
        if (this.view?.phase !== 'end') this.resultClosed = false;
        else if (this.resultClosed) return this.renderEndActions();
        const view = this.view;
        let html = '';
        if (view.phase !== 'end') {
            if (this.myTurn()) html = `<button type="button" class="btn primary roll" data-act="roll"${this.busy ? ' disabled' : ''}>駒を振る</button>`;
            else html = `<span class="act-label">${escapeHtml(this.nameOf(view.turn))}の番<span class="thinking" aria-hidden="true"><i></i><i></i><i></i></span></span>`;
        }
        $('#actions').innerHTML = html;
    }

    // ---- 結果と記録 ----

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !controller.game) return;
        if (controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({
            game: GAME,
            id: `${GAME}-${controller.game.options.seed}`,
            outcome: outcomeFromWinners(view.winners, view.you, view.players.length)
        });
    }

    showResult() {
        const view = this.view;
        if (!view || view.phase !== 'end' || $('#result').open || this.resultClosed) return;
        this.recordLocalResult(view);
        const youWon = view.winners.includes(view.you) && !this.shared();
        const names = view.winners.map(w => view.players[w].name).join('・');
        const draw = view.winners.length === view.players.length;
        $('#result-title').textContent = draw ? '引き分け' : youWon && view.winners.length === 1 ? 'あなたの勝ち！' : `${names}の勝ち`;
        $('#again').hidden = view.you === null;   // 観戦者は再戦できない
        $('#result-record').innerHTML = this.lastRecord?.best ? '<b class="new-best">最少の手番数を更新</b>'
            : view.capped ? '上限の巡になったので、進んだ順に決めた' : '';
        $('#result-list').innerHTML = view.results.map(r => {
            const p = view.players[r.seat];
            const detail = r.progress >= view.goal ? `上がり ${r.turns}手番` : `${view.ranks[r.rank]}・あと${view.goal - r.progress}`;
            return `<li class="${view.winners.includes(r.seat) ? 'winner' : ''} ${r.seat === view.you ? 'mine' : ''}">
                <span class="r-rank">${r.place}位</span>
                <span class="r-name">${escapeHtml(p.name)}</span>
                <b class="r-score">${detail}</b></li>`;
        }).join('');
        $('#result').showModal();
    }

    showRecords() {
        const records = loadRecords();
        $('#records-summary').textContent = records.plays === 0 ? 'まだ記録はありません' : `${records.plays}回遊んで${records.wins}勝（勝った手番の少ない順）`;
        $('#records-list').innerHTML = COURSE_IDS.flatMap(course => records.top[course].map((r, i) =>
            `<li><span class="rank">${i + 1}</span><b>${r.turns}手番</b><span class="muted">${escapeHtml(r.date ?? '')}</span><span class="muted mode">${COURSES[course].label}・CPU ${Number(r.opponents) || 0}人</span></li>`)).join('');
        $('#records').showModal();
    }

    banner(text, kind = '') {
        const el = $('#banner');
        el.textContent = text;
        el.classList.remove('show');
        el.classList.toggle('bad', kind === 'bad');
        el.classList.toggle('choice', kind === 'choice');
        void el.offsetWidth; // 続けて出すときも、動きを始めからにする
        el.classList.add('show');
        clearTimeout(this.bannerTimer);
        this.bannerTimer = setTimeout(() => el.classList.remove('show'), 1500);
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        // 盤とおすすめの印を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('#board-wrap').getBoundingClientRect();
        el.style.top = board.height ? `${Math.max(8, board.top - el.offsetHeight - 8)}px` : '';
        el.style.bottom = board.height ? 'auto' : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2000);
    }
}
