/**
 * ダーツの画面
 * - 上から：帯（ホーム・ヒント・履歴・サウンド・遊び方）・スコア表・ボード・下半分の「狙う場所」（#pad）
 * - 狙う：#pad をドラッグすると、狙い（照準）が動く。指の動きの分だけ照準が動く（指の下にボードがなくてよい）。指を離したところが狙いで、離すと投げる
 *   指を「狙う場所」の外（少し余裕を取る）へ出して離すと、投げずに取りやめる
 *   指の少し上に、狙いの周りを拡大した照準（#loupe）を出す。ばらつきの円は、指を置いている間、大きくなったり小さくなったりする
 * - 投げた位置は、狙い・ばらつき・シードから、ゲーム（game.js）が決める。画面は、ビューの出来事（throw）を受けて描く
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import * as Motion from './motion/motion.js';
import { boardInner, aimMarkup, dartMarkup, targetMarkup, SEAT_MARKS } from './art.js';
import { breathSpread, WORLD, R_DOUBLE_OUT, SPREAD_MIN_HUMAN, SPREAD_MAX_HUMAN } from './board.js';
import { MODE_NAMES, MAX_PLAYERS, STARTS, MODES, bustText, usesMarks, ownerOf, isScoreRace } from './game.js';
import { normalizeLevel } from './cpu-player.js';
import { createSeed } from './random.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'darts';
const SETTINGS_KEY = 'darts.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const $ = (id) => document.getElementById(id);
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SVG_NS = 'http://www.w3.org/2000/svg';

const GAIN = 0.62;            // 指の動き（ボードの上の見かけの距離）に対する、照準の動きの割合
const MIN_HOLD_MS = 180;      // これより短いタップでは投げない（誤って触れたとき）
const CANCEL_MARGIN = 48;     // 「狙う場所」の外へこれ（px）より出て離すと取りやめ（狙いの調整で少し出るのは許す）
const LOUPE_SIZE = 120;
const LOUPE_LIFT = 96;        // 指の少し上
const DEFAULT_SETTINGS = { level: 'normal', mode: '01', start: 501, doubleOut: false, players: 2 };

function loadSettings(key = SETTINGS_KEY) {
    try {
        const s = loadJson(key, null);
        return {
            level: normalizeLevel(s?.level),
            mode: MODES.includes(s?.mode) ? s.mode : DEFAULT_SETTINGS.mode,
            start: STARTS.includes(s?.start) ? s.start : DEFAULT_SETTINGS.start,
            doubleOut: s?.doubleOut === true,
            players: Number.isInteger(s?.players) && s.players >= 1 && s.players <= MAX_PLAYERS ? s.players : DEFAULT_SETTINGS.players
        };
    } catch {
        return { ...DEFAULT_SETTINGS };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// 指（x, y）が、狙う場所（rect）から余裕を超えて外にあるか
export function outsidePad(x, y, rect, margin = CANCEL_MARGIN) {
    return x < rect.left - margin || x > rect.right + margin || y < rect.top - margin || y > rect.bottom + margin;
}

// 1人で遊んだときの題：カウントアップは点、01・クリケット・陣取りは上がったかどうかと投数（short は投数を省く：上の帯の幅に合わせる）
export function soloTitle(mode, player, won, short = false) {
    if (isScoreRace(mode)) return `${player.score}点`;
    if (won) return `上がり（${player.thrown}投）`;
    return short ? '上がれませんでした' : `上がれませんでした（${player.thrown}投）`;
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.aim = { x: 0, y: 0 };    // 狙い（mm）。次の 1 投の最初も、前の狙いから始める
        this.aiming = null;           // ドラッグ中の状態
        this.spread = SPREAD_MAX_HUMAN;
        this.hint = null;             // ヒント { seq, x, y, label }
        this.sending = false;         // 投げた操作を送って、結果を待っている
        this.sentSeq = 0;
        this.resultShown = false;
        this.resultTimer = null;
        this.lastSeq = 0;
        this.log = [];
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2〜4人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'ダーツ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            minPlayers: 2,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] },
                { key: 'mode', label: 'ゲーム', options: MODES.map(m => ({ value: m, label: MODE_NAMES[m] })) },
                { key: 'start', label: '01 の持ち点', options: STARTS.map(n => ({ value: n, label: String(n) })) },
                { key: 'doubleOut', label: 'ダブルアウト', options: [{ value: false, label: 'なし' }, { value: true, label: 'あり' }] }
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => this.showTitle()
        });
        this.bind();
        this.drawStaticArt();
        // 動き：CSS の動きの長さに倍率を掛け、「視差効果を減らす」なら動かさない
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
    }

    drawStaticArt() {
        $('board-art').innerHTML = boardInner();
        $('loupe-art').innerHTML = boardInner();
        const art = document.createElementNS(SVG_NS, 'svg');
        art.setAttribute('viewBox', '-200 -200 400 400');
        art.classList.add('board');
        art.innerHTML = boardInner()
            + [[0, -103, 0], [-8, -99, 1], [48, -150, 2]].map(([x, y, seat]) => dartMarkup(x, y, seat)).join('');
        $('title-art').appendChild(art);
        renderHelpPictures($('help'));
    }

    bind() {
        // 設定
        const choose = (id, attr, apply) => $(id).addEventListener('click', e => {
            const b = e.target.closest(`button[data-${attr}]`);
            if (!b) return;
            apply(b.dataset[attr]);
            saveSettings(this.settings);
            this.renderSettings();
        });
        choose('mode', 'mode', v => { this.settings.mode = v; });
        choose('start-points', 'start', v => { this.settings.start = Number(v); });
        choose('players', 'players', v => { this.settings.players = Number(v); });
        choose('level', 'level', v => { this.settings.level = v; });
        $('double-out').addEventListener('change', e => {
            this.settings.doubleOut = e.target.checked;
            saveSettings(this.settings);
        });
        guardStart($('start'), peekSavedGame, () => this.startNew());
        $('resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (!saved) {
                notifyBrokenSave();
                this.showTitle();
                return;
            }
            try {
                this.start(saved);
            } catch (error) {
                // 前の版で保存した、いまは再現できない記録：捨てて、タイトルに戻る
                console.error(error);
                clearSavedGame();
                this.showTitle();
            }
        });
        // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
        $('home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('online-button').addEventListener('click', () => this.online.open());
        $('hint').addEventListener('click', () => this.showHint());
        $('open-log').addEventListener('click', () => {
            this.renderLog();
            $('log-dialog').showModal();
        });
        // 遊び方
        const help = $('help');
        $('open-help-title').addEventListener('click', () => help.showModal());
        $('open-help-game').addEventListener('click', () => {
            this.cancelAim();
            this.controller?.pause?.(); // ローカル対戦だけ、読んでいる間 CPU を止める
            help.showModal();
        });
        help.addEventListener('close', () => this.controller?.resume?.());
        document.querySelectorAll('dialog').forEach(d => {
            d.querySelector('.close')?.addEventListener('click', () => d.close());
            // 外側を押したら閉じる（結果は閉じない）
            if (d.id !== 'result') d.addEventListener('click', e => { if (e.target === d) d.close(); });
        });
        // 結果
        $('look').addEventListener('click', () => $('result').close());
        $('again').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
            else this.playAgain();
        });
        $('result-home').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) this.online.leave();
            else this.showTitle();
        });
        // 狙う場所
        const pad = $('pad');
        pad.addEventListener('pointerdown', e => this.onPointerDown(e));
        pad.addEventListener('pointermove', e => this.onPointerMove(e));
        pad.addEventListener('pointerup', e => this.onPointerUp(e));
        pad.addEventListener('pointercancel', () => this.cancelAim());
        pad.addEventListener('lostpointercapture', () => this.cancelAim());
        // 別のタブに移ったら、狙いをやめる
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.cancelAim(); });
        // 長押しのメニューを出さない
        document.addEventListener('contextmenu', e => e.preventDefault());
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.cancelAim();
        this.controller?.stop();
        this.controller = null;
        this.resultTimer?.();
        this.resultTimer = null;
        this.renderSettings();
        $('resume').hidden = !peekSavedGame();
        $('start').className = $('resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('online-button').hidden = !this.online.available;
        $('screen-game').hidden = true;
        $('screen-title').hidden = false;
    }

    renderSettings() {
        const s = this.settings;
        const mark = (sel, attr, value) => document.querySelectorAll(sel).forEach(b => b.setAttribute('aria-checked', String(b.dataset[attr] === String(value))));
        mark('#mode button', 'mode', s.mode);
        mark('#start-points button', 'start', s.start);
        mark('#players button', 'players', s.players);
        mark('#level button', 'level', s.level);
        $('double-out').checked = s.doubleOut;
        $('row-start').hidden = s.mode !== '01';
        $('row-double').hidden = s.mode !== '01';
        $('row-level').hidden = s.players < 2; // ひとりのときは CPU がいない
    }

    startNew() {
        saveStartSettings(START_KEY, this.settings);
        const { level, mode, start, doubleOut, players } = this.settings;
        clearSavedGame();
        const list = [{ name: currentUser() || 'あなた' }];
        for (let i = 1; i < players; i++) list.push({ name: players > 2 ? `CPU${i}` : 'CPU', isCPU: true });
        this.start({ players: list, options: { mode, start, doubleOut }, level });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.startNew();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY) };
        try {
            this.startNew();
        } finally {
            this.settings = chosen;
        }
    }

    start(setup) {
        const controller = new LocalGameController(setup, {
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message)
        });
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    onControllerUpdate() {
        const previous = this.view;
        this.render();
        this.playUpdateSound(previous);
    }

    onControllerError(message) {
        this.sending = false;
        music.play('error');
        this.toast(message);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.cancelAim();
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        const view = controller.getView();
        this.view = null;
        this.resultShown = view.over;
        this.lastSeq = view.eventSeq;
        this.hint = null;
        this.sending = false;
        this.aim = { x: 0, y: -103 };
        this.log = [];
        $('callout').classList.remove('show');
        $('screen-title').hidden = true;
        $('screen-game').hidden = false;
        this.render({ still: true });
    }

    // ---- 描画 ----

    get myTurn() {
        const v = this.view;
        return !!v && !v.over && v.current === v.seat;
    }

    get canThrow() {
        return this.myTurn && !this.sending && !document.querySelector('dialog[open]') && !this.controller?.paused;
    }

    render({ still = false } = {}) {
        const view = this.controller.getView();
        this.view = view;
        if (view.eventSeq !== this.sentSeq) this.sending = false;
        if (this.hint && this.hint.seq !== view.eventSeq) this.hint = null;
        $('hint').disabled = !this.myTurn;
        $('hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        this.collectLog(view);
        const fresh = new Set();
        const thrown = view.events.filter(e => e.seq > this.lastSeq && e.type === 'throw');
        if (!still) thrown.forEach(e => fresh.add(throwKey(e)));
        this.lastSeq = view.eventSeq;
        this.renderTurn();
        this.renderScores();
        this.renderBoard(fresh);
        this.renderPad();
        if (!still && thrown.length) this.announce(thrown.at(-1));
        if (view.over && !this.resultShown) {
            this.resultShown = true;
            this.cancelAim();
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, 1300);
        }
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。1台で人が交代する対戦（人が2人以上）は送らない
    recordLocalResult(v) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.seed}`, outcome: outcomeOf(v) });
    }

    // 1回の更新に1つの音。刺さった音（ブル・トリプル・ダブル・バーストを優先）、なければ、自分の番になったときのチャイム
    playUpdateSound(previous) {
        const v = this.view;
        if (!previous) return;
        if (v.over) {
            if (!previous.over) {
                music.play(v.seat === null ? 'win' : { win: 'win', draw: 'notify', loss: 'lose' }[outcomeOf(v)]);
                this.recordLocalResult(v);
            }
            return;
        }
        const last = v.events.filter(e => e.type === 'throw' && e.seq > previous.eventSeq).at(-1);
        if (last) {
            music.play(last.bust ? 'bust' : last.ring === 'bull' ? 'bull' : last.ring === 'triple' ? 'triple' : last.ring === 'double' ? 'double' : last.ring === 'miss' ? 'error' : 'stick');
            return;
        }
        if (this.myTurn && !(previous.current === previous.seat)) music.play('turn');
    }

    nameOf(seat) {
        return seat === this.view.seat ? (currentUser() || 'あなた') : this.view.players[seat].name;
    }

    renderTurn() {
        const v = this.view;
        let text;
        if (v.over) text = escapeHtml(this.resultLine(true));
        else {
            // ラウンドの上限も出す（達すると終わる）。幅 375 で番の名前が切れないように、小さい字にする
            const who = this.myTurn ? 'あなたの番' : `${this.nameOf(v.current)}の番`;
            text = `<small class="round">R${v.round}/${v.roundLimit}</small> ${escapeHtml(who)}`;
        }
        $('turn-info').innerHTML = text;
    }

    resultLine(short = false) {
        const v = this.view;
        if (v.players.length === 1) return soloTitle(v.mode, v.players[0], v.winners.length > 0, short);
        if (v.winners.length === 0) return '上がれませんでした';
        if (v.winners.length > 1) {
            if (v.winners.length === v.players.length) return '引き分け';
            return v.winners.includes(v.seat) ? '同点で1位' : `${v.winners.map(s => this.nameOf(s)).join('・')}の勝ち`;
        }
        return v.winners[0] === v.seat ? 'あなたの勝ち' : `${this.nameOf(v.winners[0])}の勝ち`;
    }

    // スコア表：01 とカウントアップは人ごとのカード、クリケットは表（印は ／ ✕ ⊗ の形で表す）
    renderScores() {
        const v = this.view;
        const wrap = $('scores');
        wrap.dataset.mode = v.mode;
        wrap.dataset.count = String(v.players.length);
        if (usesMarks(v.mode)) {
            wrap.dataset.mode = 'cricket';
            wrap.innerHTML = this.cricketHtml();
            return;
        }
        wrap.innerHTML = v.players.map((p, i) => {
            const cls = ['sc', !v.over && v.current === i ? 'cur' : '', v.winners.includes(i) ? 'won' : '', i === v.seat ? 'me' : 'rival'].join(' ');
            const sub = v.mode === '01' ? `平均 ${p.average.toFixed(1)}` : v.mode === 'shanghai' && !v.over ? `狙い ${v.target}` : `${p.thrown}投`;
            const turnNote = v.mode === '01' && !v.over && v.current === i && v.turn.throws.length
                ? `<span class="sc-turn${v.turn.bust ? ' bust' : ''}">${v.turn.bust ? 'バースト' : `−${v.turn.throws.reduce((a, t) => a + t.scored, 0)}`}</span>` : '';
            return `<div class="${cls}" data-seat="${i}"><span class="sc-name"><span class="seat-mark seat${i}" aria-hidden="true">${SEAT_MARKS[i]}</span>${escapeHtml(this.nameOf(i))}</span>`
                + `<span class="sc-num">${p.score}</span><span class="sc-sub">${sub}${turnNote}</span></div>`;
        }).join('');
    }

    cricketHtml() {
        const v = this.view;
        const glyph = (n) => (n >= 3 ? '<span class="mk closed" title="閉じた">⊗</span>' : n === 2 ? '<span class="mk" title="2">✕</span>' : n === 1 ? '<span class="mk" title="1">／</span>' : '<span class="mk none">·</span>');
        const territory = v.mode === 'territory';
        const marks = v.players.map(p => p.marks);
        // 陣取りで、ほかの人が取った数字は、もう取れない印にする
        const cell = (p, i, t) => (territory && ![null, i].includes(ownerOf(marks, t)) ? '<span class="mk none" title="取られた">−</span>' : glyph(p.marks[t]));
        const head = `<tr><th></th>${v.targets.map(t => `<th>${t === 25 ? 'B' : t}</th>`).join('')}<th>${territory ? '数' : '点'}</th></tr>`;
        const rows = v.players.map((p, i) => {
            const cls = [!v.over && v.current === i ? 'cur' : '', v.winners.includes(i) ? 'won' : ''].join(' ');
            return `<tr class="${cls}"><th class="nm"><span class="seat-mark seat${i}" aria-hidden="true">${SEAT_MARKS[i]}</span>${escapeHtml(this.nameOf(i))}</th>`
                + `${v.targets.map(t => `<td>${cell(p, i, t)}</td>`).join('')}<td class="pt">${p.score}</td></tr>`;
        }).join('');
        return `<table class="cricket" aria-label="${territory ? '陣取り' : 'クリケット'}の得点表"><thead>${head}</thead><tbody>${rows}</tbody></table>`;
    }

    // ボード：刺さったダーツ（今の番の分。番が替わった直後は、前の番の分を薄く）と、ヒント
    renderBoard(fresh = new Set()) {
        const v = this.view;
        const turn = v.turn.throws.length ? v.turn : (v.previousTurn ?? v.turn);
        const old = !v.turn.throws.length && !!v.previousTurn;
        $('layer-darts').innerHTML = turn.throws.map(t => dartMarkup(t.x, t.y, turn.seat, { old, fresh: fresh.has(throwKey({ seat: turn.seat, ...t })) })).join('');
        const h = this.hint;
        // シャンハイは、今の数字の扇形を示す
        $('layer-hint').innerHTML = (v.mode === 'shanghai' && !v.over ? targetMarkup(v.target) : '') + (h && this.myTurn
            ? `<circle class="hint-ring recommended" cx="${h.x}" cy="${h.y}" r="16"/><circle class="hint-dot" cx="${h.x}" cy="${h.y}" r="2.4"/>`
            : '');
        this.drawAim();
    }

    // 照準の層：ドラッグ中は、十字とばらつきの円。それ以外は、自分の番の間、前の狙いの十字を薄く出す
    drawAim() {
        const layer = $('layer-aim');
        if (this.aiming) layer.innerHTML = aimMarkup(this.aim.x, this.aim.y, this.spread);
        else if (this.myTurn) layer.innerHTML = `<g class="aim-idle">${aimMarkup(this.aim.x, this.aim.y, 0)}</g>`;
        else layer.innerHTML = '';
    }

    // 下の欄：この番に投げた 3 本と、案内（今の番がまだ 0 本なら、直前の番の分を、だれの投か添えて薄く出す）
    renderPad() {
        const v = this.view;
        const mine = this.myTurn;
        const old = !v.over && !v.turn.throws.length && !!v.previousTurn;
        const turn = old ? v.previousTurn : v.turn;
        const throws = turn.throws;
        $('chip-owner').textContent = old ? `${SEAT_MARKS[turn.seat]} ${this.nameOf(turn.seat)}の前の番` : '';
        $('dart-chips').classList.toggle('old', old);
        const chips = [];
        for (let i = 0; i < v.dartsPerTurn; i++) {
            const t = throws[i];
            if (t) chips.push(`<span class="dchip${t.bust ? ' bust' : ''}"><b>${escapeHtml(t.label)}</b><i>${t.bust ? 'バースト' : `${v.mode === 'shanghai' ? t.scored : t.points}点`}</i></span>`);
            else chips.push('<span class="dchip empty"><b>—</b><i>&nbsp;</i></span>');
        }
        $('dart-chips').innerHTML = chips.join('');
        let text;
        if (v.over) text = this.resultLine();
        else if (mine) text = this.hint ? `おすすめ：${this.hint.label}（印のところ）` : v.mode === 'shanghai' ? `今の数字は ${v.target}。ドラッグして狙い、離して投げる` : 'ここをドラッグして狙い、指を離して投げる';
        else text = `${this.nameOf(v.current)}が投げています…`;
        $('pad-text').textContent = text;
        $('pad').dataset.state = v.over ? 'over' : mine ? 'mine' : 'wait';
        if (v.over) $('pad-text').innerHTML = `${escapeHtml(this.resultLine())}　<button type="button" class="link inline" id="show-result">結果</button>`;
        $('show-result')?.addEventListener('click', () => this.showResult());
        if (!this.aiming) $('breath-bar').style.width = '0%';
    }

    // 投げた結果を、ボードの上に大きく出す
    announce(event) {
        const v = this.view;
        const mine = event.seat === v.seat;
        let text;
        if (event.bust) text = bustText(event);
        else if (event.ring === 'miss') text = '外れ';
        else text = `${event.name} ${v.mode === 'shanghai' ? event.scored : event.points}点`;
        if (v.over && v.result?.reason === 'shanghai' && event.seat === v.winners[0] && event.seq === v.events.filter(e => e.type === 'throw').at(-1)?.seq) text = 'シャンハイ！';
        if (!mine) text = `${this.nameOf(event.seat)}　${text}`;
        const callout = $('callout');
        callout.textContent = text;
        callout.className = `callout ${event.bust ? 'bust' : event.ring} ${mine ? 'mine' : 'rival'}`;
        void callout.offsetWidth; // 動きを最初からやり直す
        callout.classList.add('show');
        clearTimeout(this.calloutTimer);
        this.calloutTimer = setTimeout(() => callout.classList.remove('show'), 1400);
        Motion.hold(420);
    }

    // ---- 狙って投げる ----

    // 画面の座標から、ボードの上の見かけの大きさ（1mm が何ピクセルか）
    pxPerMm() {
        return $('board').getBoundingClientRect().width / (2 * WORLD);
    }

    onPointerDown(e) {
        if (!this.canThrow || this.aiming) return;
        e.preventDefault();
        try { $('pad').setPointerCapture(e.pointerId); } catch { /* 取れなくても動く */ }
        this.hint = null;
        this.aiming = { id: e.pointerId, x0: e.clientX, y0: e.clientY, ax: this.aim.x, ay: this.aim.y, t0: performance.now(), cx: e.clientX, cy: e.clientY, rect: $('pad').getBoundingClientRect() };
        this.spread = SPREAD_MAX_HUMAN;
        $('loupe').hidden = false;
        music.play('select');
        this.placeLoupe();
        this.tick();
        this.renderBoard();
    }

    onPointerMove(e) {
        const a = this.aiming;
        if (!a || e.pointerId !== a.id) return;
        e.preventDefault();
        const k = GAIN / this.pxPerMm();
        const x = a.ax + (e.clientX - a.x0) * k;
        const y = a.ay + (e.clientY - a.y0) * k;
        // ボードの外へは出しすぎない（外は 0 点）
        const r = Math.hypot(x, y);
        const limit = R_DOUBLE_OUT + 22;
        const s = r > limit ? limit / r : 1;
        this.aim = { x: Math.round(x * s * 10) / 10, y: Math.round(y * s * 10) / 10 };
        a.cx = e.clientX;
        a.cy = e.clientY;
        this.placeLoupe();
        this.drawAim();
        this.setCancelling(outsidePad(e.clientX, e.clientY, a.rect));
    }

    // 外に出ている間は、狙いの印を薄くして、離すと取りやめになることを出す
    setCancelling(out) {
        const was = this.cancelling;
        this.cancelling = out;
        $('loupe').classList.toggle('cancelling', out);
        $('layer-aim').classList.toggle('cancelling', out);
        if (out) $('pad-text').textContent = '離すと取りやめ';
        else if (was) this.renderPad();
    }

    onPointerUp(e) {
        const a = this.aiming;
        if (!a || e.pointerId !== a.id) return;
        const held = performance.now() - a.t0;
        const spread = this.spread;
        const out = outsidePad(e.clientX, e.clientY, a.rect);
        if (out) this.aim = { x: a.ax, y: a.ay }; // 取りやめ：狙いも、指を置く前に戻す
        this.endAim();
        if (out || held < MIN_HOLD_MS) {
            music.play('cancel');
            this.drawAim();
            return;
        }
        this.throwDart(spread);
    }

    cancelAim() {
        if (!this.aiming) return;
        this.endAim();
        this.drawAim();
    }

    endAim() {
        const id = this.aiming?.id;
        this.aiming = null;
        cancelAnimationFrame(this.raf);
        $('loupe').hidden = true;
        this.setCancelling(false);
        $('breath-bar').style.width = '0%';
        try { if (id !== undefined && $('pad').hasPointerCapture(id)) $('pad').releasePointerCapture(id); } catch { /* 離せなくてよい */ }
    }

    // ばらつきの円を、時間とともに大きくしたり小さくしたりする
    tick() {
        const a = this.aiming;
        if (!a) return;
        this.spread = breathSpread((performance.now() - a.t0) / 1000);
        const level = 1 - (this.spread - SPREAD_MIN_HUMAN) / (SPREAD_MAX_HUMAN - SPREAD_MIN_HUMAN); // 小さいほど 1
        $('breath-bar').style.width = `${Math.round(level * 100)}%`;
        $('breath').classList.toggle('sharp', level > 0.85);
        this.drawAim();
        this.drawLoupe();
        this.raf = requestAnimationFrame(() => this.tick());
    }

    // 指の少し上に、狙いの周りを拡大して出す
    placeLoupe() {
        const a = this.aiming;
        if (!a) return;
        const loupe = $('loupe');
        const left = Math.min(window.innerWidth - LOUPE_SIZE - 6, Math.max(6, a.cx - LOUPE_SIZE / 2));
        const top = Math.max(6, a.cy - LOUPE_LIFT - LOUPE_SIZE / 2);
        loupe.style.left = `${left}px`;
        loupe.style.top = `${top}px`;
        this.drawLoupe();
    }

    drawLoupe() {
        const { x, y } = this.aim;
        $('loupe-svg').setAttribute('viewBox', `${x - 30} ${y - 30} 60 60`);
        $('loupe-aim').innerHTML = aimMarkup(x, y, this.spread);
    }

    throwDart(spread) {
        if (!this.canThrow) return;
        const command = { type: 'throw', x: this.aim.x, y: this.aim.y, spread: Math.round(spread * 10) / 10, seed: createSeed() };
        this.sentSeq = this.view.eventSeq;
        this.sending = true;
        clearTimeout(this.sendTimer);
        this.sendTimer = setTimeout(() => { this.sending = false; }, 5000); // 返事が来ないときは、また投げられるようにする
        const ok = this.controller.send(command);
        if (ok === false) this.sending = false;
        this.drawAim();
    }

    // ---- ヒント・履歴・結果 ----

    showHint() {
        if (!this.myTurn) return;
        const command = this.controller.suggest();
        if (!command) return;
        this.hint = { seq: this.view.eventSeq, x: command.x, y: command.y, label: command.label };
        music.play('select');
        this.aim = { x: command.x, y: command.y };
        this.renderBoard();
        this.renderPad();
    }

    collectLog(view) {
        const last = this.log.at(-1)?.seq ?? 0;
        for (const e of view.events) {
            if (e.seq <= last) continue;
            let text = null;
            if (e.type === 'throw') {
                const detail = e.bust ? bustText(e) : e.ring === 'miss' ? '外れ' : `${e.name} ${view.mode === 'shanghai' ? e.scored : e.points}点`;
                const extra = view.mode === '01' && !e.bust ? `（残り ${e.remaining}）` : '';
                const claim = e.claimed ? `（${e.claimed === 25 ? 'ブル' : e.claimed}を取った）` : '';
                text = `${this.nameOf(e.seat)}　${e.dart + 1}投目　${detail}${extra}${claim}`;
            } else if (e.type === 'turn') text = `${this.nameOf(e.seat)}の番（ラウンド${e.round}）`;
            else if (e.type === 'end') text = e.winners.length === 0 ? '上がれずに終了' : e.winners.length > 1 ? (e.winners.length === view.players.length ? '引き分け' : `${e.winners.map(s => this.nameOf(s)).join('・')}が同点で1位`) : `${this.nameOf(e.winners[0])}の勝ち`;
            if (text) this.log.push({ seq: e.seq, text });
        }
    }

    renderLog() {
        $('log').innerHTML = this.log.length
            ? this.log.map(l => `<li>${escapeHtml(l.text)}</li>`).reverse().join('')
            : '<li class="empty">まだ何も起きていません</li>';
    }

    showResult() {
        const v = this.view;
        if (!v?.over || $('screen-game').hidden) return;
        $('result-title').textContent = this.resultLine();
        const rows = v.players.map((p, i) => ({ p, i })).sort((a, b) => (v.mode === '01' ? a.p.score - b.p.score : b.p.score - a.p.score));
        const unit = v.mode === '01' ? '残り' : '';
        $('result-detail').innerHTML = `<ol class="rank">${rows.map(({ p, i }) => `<li class="${v.winners.includes(i) ? 'won' : ''}"><span>${SEAT_MARKS[i]} ${escapeHtml(this.nameOf(i))}</span><b>${unit}${p.score}</b><i>3投平均 ${p.average.toFixed(1)}</i></li>`).join('')}</ol>`;
        $('again').hidden = v.seat === null; // 観戦している人は、再戦できない
        $('result').showModal();
    }

    toast(message) {
        const t = $('toast');
        t.textContent = message;
        t.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
    }
}

// 自分の結果：win・loss・draw。ひとりで遊ぶときは、上がれたら勝ち（勝者なしなら負け）
function outcomeOf(v) {
    if (v.players.length === 1) return v.winners.length ? 'win' : 'loss';
    return outcomeFromWinners(v.winners, v.seat, v.players.length) ?? 'loss';
}

// 投げたものの目印（出来事と、番の記録の投で同じ値になる）
function throwKey(t) {
    return `${t.seat}:${t.dart}:${t.x}:${t.y}`;
}
