/**
 * 画面（タイトル・ゲーム・シート）
 * 画面はビューだけを見て描く。操作はコントローラーの send(seat, command) に渡す
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import {
    MIN_PLAYERS, MAX_PLAYERS, CELLS, BLOCKED, PARTS, ROLE_BY_KEY, GEAR_BY_KEY, DIRS, LEVELS, WINDS, TILE_NAMES,
    rowOf, colOf, adjacent
} from './data.js';
import { END_REASONS } from './game.js';
import { HELP_HTML } from './help.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';

// オンラインのコントローラーを、画面が使うローカルの形（send(seat, command)・canControl(seat) など）に合わせる
// オンラインでは自分の席だけを動かす。ヒント・待った・自動で引く処理はない（嵐のカードは自分で引く）
function onlineAdapter(net) {
    const mySeat = () => net.getView()?.you;
    return {
        isOnline: true,
        mode: 'team',
        net,
        getView: () => net.getView(),
        canControl: (seat) => seat === mySeat(),
        send: (seat, command) => seat === mySeat() && net.send(command),
        get awaitingResponse() { return net.awaitingResponse; },
        suggest: () => null,
        canUndo: () => false,
        undo: () => false,
        scheduleCpu() {},
        scheduleStorm() {},
        stop: () => net.stop()
    };
}

const INPUT_GUARD_MS = 450; // 盤面が切り替わった直後は、二度押しで次の操作が決まらないように待つ

// 自分の操作の音（コマンドの種類ごと）
const COMMAND_SOUND = {
    move: 'place', tunnel: 'place', navigate: 'place', dig: 'capture', excavate: 'draw', pickup: 'gain',
    collect: 'gain', water: 'pay', give: 'pay', calm: 'select', pass: 'select', storm: 'draw', gear: 'place', launch: 'win'
};

const SETTINGS_KEY = 'forbidden-desert.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const SLIDE_MS = 450;   // 嵐で動くタイル・嵐の目（CSS の transition と合わせる）
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
const ROLE_MARK = { archeologist: '考', climber: '登', explorer: '探', meteorologist: '気', navigator: '航', waterCarrier: '水' };
const PART = Object.fromEntries(PARTS.map(p => [p.key, p]));
const POWER_LABEL = { meteorologist: '静める', waterCarrier: 'くむ', navigator: '動かす' };
// ヒントが指す場面（手を打つと変わる）
const hintKey = (v) => JSON.stringify([v.logTotal, v.phase, v.actionsLeft, v.current]);

const $ = (id) => document.getElementById(id);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const svg = (body, cls = 'line-icon') => `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true">${body}</svg>`;
export const ICONS = {
    home: svg('<path d="M4 11 12 4l8 7"/><path d="M6 10v9h12v-9"/><path d="M10 19v-5h4v5"/>'),
    help: svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>'),
    log: svg('<path d="M6 4h12v16H6z"/><path d="M9 8h6M9 12h6M9 16h4"/>'),
    excavate: svg('<path d="M4 20h16"/><path d="M14 4l6 6-3 1-4-4z"/><path d="M13 7 6 14l2 2 7-7"/>'),
    pickup: svg('<path d="M12 3 4 8v8l8 5 8-5V8z"/><path d="M12 8v8M8 12h8"/>'),
    power: svg('<path d="m12 3 2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>'),
    share: svg('<path d="M12 3c3 4 5 6.5 5 9a5 5 0 0 1-10 0c0-2.5 2-5 5-9z"/>'),
    undo: svg('<path d="M9 7 4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 0 12h-2" transform="translate(0 -6)"/>'),
    pass: svg('<path d="M5 5l8 7-8 7z"/><path d="M17 5v14"/>'),
    // タイルの絵
    drop: svg('<path d="M12 3c3 4 5 6.5 5 9a5 5 0 0 1-10 0c0-2.5 2-5 5-9z"/>', 'tile-icon'),
    crash: svg('<path d="M3 14 21 6"/><path d="M8 12l2 5 3-1-1-4"/><path d="M14 9l1-4 3-1-1 4"/>', 'tile-icon'),
    launch: svg('<path d="M12 3c3 3 4 7 3 11H9C8 10 9 6 12 3z"/><path d="M9 14l-3 4h4M15 14l3 4h-4"/><circle cx="12" cy="9" r="1.4"/>', 'tile-icon'),
    tunnel: svg('<path d="M4 20V12a8 8 0 0 1 16 0v8"/><path d="M8 20v-7a4 4 0 0 1 8 0v7"/>', 'tile-icon'),
    gear: svg('<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>', 'tile-icon'),
    mirage: svg('<path d="M3 10c3-2 6 2 9 0s6-2 9 0"/><path d="M3 15c3-2 6 2 9 0s6-2 9 0"/>', 'tile-icon'),
    eye: svg('<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/>', 'peek-icon'),
    shield: svg('<path d="M3 12a9 9 0 0 1 18 0z"/><path d="M12 12v8a2 2 0 0 1-4 0"/>', 'shield-icon'),
    storm: svg('<path d="M4 9c4-4 12-4 16 0"/><path d="M6 13c3-3 9-3 12 0"/><path d="M9 17c2-1.5 4-1.5 6 0"/>', 'storm-icon')
};

function loadSettings(key = SETTINGS_KEY) {
    try {
        const s = loadJson(key, {});
        return {
            count: Number.isInteger(s.count) && s.count >= MIN_PLAYERS && s.count <= MAX_PLAYERS ? s.count : 3,
            level: Object.hasOwn(LEVELS, s.level) ? s.level : 'novice',
            windUp: WINDS.some(w => w.value === s.windUp) ? s.windUp : 0,
            mode: s.mode === 'all' ? 'all' : 'team'
        };
    } catch {
        return { count: 3, level: 'novice', windUp: 0, mode: 'team' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// ---- ビューから分かること ----

const posOfSeat = (v, seat) => v.players[seat].pos;
const cellAt = (v, pos) => v.cells[pos];
const isDiag = (v, seat) => v.players[seat].role === 'explorer';
function canLeave(v, seat) {
    const pos = posOfSeat(v, seat);
    if (cellAt(v, pos).sand < BLOCKED) return true;
    return v.players.some(p => p.role === 'climber' && p.pos === pos);
}
function canEnter(v, seat, pos) {
    const c = cellAt(v, pos);
    return !!c && (v.players[seat].role === 'climber' || c.sand < BLOCKED);
}
const reachOf = (v, seat) => {
    const pos = posOfSeat(v, seat);
    return [pos, ...adjacent(pos, isDiag(v, seat))].filter(p => cellAt(v, p));
};
const isTunnel = (c) => c && c.revealed && c.kind === 'tunnel' && c.sand < BLOCKED;

// 仲間 seat が、移動の決まりで limit マス以内に行けるマスと、その道。掘り出したトンネルどうしも1マス（仲間を連れるときは通れない）
function pathsWithin(v, seat, limit, carried = false) {
    const start = posOfSeat(v, seat);
    const prev = new Map([[start, -1]]);
    if (!canLeave(v, seat)) return new Map();
    let frontier = [start];
    for (let d = 0; d < limit && frontier.length; d++) {
        const next = [];
        frontier.forEach(u => {
            const steps = adjacent(u, isDiag(v, seat)).filter(p => canEnter(v, seat, p));
            if (!carried && isTunnel(cellAt(v, u))) v.cells.forEach((c, p) => { if (isTunnel(c)) steps.push(p); });
            steps.forEach(p => {
                if (prev.has(p)) return;
                prev.set(p, u);
                next.push(p);
            });
        });
        frontier = next;
    }
    const paths = new Map();
    prev.forEach((_, p) => {
        if (p === start) return;
        const path = [];
        for (let q = p; q !== start; q = prev.get(q)) path.unshift(q);
        paths.set(p, path);
    });
    return paths;
}

function stormText(card) {
    if (!card) return '';
    if (card.kind === 'wind') return `風：${DIRS[card.dir].name}へ ${card.n}`;
    return card.kind === 'up' ? '嵐が強まった' : '日差しが照りつけた';
}

function tileLabel(c) {
    if (!c.kind) return '';
    if (c.kind === 'clue') return `${PART[c.part].name}・${c.axis === 'row' ? '行' : '列'}`;
    return TILE_NAMES[c.kind];
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.pick = null;         // 盤面でマスを選んでいるとき：{ text, cells, onPick }
        this.sheetKind = null;
        this.cancelResult = null; // 結果を出す待ちの取り消し
        this.resultShown = false;
        this.hint = null;
        this.tileEls = new Map(); // home → タイルの要素（嵐で動くのを、同じ要素の位置の変化で見せる）
        ['home', 'open-help-game', 'open-log'].forEach(id => {
            $(id).innerHTML = ICONS[{ home: 'home', 'open-help-game': 'help', 'open-log': 'log' }[id]];
        });
        document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = ICONS[el.dataset.icon]; });
        $('title-art').innerHTML = this.titleArt();
        this.stormEl = document.createElement('div');
        this.stormEl.className = 'storm-eye';
        this.stormEl.innerHTML = ICONS.storm;
        $('board').append(this.stormEl);
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。足りない席は CPU
        this.online = new NetplayLobby({
            title: '禁断の砂漠',
            game: 'forbidden-desert',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'level', label: '難易度', options: Object.entries(LEVELS).map(([value, l]) => ({ value, label: l.name })) },
                { key: 'windUp', label: '風速', options: WINDS.map(({ value, label }) => ({ value, label })) }
            ],
            onStart: (net) => this.beginGame(this.controller?.net === net ? this.controller : onlineAdapter(net)),
            onUpdate: () => this.update(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        this.bindTitle();
        this.bindGame();
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    titleArt() {
        // 砂丘と飛行機のシルエット
        return `<svg viewBox="0 0 400 220" preserveAspectRatio="xMidYMid slice">
            <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0b66a"/><stop offset="1" stop-color="#e48a4a"/></linearGradient></defs>
            <rect width="400" height="220" fill="url(#sky)"/>
            <circle cx="300" cy="70" r="34" fill="#fde3a6" opacity=".9"/>
            <path d="M0 150 Q90 110 180 145 T400 130 V220 H0z" fill="#c9824a"/>
            <path d="M0 180 Q120 140 240 175 T400 165 V220 H0z" fill="#a9643a"/>
            <g fill="#4a2c1c" transform="translate(120 70) rotate(-8)"><path d="M0 14 L70 8 L74 14 L70 20 Z"/><path d="M28 12 L40 -8 L46 -8 L42 12Z"/><path d="M28 16 L40 36 L46 36 L42 16Z"/><path d="M64 9 L70 -2 L73 -2 L72 9Z"/></g>
        </svg>`;
    }

    // ---- タイトル ----

    bindTitle() {
        const seg = (id, key, parse = (v) => v) => $(id).addEventListener('click', event => {
            const button = event.target.closest('button');
            if (!button) return;
            this.settings[key] = parse(button.dataset[key]);
            saveSettings(this.settings);
            music.play('select');
            this.renderTitle();
        });
        seg('count', 'count', Number);
        seg('level', 'level');
        seg('windUp', 'windUp', Number);
        seg('mode', 'mode');
        guardStart($('start'), peekSavedGame, () => this.start());
        $('resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startWith(saved);
            else {
                notifyBrokenSave();
                this.renderTitle();
            }
        });
        $('open-help-title').addEventListener('click', () => this.openHelp());
        $('online-button').addEventListener('click', () => this.online.open());
    }

    renderTitle() {
        const mark = (id, key) => $(id).querySelectorAll('button').forEach(b => b.classList.toggle('on', String(this.settings[key]) === b.dataset[key]));
        mark('count', 'count');
        mark('level', 'level');
        $('windUp').querySelectorAll('button').forEach(b => b.classList.toggle('on', String(this.settings.windUp) === b.dataset.windUp));
        $('wind-note').textContent = `風速：${WINDS.find(w => w.value === this.settings.windUp).note}（始まりは目盛り${LEVELS[this.settings.level].start + this.settings.windUp}段目）`;
        mark('mode', 'mode');
        $('resume').hidden = !peekSavedGame();
        $('start').className = $('resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('online-button').hidden = !this.online.available;
    }

    showTitle() {
        this.cancelResult?.();
        this.controller?.stop();
        this.controller = null;
        this.closeSheet();
        this.setPick(null);
        $('screen-game').hidden = true;
        $('screen-title').hidden = false;
        this.renderTitle();
    }

    start() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level, windUp, mode } = this.settings;
        const players = Array.from({ length: count }, (_, i) => (mode === 'team'
            ? { name: i === 0 ? 'あなた' : CPU_NAMES[i - 1], isCPU: i > 0 }
            : { name: `${i + 1}P`, isCPU: false }));
        clearSavedGame();
        this.startWith({ players, options: { level, windUp }, mode });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.start();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY) };
        try {
            this.start();
        } finally {
            this.settings = chosen;
        }
    }

    startWith(setup) {
        let controller;
        try {
            controller = new LocalGameController(setup, {
                onUpdate: () => this.update(),
                onError: (message) => {
                    music.play('error');
                    this.toast(message);
                }
            });
        } catch (error) {
            console.error(error);
            clearSavedGame();
            this.toast('続きを読み込めませんでした');
            this.renderTitle();
            return;
        }
        this.beginGame(controller);
        controller.scheduleCpu();
        controller.scheduleStorm();
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.cancelResult?.();
        this.resultShown = false;
        this.hint = null;
        this.seenLog = null;
        this.guardUntil = 0;
        this.closeSheet();
        this.setPick(null);
        this.controller = controller;
        $('screen-title').hidden = true;
        $('screen-game').hidden = false;
        this.view = null;
        this.tileEls.forEach(el => el.remove());
        this.tileEls.clear();
        this.update();
    }

    // ---- ゲーム ----

    bindGame() {
        // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
        $('home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('open-help-game').addEventListener('click', () => this.openHelp());
        $('open-log').addEventListener('click', () => this.openLog());
        $('hint').addEventListener('click', () => this.showHint());
        $('pick-cancel').addEventListener('click', () => {
            music.play('cancel');
            this.setPick(null);
        });
        $('board').addEventListener('click', event => {
            if (this.guarded(event)) return;
            const el = event.target.closest('.tile');
            if (el) this.tapCell(Number(el.dataset.pos));
        });
        $('team').addEventListener('click', event => {
            const el = event.target.closest('[data-seat]');
            if (el) this.openPlayer(Number(el.dataset.seat));
        });
        $('news').addEventListener('click', () => this.openLog());
        $('end-result').addEventListener('click', () => this.openResult());
        $('end-again').addEventListener('click', () => (this.controller?.isOnline ? this.online.rematch() : this.playAgain())); // 結果のシートの「もう一度」と同じ
        $('actions').addEventListener('click', event => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'pass' && this.guarded(event)) return;
            if (button.getAttribute('aria-disabled') === 'true') this.toast(button.dataset.reason);
            else this.doAct(button.dataset.act);
        });
        $('overlay').addEventListener('click', event => {
            if (event.target === $('overlay') && !['result'].includes(this.sheetKind)) this.closeSheet();
        });
    }

    // 指やマウスの押下だけを待たせる（キーボードの操作は event.detail が 0）
    guarded(event) {
        return event.detail > 0 && performance.now() < (this.guardUntil ?? 0);
    }

    can(seat) {
        return !!this.controller?.canControl(seat);
    }

    // 手番の人を、この画面から動かせるか
    myTurn(v = this.view) {
        return !!v && !v.result && this.can(v.current) && !(this.controller?.mode === 'team' && v.players[v.current].isCPU);
    }

    send(seat, command) {
        if (!this.controller) return false;
        if (this.controller.awaitingResponse) return false;
        this.setPick(null);
        const ok = this.controller.send(seat, command);
        if (ok && !this.view?.result) {
            this.lastSent = true;
            music.play(COMMAND_SOUND[command.type] ?? 'place');
        }
        return ok;
    }

    update() {
        if (!this.controller) return;
        const v = this.controller.getView();
        if (!v) return;
        const prev = this.view;
        this.view = v;
        const boardKey = (x) => [x.logTotal, x.phase, x.current, x.actionsLeft].join(':');
        if (prev && boardKey(prev) !== boardKey(v)) this.guardUntil = performance.now() + INPUT_GUARD_MS;
        // 自分が続けて動かしている間は「読んだ」ことにする。番が戻ったときに、その間の記録をまとめて出す
        if (!prev || (this.myTurn(prev) && this.myTurn(v))) this.seenLog = v.logTotal;
        if (prev) this.playUpdateSound(prev, v);
        this.render();
        if (v.result && !this.resultShown) {
            this.resultShown = true;
            this.recordLocalResult(v);
            this.cancelResult = Motion.afterIdle(() => this.openResult(), 900);
        }
    }

    playUpdateSound(prev, v) {
        const mine = this.lastSent;
        this.lastSent = false;
        if (v.result) {
            if (!prev.result) music.play(v.result.won ? 'win' : 'lose');
            return;
        }
        if (v.logTotal === prev.logTotal || mine) return;
        const becameMine = this.myTurn(v) && !this.myTurn(prev);
        if (becameMine) music.play('turn');
        else if (this.myTurn(v) && v.phase === 'storm') music.play('draw'); // 自分の嵐のカードを自動で引いた
        else if (!this.myTurn(v) && v.current !== prev.current) music.play('notify');
    }

    render() {
        const v = this.view;
        this.renderStatus(v);
        this.renderBoard(v);
        this.renderTeam(v);
        this.renderActions(v);
        this.renderNews(v);
        this.markHint(v);
    }

    renderStatus(v) {
        const p = v.players[v.current];
        const role = ROLE_BY_KEY[p.role];
        const turn = v.result ? (v.result.won ? '脱出成功' : '遭難') : v.phase === 'storm' ? `嵐 残り${v.stormLeft}枚` : `行動 ${v.actionsLeft}`;
        $('status').innerHTML = `<span class="pawn" style="--pc:${role.color}">${ROLE_MARK[p.role]}</span>`
            + `<span class="who">${escapeHtml(p.name)}<small>${role.name}</small></span><span class="turn">${turn}</span>`;
        const ladder = v.ladder.map((n, i) => `<i class="${i === v.meter ? 'now' : i < v.meter ? 'past' : ''}">${n}</i>`).join('');
        const sandRate = Math.min(1, v.sand / v.sandTotal);
        const parts = v.parts.map(pt => `<span class="part-pip ${pt.state}" style="--pc:${PART[pt.key].color}" title="${PART[pt.key].name}">${PART[pt.key].short}</span>`).join('');
        $('meters').innerHTML = `<div class="meter m-storm" title="嵐の目盛り（引く枚数）"><b>嵐</b><span class="ladder">${ladder}<i class="skull">×</i></span></div>`
            + `<div class="meter m-sand" title="積もった砂"><b>砂</b><span class="bar"><span style="width:${(sandRate * 100).toFixed(0)}%"></span></span><em>${v.sand}/${v.sandTotal}</em></div>`
            + `<div class="meter parts" title="部品"><b>部品</b>${parts}</div>`;
    }

    // マスごとに行える行動（手番の人を動かせるとき）
    cellOptions(v, pos) {
        const out = [];
        if (!this.myTurn(v) || v.phase !== 'actions') return out;
        const seat = v.current;
        const me = v.players[seat];
        const myPos = me.pos;
        const c = cellAt(v, pos);
        if (!c) return out;
        if (v.actionsLeft > 0) {
            if (pos !== myPos && adjacent(myPos, isDiag(v, seat)).includes(pos) && canLeave(v, seat) && canEnter(v, seat, pos)) {
                out.push({ kind: 'move', label: 'ここへ移動', command: { type: 'move', to: pos } });
                if (me.role === 'climber') {
                    v.players.filter(q => q.id !== seat && q.pos === myPos).forEach(q => out.push({
                        kind: 'move', label: `${q.name}を連れて移動`, command: { type: 'move', to: pos, carry: q.id }
                    }));
                }
            }
            if (pos !== myPos && isTunnel(cellAt(v, myPos)) && isTunnel(c)) out.push({ kind: 'move', label: 'トンネルで移る', command: { type: 'tunnel', to: pos } });
            if (c.sand > 0 && reachOf(v, seat).includes(pos)) out.push({ kind: 'dig', label: '砂を取り除く', command: { type: 'dig', at: pos } });
            if (pos === myPos) {
                if (!c.revealed && c.sand === 0) out.push({ kind: 'here', label: '掘り出す', command: { type: 'excavate' } });
                if (c.sand === 0 && v.parts.some(pt => pt.state === 'placed' && pt.pos === pos)) out.push({ kind: 'here', label: '部品を拾う', command: { type: 'pickup' } });
                if (me.role === 'waterCarrier' && c.revealed && c.kind === 'water' && me.water < me.maxWater) out.push({ kind: 'here', label: '水をくむ', command: { type: 'collect' } });
            }
        }
        return out;
    }

    tapCell(pos) {
        const v = this.view;
        if (!v) return;
        if (this.pick) {
            if (this.pick.cells.includes(pos)) {
                const { onPick } = this.pick;
                this.setPick(null);
                onPick(pos);
            } else music.play('error');
            return;
        }
        const options = this.cellOptions(v, pos);
        const c = cellAt(v, pos);
        if (!options.length) {
            if (c) this.toast([this.cellInfo(v, pos), this.blockedReason(v, pos)].filter(Boolean).join('。'));
            return;
        }
        if (options.length === 1) {
            this.send(v.current, options[0].command);
            return;
        }
        music.play('select');
        this.guardUntil = performance.now() + INPUT_GUARD_MS;
        this.openSheet({
            kind: 'cell',
            title: this.cellInfo(v, pos),
            items: options.map(o => ({ label: o.label, primary: o.kind === 'move', run: () => this.send(v.current, o.command) })),
            close: 'やめる'
        });
    }

    // となりや今のタイルを押しても何もできないときの理由
    blockedReason(v, pos) {
        if (!this.myTurn(v) || v.phase !== 'actions') return '';
        const seat = v.current;
        const myPos = v.players[seat].pos;
        const near = adjacent(myPos, isDiag(v, seat)).includes(pos);
        if (pos !== myPos && !near) return '';
        if (v.actionsLeft <= 0) return '行動が残っていません';
        if (near && !canLeave(v, seat)) return '砂に埋もれていて動けません';
        if (near && !canEnter(v, seat, pos)) return 'ふさがったタイルには入れません';
        return '';
    }

    cellInfo(v, pos) {
        const c = cellAt(v, pos);
        if (!c) return '嵐の目';
        const name = c.kind ? `${tileLabel(c)}${c.peeked ? '（のぞいた）' : ''}` : c.back === 'water' ? '水の印のタイル' : c.back === 'crash' ? '墜落地点' : 'まだ掘り出していないタイル';
        return `${name}・砂 ${c.sand}${c.sand >= BLOCKED ? '（ふさがっている）' : ''}`;
    }

    renderBoard(v) {
        const board = $('board');
        const options = new Map();
        for (let pos = 0; pos < CELLS; pos++) options.set(pos, this.cellOptions(v, pos));
        const pickCells = new Set(this.pick?.cells ?? []);
        const seen = new Set();
        v.cells.forEach((c, pos) => {
            if (!c) return;
            seen.add(c.home);
            let el = this.tileEls.get(c.home);
            if (!el) {
                el = document.createElement('button');
                el.type = 'button';
                el.className = 'tile';
                board.append(el);
                this.tileEls.set(c.home, el);
            }
            if (el.dataset.pos !== undefined && el.dataset.pos !== String(pos)) Motion.hold(SLIDE_MS);
            el.dataset.pos = String(pos);
            el.style.setProperty('--r', rowOf(pos));
            el.style.setProperty('--c', colOf(pos));
            const opts = options.get(pos);
            el.className = [
                'tile', c.revealed ? 'open' : 'hidden', c.peeked ? 'peeked' : '', c.kind ? `k-${c.kind}` : `b-${c.back}`,
                c.sand >= BLOCKED ? 'blocked' : '', opts.some(o => o.kind === 'move') ? 'can-move' : '', opts.some(o => o.kind === 'dig') ? 'can-dig' : '',
                opts.some(o => o.kind === 'here') ? 'can-here' : '', pickCells.has(pos) ? 'pickable' : '', v.players[v.current].pos === pos ? 'current' : ''
            ].filter(Boolean).join(' ');
            el.setAttribute('aria-label', this.cellInfo(v, pos));
            el.innerHTML = this.tileHtml(v, c, pos);
        });
        this.tileEls.forEach((el, home) => {
            if (!seen.has(home)) {
                el.remove();
                this.tileEls.delete(home);
            }
        });
        if (this.stormEl.dataset.pos !== undefined && this.stormEl.dataset.pos !== String(v.storm)) Motion.hold(SLIDE_MS);
        this.stormEl.dataset.pos = String(v.storm);
        this.stormEl.style.setProperty('--r', rowOf(v.storm));
        this.stormEl.style.setProperty('--c', colOf(v.storm));
        const stormPart = v.parts.find(pt => pt.state === 'placed' && pt.pos === v.storm && !cellAt(v, v.storm));
        this.stormEl.classList.toggle('has-part', !!stormPart);
        this.stormEl.innerHTML = ICONS.storm + (stormPart ? this.partHtml(stormPart.key) : '');
    }

    partHtml(key) {
        return `<span class="part" style="--pc:${PART[key].color}" title="${PART[key].name}">${PART[key].short}</span>`;
    }

    tileHtml(v, c, pos) {
        let icon = '';
        let label = '';
        if (c.kind) {
            icon = {
                launch: ICONS.launch, crash: ICONS.crash, water: ICONS.drop, mirage: ICONS.mirage, tunnel: ICONS.tunnel, gear: ICONS.gear
            }[c.kind] ?? '';
            if (c.kind === 'clue') icon = `<span class="clue" style="--pc:${PART[c.part].color}">${PART[c.part].short}<i>${c.axis === 'row' ? '↔' : '↕'}</i></span>`;
            label = c.kind === 'clue' ? `${c.axis === 'row' ? 'この行' : 'この列'}` : TILE_NAMES[c.kind];
        } else if (c.back === 'water') icon = ICONS.drop;
        else if (c.back === 'crash') icon = ICONS.crash;
        const sand = c.sand > 0 ? `<span class="sand s${Math.min(c.sand, 4)}"><b>${c.sand}</b></span>` : '';
        const part = v.parts.filter(pt => pt.state === 'placed' && pt.pos === pos).map(pt => this.partHtml(pt.key)).join('');
        const shield = v.shields.some(s => s.pos === pos) ? ICONS.shield : '';
        const pawns = v.players.filter(p => p.pos === pos)
            .map(p => `<span class="pawn ${p.id === v.current ? 'active' : ''}" style="--pc:${ROLE_BY_KEY[p.role].color}" title="${escapeHtml(p.name)}">${ROLE_MARK[p.role]}</span>`).join('');
        return `<span class="face">${icon}${label ? `<span class="tl">${label}</span>` : ''}${c.peeked ? ICONS.eye : ''}</span>${sand}${part}${shield}<span class="pawns">${pawns}</span>`;
    }

    renderTeam(v) {
        $('team').classList.toggle('many', v.players.length >= 4);
        $('team').innerHTML = v.players.map(p => {
            const role = ROLE_BY_KEY[p.role];
            const drops = Array.from({ length: p.maxWater }, (_, i) => `<i class="${i < p.water ? 'full' : ''}"></i>`).join('');
            return `<button type="button" class="member ${p.id === v.current ? 'current' : ''} ${p.water <= 1 ? 'thirsty' : ''}" data-seat="${p.id}">
                <span class="pawn" style="--pc:${role.color}">${ROLE_MARK[p.role]}</span>
                <span class="mname">${escapeHtml(p.name)}${p.isCPU ? '<small>CPU</small>' : ''}</span>
                <span class="mrow"><span class="drops" aria-label="水 ${p.water}/${p.maxWater}">${drops}</span>${p.gear.length ? `<span class="gear-count" title="装備">装${p.gear.length}</span>` : ''}</span>
            </button>`;
        }).join('');
    }

    renderActions(v) {
        const mine = this.myTurn(v);
        const acting = mine && v.phase === 'actions';
        const me = v.players[v.current];
        // reason があるときは、押すと理由を出すために disabled にはしない
        const set = (act, enabled, reason = '') => {
            const b = $('actions').querySelector(`[data-act="${act}"]`);
            b.disabled = !enabled && !reason;
            b.setAttribute('aria-disabled', String(!enabled));
            b.dataset.reason = enabled ? '' : reason;
        };
        const here = cellAt(v, me.pos);
        const noAction = v.actionsLeft > 0 ? '' : '行動が残っていません';
        const excavateNo = noAction || (here.revealed ? 'このタイルは掘り出し済みです' : here.sand > 0 ? '先にこのタイルの砂を取り除きます' : '');
        set('excavate', acting && !excavateNo, acting ? excavateNo : '');
        const partHere = v.parts.some(pt => pt.state === 'placed' && pt.pos === me.pos);
        const pickupNo = noAction || (!partHere ? 'ここに部品はありません' : here.sand > 0 ? '先にこのタイルの砂を取り除きます' : '');
        set('pickup', acting && !pickupNo, acting ? pickupNo : '');
        $('power-label').textContent = POWER_LABEL[me.role] ?? '役割';
        set('power', acting);
        const sharers = v.players.filter(p => this.can(p.id));
        set('share', !v.result && sharers.length > 0 && (v.phase === 'actions' || v.phase === 'storm'));
        const undo = $('undo');
        undo.hidden = !!this.controller?.isOnline;
        set('undo', acting && !!this.controller?.canUndo?.());
        const pass = $('pass');
        // 離陸は、行動を使い切って嵐の段階に移ったあとでもできる
        const launch = mine && (v.phase === 'actions' || v.phase === 'storm') && v.launchReady;
        pass.classList.toggle('launch', launch);
        const storm = mine && v.phase === 'storm' && !launch;
        pass.lastChild.textContent = launch ? '離陸' : storm ? '嵐を引く' : acting && v.actionsLeft > 0 ? `終える(${v.actionsLeft})` : '終える';
        pass.title = acting && !launch ? `残り${v.actionsLeft}回の行動を残して終える` : '';
        set('pass', acting || storm || launch);
        $('hint').hidden = !this.controller || !!v.result || Boolean(this.controller.isOnline); // ヒントはローカル対戦だけ
        $('hint').disabled = !acting;
        // 終局のあと：結果を閉じたあとも開き直せるように、「結果」と「もう一度」を出す
        $('actions').hidden = !!v.result;
        $('end-bar').hidden = !v.result;
        $('end-again').hidden = Boolean(this.controller?.lobby?.spectator);
    }

    renderNews(v) {
        let text;
        if (v.result) text = END_REASONS[v.result.reason];
        else if (v.lastStorm && (v.phase === 'storm' || v.logs.at(-1)?.n === v.logTotal)) {
            const recent = v.logs.slice(-4).reverse().find(l => !l.text.endsWith('の手番'));
            text = v.phase === 'storm' ? `嵐 ${stormText(v.lastStorm)}` : recent?.text ?? '';
        }
        if (!text) {
            const recent = [...v.logs].reverse().find(l => !l.text.endsWith('の手番'));
            text = recent?.text ?? '';
        }
        const mine = this.myTurn(v);
        if (!v.result && mine) {
            // 前に自分が動かしたあとの出来事（新しい順）
            const since = v.logs.filter(l => l.n > (this.seenLog ?? v.logTotal) && !l.text.endsWith('の手番'));
            if (since.length) text = since.slice(-6).reverse().map(l => l.text).join(' / ');
            const me = v.players[v.current];
            if (v.phase === 'actions' && v.actionsLeft === 1 && me.gear.some(g => g.kind === 'throttle')) {
                text = `時間の加速は、最後の行動を使う前に。${text}`;
            }
            if (v.phase === 'storm' && this.controller?.stormHelp?.()) text = `水や装備を使えます。「嵐を引く」で続きます。${text}`;
        }
        if (this.pick) text = '';
        $('news').textContent = text;
    }

    doAct(act) {
        const v = this.view;
        if (!v) return;
        const seat = v.current;
        const me = v.players[seat];
        if (act === 'excavate') this.send(seat, { type: 'excavate' });
        else if (act === 'pickup') this.send(seat, { type: 'pickup' });
        else if (act === 'pass') this.send(seat, { type: v.launchReady ? 'launch' : v.phase === 'storm' ? 'storm' : 'pass' });
        else if (act === 'undo') {
            if (this.controller.undo()) music.play('cancel');
        } else if (act === 'share') this.openShare();
        else if (act === 'power') {
            if (me.role === 'meteorologist') this.send(seat, { type: 'calm' });
            else if (me.role === 'waterCarrier') this.send(seat, { type: 'collect' });
            else if (me.role === 'navigator') this.chooseNavigate();
            else this.openPlayer(seat);
        }
    }

    chooseNavigate() {
        const v = this.view;
        const seat = v.current;
        const others = v.players.filter(p => p.id !== seat);
        music.play('select');
        this.openSheet({
            kind: 'navigate',
            title: '動かす仲間',
            items: others.map(q => ({
                label: `${q.name}（${ROLE_BY_KEY[q.role].name}）`,
                run: () => {
                    const mates = q.role === 'climber' ? this.view.players.filter(r => r.id !== q.id && r.pos === q.pos) : [];
                    if (!mates.length) return this.pickNavigate(q);
                    this.openSheet({
                        kind: 'carry',
                        title: '一緒に連れて行く仲間',
                        items: [{ label: `${q.name}だけ動かす`, primary: true, run: () => this.pickNavigate(q) },
                            ...mates.map(r => ({ label: `${r.name}を連れて動かす`, run: () => this.pickNavigate(q, r) }))],
                        close: 'やめる'
                    });
                }
            })),
            close: 'やめる'
        });
    }

    // 航海士が動かす先を選ぶ。mate は登山家が連れて行く仲間
    pickNavigate(q, mate = null) {
        const seat = this.view.current;
        const paths = pathsWithin(this.view, q.id, 3, !!mate);
        if (!paths.size) {
            music.play('error');
            this.toast(`${q.name}は動けません`);
            return;
        }
        this.setPick({
            text: mate ? `${q.name}と${mate.name}を動かす先` : `${q.name}を動かす先`,
            cells: [...paths.keys()],
            onPick: (pos) => this.send(seat, { type: 'navigate', who: q.id, path: paths.get(pos), ...(mate ? { carry: mate.id } : {}) })
        });
    }

    // 水・装備：動かせる人ごとに、渡せる水・装備と、使える装備を並べる
    openShare() {
        const v = this.view;
        const html = [];
        const items = [];
        const holders = v.players.filter(p => this.can(p.id));
        holders.forEach(g => {
            const near = (q) => q.pos === g.pos || (g.role === 'waterCarrier' && adjacent(g.pos, false).includes(q.pos));
            v.players.filter(q => q.id !== g.id && near(q) && q.water < q.maxWater && g.water > 0).forEach(q => items.push({
                label: `${g.name}→${q.name}に水を1つ`, run: () => this.send(g.id, { type: 'water', to: q.id })
            }));
            g.gear.forEach(({ card, kind }) => {
                const info = GEAR_BY_KEY[kind];
                if (kind !== 'throttle' || (g.id === v.current && v.phase === 'actions')) {
                    items.push({ label: `${g.name}：${info.name}を使う`, primary: true, run: () => this.useGear(g.id, card, kind) });
                }
                v.players.filter(q => q.id !== g.id && q.pos === g.pos).forEach(q => items.push({
                    label: `${g.name}→${q.name}に${info.name}を渡す`, run: () => this.send(g.id, { type: 'give', to: q.id, card })
                }));
            });
        });
        v.players.forEach(p => {
            const gear = p.gear.map(({ kind }) => `<li><b>${GEAR_BY_KEY[kind].name}</b>：${GEAR_BY_KEY[kind].text}</li>`).join('');
            html.push(`<div class="share-row"><b>${escapeHtml(p.name)}</b>（${ROLE_BY_KEY[p.role].name}）水 ${p.water}/${p.maxWater}${gear ? `<ul>${gear}</ul>` : ''}</div>`);
        });
        if (!items.length) html.push('<p class="sheet-sub">今は渡せる水も、使える装備もありません。水と装備は同じタイルの仲間に渡せます（水運びはとなりにも）。</p>');
        music.play('select');
        this.openSheet({ kind: 'share', title: '水と装備', html: html.join(''), items, close: '閉じる', list: true });
    }

    useGear(seat, card, kind) {
        const v = this.view;
        const g = v.players[seat];
        if (kind === 'blaster') {
            const cells = reachOf(v, seat).filter(p => cellAt(v, p).sand > 0);
            if (!cells.length) return this.toast('砂のあるタイルがとなりにありません');
            return this.setPick({ text: '砂を吹き飛ばすタイル', cells, onPick: (pos) => this.send(seat, { type: 'gear', card, at: pos }) });
        }
        if (kind === 'terrascope') {
            const cells = v.cells.map((c, p) => (c && !c.revealed && !c.peeked ? p : -1)).filter(p => p >= 0);
            return this.setPick({ text: 'のぞくタイル', cells, onPick: (pos) => this.send(seat, { type: 'gear', card, at: pos }) });
        }
        if (kind === 'jetpack') {
            const cells = v.cells.map((c, p) => (c && c.sand < BLOCKED && p !== g.pos ? p : -1)).filter(p => p >= 0);
            return this.setPick({
                text: '飛ぶ先',
                cells,
                onPick: (pos) => {
                    const mates = this.view.players.filter(q => q.id !== seat && q.pos === g.pos);
                    if (!mates.length) return this.send(seat, { type: 'gear', card, at: pos });
                    this.openSheet({
                        kind: 'carry',
                        title: '一緒に連れて行く仲間',
                        items: [{ label: '1人で飛ぶ', primary: true, run: () => this.send(seat, { type: 'gear', card, at: pos }) },
                            ...mates.map(q => ({ label: `${q.name}を連れて飛ぶ`, run: () => this.send(seat, { type: 'gear', card, at: pos, carry: q.id }) }))],
                        close: 'やめる'
                    });
                }
            });
        }
        return this.send(seat, { type: 'gear', card });
    }

    setPick(pick) {
        this.pick = pick;
        $('pick-banner').hidden = !pick;
        if (pick) {
            $('pick-text').textContent = pick.text;
            this.closeSheet();
            music.play('select');
            this.guardUntil = performance.now() + INPUT_GUARD_MS;
        }
        this.syncHold();
        if (this.view) {
            this.renderBoard(this.view);
            this.renderNews(this.view);
        }
    }

    // ---- ヒント ----

    showHint() {
        const h = this.controller?.suggest();
        if (!h) return;
        const v = this.view;
        this.hint = { at: hintKey(v), ...h };
        music.play('select');
        this.toast(`おすすめ：${this.hintText(v, h.seat, h.command)}`);
        this.markHint(v);
    }

    hintText(v, seat, c) {
        switch (c.type) {
            case 'move': return `${this.dirText(v.players[seat].pos, c.to)}へ移動`;
            case 'tunnel': return 'トンネルで移る';
            case 'dig': return c.at === v.players[seat].pos ? '今のタイルの砂を取り除く' : `${this.dirText(v.players[seat].pos, c.at)}のタイルの砂を取り除く`;
            case 'excavate': return '今のタイルを掘り出す';
            case 'pickup': return '部品を拾う';
            case 'collect': return '井戸で水をくむ';
            case 'calm': return '嵐を静める';
            case 'navigate': return `${v.players[c.who].name}を動かす${c.carry !== undefined ? `（${v.players[c.carry].name}も一緒）` : ''}`;
            case 'water': return `${v.players[c.to].name}に水を渡す`;
            case 'give': return '装備を渡す';
            case 'gear': return `${GEAR_BY_KEY[v.players[seat].gear.find(g => g.card === c.card)?.kind]?.name ?? '装備'}を使う`;
            case 'launch': return '離陸する';
            case 'storm': return '嵐のカードを引く';
            default: return '手番を終える';
        }
    }

    dirText(from, to) {
        const dr = rowOf(to) - rowOf(from);
        const dc = colOf(to) - colOf(from);
        return `${dr < 0 ? '上' : dr > 0 ? '下' : ''}${dc < 0 ? '左' : dc > 0 ? '右' : ''}` || 'ここ';
    }

    markHint(v) {
        if (this.hint && this.hint.at !== hintKey(v)) this.hint = null;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const c = this.hint?.command;
        if (!c) return;
        const cell = c.to ?? c.at ?? (c.type === 'navigate' ? c.path.at(-1) : undefined);
        if (cell !== undefined) document.querySelector(`.tile[data-pos="${cell}"]`)?.classList.add('recommended');
        const act = { excavate: 'excavate', pickup: 'pickup', calm: 'power', collect: 'power', navigate: 'power', water: 'share', give: 'share', gear: 'share', pass: 'pass', launch: 'pass' }[c.type];
        if (act) $('actions').querySelector(`[data-act="${act}"]`)?.classList.add('recommended');
    }

    // ---- シート ----

    openPlayer(seat) {
        const v = this.view;
        const p = v.players[seat];
        const role = ROLE_BY_KEY[p.role];
        const gear = p.gear.map(({ kind }) => `<li><b>${GEAR_BY_KEY[kind].name}</b>：${GEAR_BY_KEY[kind].text}</li>`).join('');
        this.openSheet({
            kind: 'player',
            title: `${p.name}（${role.name}）`,
            html: `<p class="sheet-text">${role.text}</p><p class="sheet-sub">水 ${p.water}/${p.maxWater}</p>${gear ? `<ul class="gear-list">${gear}</ul>` : '<p class="sheet-sub">装備なし</p>'}`,
            close: '閉じる'
        });
    }

    openLog() {
        const v = this.view;
        if (!v) return;
        const html = `<ol class="log" id="log">${[...v.logs].reverse().map(l => `<li class="${l.head ? 'head' : ''}">${escapeHtml(l.text)}</li>`).join('')}</ol>`;
        this.openSheet({ kind: 'log', title: '記録', html, close: '閉じる' });
    }

    openHelp() {
        this.openSheet({ kind: 'help', title: '遊び方', html: HELP_HTML, close: '閉じる' });
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // 協力ゲームなので、クリアなら勝ち、失敗なら負け。id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view?.result) return;
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.seed}`, outcome: view.result.won ? 'win' : 'loss' });
    }

    openResult() {
        const v = this.view;
        if (!v?.result) return;
        const found = v.parts.filter(p => p.state === 'found').length;
        const last = v.logs.filter(l => !l.text.endsWith('の手番') && !/^(勝利！|敗北……)/.test(l.text)).slice(-3)
            .map(l => `<li>${escapeHtml(l.text)}</li>`).join('');
        this.openSheet({
            kind: 'result',
            title: v.result.won ? '脱出成功' : '遭難',
            html: `<p class="sheet-text">${END_REASONS[v.result.reason]}</p><p class="sheet-sub">${v.levelName}${v.windUp ? `（風速アップ+${v.windUp}）` : ''}・${v.players.length}人・${v.turnNo}手番目・部品 ${found}/4・砂 ${v.sand}/${v.sandTotal}</p>${last ? `<ul class="last-logs">${last}</ul>` : ''}`,
            items: [
                { label: 'もう一度', primary: true, run: () => (this.controller?.isOnline ? this.online.rematch() : this.playAgain()) },
                { label: 'タイトルへ', id: 'result-home', run: () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()) },
                { label: '盤面を見る', run: () => {} }
            ]
        });
    }

    openSheet({ kind = 'info', title, html = '', items = [], close = null, list = false }) {
        this.sheetKind = kind;
        $('sheet-title').textContent = title;
        $('sheet-body').innerHTML = html;
        $('sheet').classList.toggle('wide', kind === 'help' || kind === 'log' || kind === 'share');
        const buttons = $('sheet-buttons');
        buttons.classList.toggle('list', list || items.length > 3);
        buttons.innerHTML = '';
        items.forEach(item => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `btn ${item.primary ? 'primary' : 'secondary'}`;
            if (item.id) b.id = item.id;
            b.textContent = item.label;
            b.addEventListener('click', () => {
                this.closeSheet();
                item.run();
            });
            buttons.append(b);
        });
        if (close) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn ghost';
            b.textContent = close;
            b.addEventListener('click', () => {
                music.play('cancel');
                this.closeSheet();
            });
            buttons.append(b);
        }
        $('overlay').hidden = false;
        $('sheet-body').scrollTop = 0;
        this.syncHold();
    }

    closeSheet() {
        $('overlay').hidden = true;
        this.sheetKind = null;
        this.syncHold();
    }

    // シートやマス選びを開いている間は、ローカルの自動の進行を止める
    syncHold() {
        this.controller?.hold?.(!$('overlay').hidden || !!this.pick);
    }

    toast(message) {
        const el = $('toast');
        el.textContent = message;
        // 盤とおすすめの印を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('board').getBoundingClientRect();
        el.style.top = board.height ? `${Math.max(8, board.top - el.offsetHeight - 8)}px` : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
    }
}
