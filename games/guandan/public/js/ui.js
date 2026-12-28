/**
 * 画面（タイトル・ゲーム・回の結果・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る。届いた出来事は、音と知らせにする
 *
 * 手札は27枚と多いので、同じ数字を縦に重ねて並べる（押すと1枚ずつ選ぶ）
 */

import { LENGTHS, DEFAULT_LENGTH, PLAYERS, normalizeLength, teamOf } from './game.js';
import { readPlay, legalPlays, playText, levelName, valueOf, isWild, faceOf, BIG, SMALL } from './rules.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml } from './art.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'guandan';
const SETTINGS_KEY = 'guandan.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const BANNER_MS = 1100;
const PLACE_NAMES = ['1番', '2番', '3番', '4番'];

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    return { level: normalizeLevel(saved.level), length: normalizeLength(saved.length ?? DEFAULT_LENGTH) };
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.picked = [];
        this.cand = null;
        this.lastSeq = 0;
        this.results = [];      // まだ見せていない回の結果
        this.online = new NetplayLobby({
            title: 'グワンダン',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
            minPlayers: PLAYERS,
            maxPlayers: PLAYERS,
            settings: [
                { key: 'length', label: '長さ', options: Object.entries(LENGTHS).map(([value, v]) => ({ value, label: v.label })) },
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }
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
        window.addEventListener('resize', () => this.controller && this.view && this.renderPick());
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

    // ローカル対戦とオンライン対戦で同じ
    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        else document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.picked = [];
        this.cand = null;
        this.hint = null;
        this.results = [];
        this.lookedAt = null;
        this.couldAct = false;
        this.view = controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        music.play('shuffle');
        if (!controller.isOnline) controller.scheduleCpu();
        if (this.view.phase === 'end') this.showResult();
    }

    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { length, level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.map(name => ({ name, isCPU: true, cpuLevel: level }))];
        this.startGame({ players, options: { length }, level });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める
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
        ['#round-result', '#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (id, attr, apply) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest(`button[${attr}]`);
            if (!button) return;
            apply(button);
            saveJson(SETTINGS_KEY, this.settings);
            this.renderSetup();
        });
        choose('#level', 'data-level', (b) => { this.settings.level = normalizeLevel(b.dataset.level); });
        choose('#length', 'data-length', (b) => { this.settings.length = normalizeLength(b.dataset.length); });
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
        $('#open-log').addEventListener('click', () => this.showLog());
        $('#next-round').addEventListener('click', () => $('#round-result').close());
        $('#round-result').addEventListener('close', () => {
            if ($('#round-result').open || !this.controller) return;
            this.showNextResult();
        });

        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result' || dialog.id === 'round-result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#hint').addEventListener('click', () => this.showHint());
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.pickCard(card.dataset.card);
        });
        $('#actions').addEventListener('click', (event) => {
            const end = event.target.closest('[data-end]')?.dataset.end;
            if (end === 'result') $('#result').showModal();
            if (end === 'again') $('#again').click();
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            const act = button.dataset.act;
            if (act === 'give' && this.canGive()) {
                const [card] = this.picked;
                this.clearPick();
                this.controller.send({ type: 'give', card });
            } else if (act === 'play' && this.canPlay()) {
                const cards = [...this.picked];
                this.clearPick();
                this.controller.send({ type: 'play', cards });
            } else if (act === 'pass' && this.canPlay()) {
                this.clearPick();
                this.controller.send({ type: 'pass' });
            } else if (act === 'clear') {
                music.play('cancel');
                this.clearPick();
                this.renderPick();
            } else if (act === 'next' && this.canPlay()) {
                this.nextCandidate();
            }
        });

        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const s = this.settings;
        const segment = (attr, value, label, on) => `<button data-${attr}="${value}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${label}</button>`;
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) => segment('level', key, label, key === s.level)).join('');
        $('#length').innerHTML = Object.entries(LENGTHS).map(([key, v]) => segment('length', key, v.label, key === s.length)).join('');
    }

    renderTitleArt() {
        $('#title-art').innerHTML = [`${SMALL}0`, 'KS0', '2H0', 'AD0', `${BIG}0`].map((card, i) => cardHtml(card, { cls: `fan fan-${i}`, level: 2 })).join('');
    }

    // ---- 操作 ----

    myTurn() {
        const view = this.view;
        return !!view && view.you !== null && view.turn === view.you && !$('#round-result').open && this.results.length === 0;
    }

    canPlay() {
        return this.myTurn() && this.view.phase === 'play';
    }

    canGive() {
        return this.myTurn() && this.view.phase === 'return';
    }

    plays() {
        if (this.playsOf !== this.view) {
            this.playsOf = this.view;
            const view = this.view;
            this.playsCache = view.phase === 'play' && view.turn === view.you ? legalPlays(view.hand, view.field, view.level) : [];
        }
        return this.playsCache;
    }

    clearPick() {
        this.picked = [];
        this.cand = null;
    }

    pickCard(card) {
        if (this.canGive()) {
            if (!this.view.returnable.includes(card)) {
                music.play('error');
                this.toast('返せるのは10以下の札です');
                return;
            }
            this.picked = this.picked[0] === card ? [] : [card];
        } else if (this.canPlay()) {
            const i = this.picked.indexOf(card);
            if (i >= 0) this.picked.splice(i, 1);
            else if (this.picked.length < 10) this.picked.push(card);
            else this.toast('一度に出せるのは10枚までです');
        } else {
            return;
        }
        music.play('select');
        this.cand = null;
        this.renderPick();
    }

    // 「候補」で順に選ぶ組み合わせ。弱いほうから（爆弾は最後）。選んだ札があれば、それを含むものだけ
    nextCandidate() {
        if (this.plays().length === 0) {
            music.play('error');
            this.toast('出せる札がありません。パスを押します');
            return;
        }
        if (!this.cand) {
            const all = [...this.plays()].sort((a, b) => a.power - b.power || a.key - b.key || b.size - a.size);
            const faces = this.picked.map(faceOf);
            const contain = all.filter(p => faces.every(f => p.cards.some(c => faceOf(c) === f)) && p.size > faces.length);
            this.cand = { list: contain.length ? contain : all, index: 0, shown: 0 };
        }
        const { list } = this.cand;
        const play = list[this.cand.index];
        this.cand.shown = this.cand.index + 1;
        this.cand.index = (this.cand.index + 1) % list.length;
        this.picked = [...play.cards];
        music.play('select');
        this.renderPick();
    }

    showHint() {
        if ((!this.canPlay() && !this.canGive()) || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        this.picked = command.type === 'play' ? [...command.cards] : command.type === 'give' ? [command.card] : [];
        this.cand = null;
        this.renderPick();
    }

    // 札の選びだけが変わったときの描き直し。描き直すと印が消えるので、付け直す
    renderPick() {
        this.renderHand();
        this.renderActions();
        this.markHint();
    }

    markHint() {
        const can = this.canPlay() || this.canGive();
        $('#hint').hidden = Boolean(this.controller?.isOnline);
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || !can || hint.at !== this.controller?.game.commands.length) {
            this.hint = null;
            return;
        }
        const c = hint.command;
        (c.cards ?? (c.card ? [c.card] : [])).forEach(card => $(`#hand .card[data-card="${card}"]`)?.classList.add('recommended'));
        $(`#actions [data-act="${c.type}"]`)?.classList.add('recommended');
    }

    // ---- 届いた出来事 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        this.recordLocalResult();
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        fresh.forEach(event => this.react(event));
        if (!this.canPlay() && !this.canGive()) this.clearPick();
        else this.picked = this.picked.filter(c => this.view.hand.includes(c));
        this.render();
        if (this.results.length && !$('#round-result').open) this.showNextResult();
        else if (this.view.phase === 'end') this.showResult();
    }

    react(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal':
            music.play('shuffle');
            break;
        case 'play':
            if (event.power > 0) {
                music.play('capture');
                this.banner(event.kind === 'flush' ? '同じマークの続き！' : event.kind === 'kings' ? 'ジョーカー4枚！' : '爆弾！', 'rev');
            } else music.play(event.seat === you ? 'place' : 'notify');
            break;
        case 'pass':
            if (event.seat === you) music.play('cancel');
            break;
        case 'out':
            music.play('gain');
            this.banner(`${this.nameOf(event.seat)}が${event.place}番目に上がり`, 'long');
            break;
        case 'flush':
            if (event.relay) this.banner(`${this.nameOf(event.seat)}が引き継ぐ`, 'long');
            break;
        case 'tribute':
            music.play(event.to === you ? 'gain' : event.from === you ? 'pay' : 'notify');
            break;
        case 'noTribute':
            this.banner('大ジョーカー2枚で貢ぎなし', 'long');
            break;
        case 'roundEnd':
            this.results.push(event);
            this.controller.pause?.();
            break;
        case 'end':
            music.play(event.winners.includes(you) ? 'win' : 'lose');
            break;
        default:
        }
    }

    showNextResult() {
        const event = this.results.shift();
        if (!event) {
            this.controller?.resume?.();
            this.render();
            if (this.view?.phase === 'end') this.showResult();
            return;
        }
        this.showRoundResult(event);
    }

    // ---- 描く ----

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    mySeat() {
        return this.view.you ?? 0;
    }

    render() {
        if (!this.view) return;
        this.renderTop();
        this.renderSeats();
        this.renderTable();
        this.renderMe();
        this.renderActions();
        this.renderHand();
        this.markHint();
        const can = this.canPlay() || this.canGive();
        if (can && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = can;
    }

    renderTop() {
        const v = this.view;
        const mine = teamOf(this.mySeat());
        $('#round-info').textContent = v.phase === 'end' ? '結果' : `第${v.round}回・級 ${levelName(v.level)}`;
        const chip = (team, label) => `<span class="lv ${v.declarer === team ? 'dec' : ''}">${label} <b>${levelName(v.levels[team])}</b></span>`;
        $('#levels').innerHTML = `${chip(mine, '味方')}${chip(1 - mine, '相手')}<span class="lv goal">${v.length === 'r4' ? '4回で決着' : `目標 ${levelName(v.goal)}`}</span>`;
    }

    statusHtml(seat) {
        const v = this.view;
        const place = v.finished.indexOf(seat);
        if (place >= 0) return `<span class="s-status place">${PLACE_NAMES[place]}</span>`;
        if (v.passed[seat]) return '<span class="s-status pass">パス</span>';
        if (v.turn === seat && seat !== v.you) return '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>';
        return '';
    }

    renderSeats() {
        const v = this.view;
        const me = this.mySeat();
        $('#seats').innerHTML = [1, 2, 3].map(i => {
            const p = v.players[(me + i) % PLAYERS];
            const mate = i === 2;
            return `<div class="seat ${v.turn === p.id ? 'active' : ''} ${mate ? 'mate' : ''}" data-seat="${p.id}">
                <div class="s-line"><span class="s-name">${escapeHtml(p.name)}</span></div>
                <div class="s-line"><span class="s-count" title="手札">${p.count}</span><span class="badge ${mate ? 'farm' : 'foe'}">${mate ? '味方' : '相手'}</span>${this.statusHtml(p.id)}</div>
            </div>`;
        }).join('');
    }

    renderTable() {
        const v = this.view;
        // 回の始めは、貢ぎ札と返した札を見せる
        const showTribute = v.tribute.length > 0 && v.played.length === 0;
        $('#flags').innerHTML = showTribute
            ? v.tribute.map(t => `<span class="trib">${escapeHtml(this.nameOf(t.from))}→${escapeHtml(this.nameOf(t.to))} ${cardHtml(t.card, { cls: 'xs', level: v.level })}${t.back ? `<span>返し</span>${cardHtml(t.back, { cls: 'xs', level: v.level })}` : ''}</span>`).join('')
            : '';
        $('#field').innerHTML = v.field ? `<div class="field-row">${v.field.cards.map(c => cardHtml(c, { level: v.level })).join('')}</div>` : '';
        this.fitField();
        let note = '';
        if (v.field) note = `<b>${escapeHtml(this.nameOf(v.field.seat))}</b>：${playText(v.field, v.level)}`;
        else if (v.phase === 'return') note = `<b>${escapeHtml(this.nameOf(v.turn))}</b>が返す札を選びます`;
        else if (v.phase === 'play') note = v.turn === v.you ? 'あなたから好きな形で' : `<b>${escapeHtml(this.nameOf(v.turn))}</b>から`;
        $('#field-note').innerHTML = note;
    }

    fitField() {
        const width = $('#table').clientWidth - 8;
        document.querySelectorAll('#field .field-row').forEach(row => {
            const cards = row.children;
            const n = cards.length;
            const cw = cards[0]?.getBoundingClientRect().width ?? 0;
            if (n < 2 || cw === 0) return;
            const overlap = n * cw + (n - 1) * 4 <= width ? 4 : (width - n * cw) / (n - 1);
            row.style.setProperty('--ov', `${overlap}px`);
        });
    }

    renderMe() {
        const v = this.view;
        const me = v.players[this.mySeat()];
        $('#me').className = `me ${v.turn === me.id ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span><span class="s-count">${me.count}</span>${this.statusHtml(me.id)}
            <span class="wild-note">万能札 <b>♥${levelName(v.level)}</b></span>`;
    }

    // 同じ数字を1列に重ねる。万能札は左端の列
    columns() {
        const v = this.view;
        const columns = new Map();
        for (const card of v.hand) {
            const key = isWild(card, v.level) ? 'wild' : valueOf(card, v.level);
            if (!columns.has(key)) columns.set(key, []);
            columns.get(key).push(card);
        }
        return [...columns.values()];
    }

    renderHand() {
        const v = this.view;
        if (!v) return;
        const hand = $('#hand');
        const columns = this.columns();
        const giving = this.canGive();
        const active = giving || this.canPlay();
        const perRow = columns.length <= 8 ? 8 : Math.ceil(columns.length / 2);
        const rows = [];
        for (let i = 0; i < columns.length; i += perRow) rows.push(columns.slice(i, i + perRow));
        // 画面の高さに合わせて、重ねた札の見える幅を決める
        const width = Math.max(280, hand.clientWidth || 340);
        const cw = Math.min(46, Math.floor((width - (perRow - 1) * 3) / perRow));
        const ch = Math.round(cw * 1.2);
        const extra = rows.reduce((sum, row) => sum + Math.max(0, ...row.map(c => c.length - 1)), 0);
        const room = window.innerHeight * 0.36 - rows.length * ch;
        const strip = Math.max(13, Math.min(20, extra > 0 ? room / extra : 20));
        hand.style.setProperty('--hw', `${cw}px`);
        hand.style.setProperty('--hh', `${ch}px`);
        hand.style.setProperty('--strip', `${strip}px`);
        hand.className = `hand ${active ? 'playable' : ''}`;
        hand.innerHTML = rows.map(row => `<div class="hand-row">${row.map(column => `<div class="hand-col">${column.map(card => {
            const cls = [this.picked.includes(card) ? 'picked' : '', giving && !v.returnable.includes(card) ? 'disabled' : ''].join(' ');
            return cardHtml(card, { cls, level: v.level, attrs: active ? 'role="button"' : '' });
        }).join('')}</div>`).join('')}</div>`).join('');
    }

    renderActions() {
        const view = this.view;
        if (!view) return;
        const label = (text, cls = '') => `<span class="act-label ${cls}">${text}</span>`;
        let html = '';
        if (view.phase === 'end' && this.lookedAt && this.lookedAt === this.controller) {
            const again = view.you === null ? '' : '<button type="button" class="btn primary small" data-end="again">もう一度</button>';
            html = `<span class="end-actions"><button type="button" class="btn secondary small" data-end="result">結果</button>${again}</span>`;
        } else if (this.canGive()) {
            html = `${label('貢がれた代わりに、10以下の札を1枚返します')}<div class="act-buttons">
                <button class="btn primary" data-act="give" ${this.picked.length === 1 ? '' : 'disabled'}>この札を返す</button></div>`;
        } else if (this.canPlay()) {
            let text;
            let cls = 'muted';
            let ok = false;
            const total = this.plays().length;
            if (this.picked.length === 0) {
                text = total === 0 ? '出せる札がありません。パスを押します' : view.field ? '出す札を選ぶ' : '好きな形から始められます';
            } else {
                const { play, why } = readPlay(this.picked, view.field, view.level);
                ok = !why;
                text = ok ? playText(play, view.level) : why;
                cls = ok ? '' : 'warn';
            }
            const next = this.cand ? `${this.cand.shown}/${this.cand.list.length}` : '候補';
            html = `${label(text, cls)}<div class="act-buttons">
                <button class="btn ${total === 0 ? 'primary' : 'secondary'}" data-act="pass" ${view.field ? '' : 'disabled'}>パス</button>
                <button class="btn secondary" data-act="next" ${total > 0 ? '' : 'disabled'}>${next}</button>
                <button class="btn secondary" data-act="clear" ${this.picked.length > 0 ? '' : 'disabled'}>選び直し</button>
                <button class="btn primary" data-act="play" ${ok ? '' : 'disabled'}>出す</button></div>`;
        } else if (view.phase !== 'end' && view.turn !== null) {
            html = label(`${escapeHtml(view.players[view.turn].name)}の番`, 'muted');
        }
        $('#actions').innerHTML = html;
    }

    // ---- ダイアログ ----

    showLog() {
        $('#log').innerHTML = (this.view?.logs ?? []).map(text => `<li class="${/^第\d+回/.test(text) ? 'head' : ''}">${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    showRoundResult(event) {
        const players = this.view.players;
        const mine = teamOf(this.mySeat());
        $('#round-title').textContent = `第${event.round}回：${event.team === mine ? '味方' : '相手'}の勝ち`;
        $('#round-calc').textContent = `味方は${event.place + 1}番目で、${event.gain}段上がり。級は 味方 ${levelName(event.levels[mine])}・相手 ${levelName(event.levels[1 - mine])}`;
        $('#round-list').innerHTML = event.order.map((seat, i) => `<li class="${seat === this.view.you ? 'mine' : ''} ${teamOf(seat) === event.team ? 'winner' : ''}">
            <span class="badge ${teamOf(seat) === mine ? 'farm' : 'foe'}">${PLACE_NAMES[i]}</span><span class="r-name">${escapeHtml(players[seat].name)}</span>
            <b class="r-score">${event.hands[seat].length ? `残り${event.hands[seat].length}` : '上がり'}</b></li>`).join('');
        if (!$('#round-result').open) $('#round-result').showModal();
    }

    recordLocalResult() {
        const controller = this.controller;
        const view = this.view;
        if (!controller || controller.isOnline || view?.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult() {
        const view = this.view;
        if (view.phase !== 'end' || $('#result').open || $('#round-result').open || this.results.length) return;
        if (this.lookedAt && this.lookedAt === this.controller) return;
        this.recordLocalResult();
        const mine = teamOf(this.mySeat());
        const won = teamOf(view.winners[0]) === mine;
        $('#result-title').textContent = view.you === null ? `${view.winners.map(s => view.players[s].name).join('と')}の勝ち` : won ? '味方の勝ち' : '相手の勝ち';
        $('#result-calc').textContent = `${view.round}回で決着。級は 味方 ${levelName(view.levels[mine])}・相手 ${levelName(view.levels[1 - mine])}`;
        $('#again').hidden = view.you === null;   // 観戦者は再戦できない
        $('#result-list').innerHTML = view.players.map(p => `<li class="${view.winners.includes(p.id) ? 'winner' : ''} ${p.id === view.you ? 'mine' : ''}">
            <span class="badge ${teamOf(p.id) === mine ? 'farm' : 'foe'}">${teamOf(p.id) === mine ? '味方' : '相手'}</span><span class="r-name">${escapeHtml(p.name)}</span></li>`).join('');
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }

    banner(text, cls = '') {
        const el = $('#banner');
        el.textContent = text;
        el.className = `banner ${cls}`;
        void el.offsetWidth;
        el.classList.add('show');
        clearTimeout(this.bannerTimer);
        this.bannerTimer = setTimeout(() => el.classList.remove('show'), BANNER_MS);
    }
}
