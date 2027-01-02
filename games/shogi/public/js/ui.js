/**
 * 画面（タイトル・対局・成りの確認・投了・終わり・棋譜・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 自分の駒を押すと、動ける升に点が付く。点の升を押すと指す。成れるときは「成る／成らない」を聞く（行き所がなくなるなら聞かずに成る）
 * - 持ち駒を押すと、打てる升に点が付く
 * - 直前の手の升を色で示す。王手のときは玉の升を赤くする
 * - 自分の側を盤の下に描く（CPU 戦で後手を選ぶと、盤を回して描く）。2人で遊ぶときは先手が下
 * - 持ち時間があるときは、持ち駒の帯の右に残りの時間を出す。時計の数字だけを短い間隔で描き直す（残り10秒で色を変え、知らせの音を1回鳴らす）
 *   CPU 戦では、アプリが隠れている間は時計を止める。オンラインでは止めず、相手の時計が0になったらサーバーに確かめてもらう（ping）
 */

import { SIZE, FIVE, SENTE, GOTE, HAND_TYPES, PROMOTE, HANDICAPS, sideOf, typeOf, randomSetup, effectiveType, KYOTO_FLIP, KYOTO_BASE, OU } from './rules.js';
import { createSeed } from './random.js';
import { KAN, PIECE_NAME, PIECE_CHAR, pieceName, squareName, sideNames, sideMarks, kifText } from './notation.js';
import { TORI } from './tori.js';
import LocalGameController, { loadSavedGame, clearSavedGame, CPU_MOVE_MS, peekSavedGame } from './game-controller.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import Game, { PLAYERS, CLOCK_PRESETS } from './game.js';
import { createGameView, attacksFrom, blockedReason, ruleTag } from './game-view.js';
import { createReview, replayViews, reviewButtonHtml, reviewStepOf, reviewLabel } from './review-kit.js';
import { createTurningFeed } from './turning-feed.js';
import { judgeAt, turningInfo, describe, THRESHOLD } from './turning-judge.js';
import { paintClocks } from './clock-ui.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, pieceHtml } from './art.js';
import { COLS as MINI_COLS, CELLS as MINI_CELLS, miniSquareName } from './mini.js';
import { pic } from './help-pictures.js';
import { music } from './music.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';
import { showRecordCopy } from './record-copy.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const TAP_GUARD_MS = 400;
const SETTINGS_KEY = 'shogi.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 900;
const PLACE_MS = 220;   // 置いた駒の動き（.piece.placed）の長さ
const REASON_TEXT = { checkmate: '詰み', resign: '投了', repetition: '千日手', 'perpetual-check': '連続王手の千日手', timeout: '時間切れ', check: '王手', king: '王を取った', try: '王が一番奥に到着', foul: '反則', 'bare-kings': '盤に玉だけ', 'no-progress': '手が進まない' };
// 遊び方。game は対局の options に足すもの
const KINDS = {
    standard: { label: '本将棋', game: {} },
    check: { label: '王手で勝ち', game: { goal: 'check' }, desc: '先に王手をかけたら勝ち' },
    mini: { label: '3×4', game: { variant: 'mini' }, small: true, desc: '王を取るか、王が一番奥に着いて取られなければ勝ち' },
    five: { label: '5×5', game: { variant: 'five' }, small: true, desc: '駒は6枚ずつ。成れるのは一番奥の段' },
    kyoto: { label: '京都', game: { variant: 'kyoto' }, small: true, desc: '王のほかは、指すたびに裏返る。持ち駒はどちらの面でも打てる' },
    nohand: { label: '持ち駒なし', game: { noHand: true }, desc: '取った駒は使えない。玉だけ・100手進展なしは引き分け' },
    fog: { label: '衝立', game: { fog: true }, desc: '相手の駒は見えない。反則9回で負け' },
    annan: { label: '安南', game: { annan: true }, fixed: true, desc: '真後ろに味方がいる駒は、その駒の動きになる' },
    tori: { label: '禽', game: { variant: 'tori' }, fixed: true, desc: '7×7の禽将棋。鳥の駒を使う。燕と鷹は奥の2段で必ず成る' }
};
// 駒落ちと初期配置のランダムがない遊び方（小さい盤か、最初の配置が決まっている）
const isFixed = (kind) => !!(KINDS[kind].small || KINDS[kind].fixed);
const KIND_OPTIONS = Object.entries(KINDS).map(([value, k]) => ({ value, label: k.label }));
const squareText = (board, sq) => (board.length === MINI_CELLS ? miniSquareName(sq) : squareName(sq));
const CLOCK_TICK_MS = 100;
const CLOCK_OPTIONS = Object.entries(CLOCK_PRESETS).map(([value, preset]) => ({ value, label: preset.label }));
const HANDICAP_IDS = ['none', ...Object.keys(HANDICAPS)];
const handicapLabel = (id) => HANDICAPS[id]?.label ?? '平手';
const GIVERS = ['cpu', 'you'];   // CPU 戦で駒を落とす側
const LAYOUT_OPTIONS = [{ value: 'standard', label: '通常の配置' }, { value: 'random', label: 'ランダム配置' }];

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 速さが「なし」（動きを減らす設定を含む）

// 分かれ目の点数付けを Web Worker で行う（CPU と同じファイル。使えなければ、その場で計算する）
function createWorkerJudge() {
    let worker = null;
    let seq = 0;
    const pending = new Map();
    const local = (job) => {
        try {
            job.resolve(judgeAt(job.turning));
        } catch (error) {
            job.reject(error);
        }
    };
    const start = () => {
        try {
            worker = new Worker(new URL('./cpu-worker.js', import.meta.url), { type: 'module' });
        } catch {
            return;
        }
        worker.addEventListener('message', (event) => {
            const { id, result, error } = event.data ?? {};
            const job = pending.get(id);
            if (!job) return;
            pending.delete(id);
            if (error) local(job);
            else job.resolve(result);
        });
        worker.addEventListener('error', (event) => {
            event.preventDefault?.();
            worker = null;
            const jobs = [...pending.values()];
            pending.clear();
            jobs.forEach(local);
        });
    };
    return (turning) => new Promise((resolve, reject) => {
        const job = { turning, resolve, reject };
        if (seq === 0) start();
        const id = ++seq;
        if (!worker) return void setTimeout(() => local(job), 30);
        pending.set(id, job);
        worker.postMessage({ id, turning });
    });
}

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', side: 0, clock: 'none', handicap: 'none', giver: 'cpu', layout: 'standard', kind: 'standard' };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            side: [0, 1].includes(saved.side) ? saved.side : defaults.side,
            clock: Object.hasOwn(CLOCK_PRESETS, saved.clock) ? saved.clock : defaults.clock,
            handicap: HANDICAP_IDS.includes(saved.handicap) ? saved.handicap : defaults.handicap,
            giver: GIVERS.includes(saved.giver) ? saved.giver : defaults.giver,
            layout: LAYOUT_OPTIONS.some(o => o.value === saved.layout) ? saved.layout : defaults.layout,
            kind: Object.hasOwn(KINDS, saved.kind) ? saved.kind : defaults.kind
        };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.selected = null;   // { from: 升 } か { drop: 駒の種類 }
        this.review = createReview({ fields: ['board', 'hands', 'lastMove', 'check', 'kings', 'current', 'ply'] });
        // 分かれ目（終局のあとの見返し）
        const judgeInWorker = createWorkerJudge();
        this.feed = createTurningFeed((ply) => {
            const i = this.turnFrames.findIndex(frame => frame.ply === ply);
            return judgeInWorker(turningInfo(this.turnFrames[i], this.turnFrames[i + 1]));
        });
        this.turning = null;   // 分かれ目の欄。終局のあと見返すときに読む（loadTurning）
        this.kifuPly = null;    // 棋譜で印を付ける手（見返していなければ null）
        this.pending = null;    // 成るかどうかを聞いている手 { from, to }
        this.placed = null;     // 置いたばかりの升（動きを付ける）
        this.lastSeq = 0;
        this.resultTimer = null;
        this.resultShown = false;
        this.clockTimer = null;
        this.lowWarned = null;    // 残り10秒の音を鳴らした手番（同じ手番では1回だけ）
        this.lastFlagPing = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: '将棋',
            game: 'shogi',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_MOVE_MS,
            minPlayers: PLAYERS,
            maxPlayers: PLAYERS,
            settings: [
                { key: 'kind', label: '遊び方（3×4・5×5・京都・安南・禽は駒落ち・配置なし）', options: KIND_OPTIONS },
                { key: 'clock', label: '持ち時間', options: CLOCK_OPTIONS },
                { key: 'handicap', label: '駒落ち', options: HANDICAP_IDS.map(value => ({ value, label: handicapLabel(value) })) },
                { key: 'giver', label: '駒を落とす側', options: [{ value: 'host', label: 'ホスト' }, { value: 'guest', label: '相手' }] },
                { key: 'layout', label: '初期配置（平手のみ）', options: LAYOUT_OPTIONS },
                cpuLevelSetting()
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.render(),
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
        this.renderHelp();
        // アプリが隠れている間は、CPU 戦の時計を止める（オンラインのコントローラーの pause・resume は何もしない）
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) this.controller?.pause?.();
            else this.controller?.resume?.();
        });
        // 窓が見えたまま操作がほかに移ったときは、持ち時間を使い、人がいる対局だけ止める（持ち時間なしや CPU どうしは進める）
        window.addEventListener('blur', () => {
            const game = this.controller?.game;
            if (game && (game.clockSeat?.() ?? null) !== null && game.players.some(p => !p.isCPU)) this.controller.pause?.();
        });
        window.addEventListener('focus', () => { if (!document.hidden) this.controller?.resume?.(); });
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
                onUpdate: () => this.render(),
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

    // ローカル対戦とオンライン対戦で同じ：前の対局の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        else document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.hintCommand = null;
        this.peek = null;
        this.view = null;
        this.review.reset();
        this.resetTurning();
        this.revealed = null;       // 衝立将棋の終局のあとに作り直した、隠れていた棋譜
        this.handoffSeat = null;    // 衝立将棋の2人対戦で、盤を見せている側
        this.selected = null;
        this.pending = null;
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
        if (!this.controller.isOnline) this.controller.scheduleCpu();
        if (document.hidden) controller.pause?.();
        clearInterval(this.clockTimer);
        this.clockTimer = setInterval(() => this.updateClocks(), CLOCK_TICK_MS);
    }

    // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, side, giver, layout, kind } = this.settings;
        const small = isFixed(kind);
        const handicap = small ? 'none' : this.settings.handicap;   // 3×4・5×5・安南には駒落ちがない
        // 駒落ちは、席1を上手にする（上手から指す）。CPU 戦では、駒を落とす側で人の席が決まる
        const upper = handicap === 'none' ? null : 1;
        const clock = CLOCK_PRESETS[this.settings.clock]?.clock ?? null;
        const players = mode === 'two'
            ? sideNames(upper).map(name => ({ name, isCPU: false }))
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        const humanSecond = upper === null ? side === 1 : giver === 'you';
        if (mode === 'cpu' && humanSecond) players.reverse();
        // ランダム配置は、平手だけ。seed を記録に入れるので、「続きから」と待ったでも同じ配置になる
        const random = upper === null && layout === 'random' && !small ? { layout, layoutSeed: createSeed() } : {};
        // startedAt は記録の id に使う（始めた時刻で対局を区別する）
        this.startGame({ players, options: { ...(clock ? { clock } : {}), ...(upper === null ? {} : { handicap, upper }), ...random, ...KINDS[kind].game, startedAt: Date.now() } });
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
        this.review.reset();
        this.resetTurning();
        clearInterval(this.clockTimer);
        this.clockTimer = null;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        const pick = (selector, key, parse = (v) => v) => $(selector).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        pick('#mode', 'mode');
        pick('#kind', 'kind');
        $('#handoff-ok').addEventListener('click', (event) => {
            // 指した直後の2回目の押しで、相手の盤を見せない（キーボードは detail が 0）
            if (event.detail > 0 && performance.now() - this.coveredAt < TAP_GUARD_MS) return;
            $('#handoff').close();
            this.handoffSeat = this.view?.you ?? null;
            this.render();
        });
        $('#handoff-home').addEventListener('click', () => this.showTitle());
        $('#handoff').addEventListener('cancel', event => event.preventDefault());
        pick('#layout', 'layout');
        pick('#cpu-level', 'level');
        pick('#side', 'side', Number);
        pick('#clock', 'clock');
        pick('#giver', 'giver');
        $('#handicap').addEventListener('click', (event) => {
            const step = Number(event.target.closest('button[data-step]')?.dataset.step ?? 0);
            if (!step) return;
            const i = Math.max(0, Math.min(HANDICAP_IDS.length - 1, HANDICAP_IDS.indexOf(this.settings.handicap) + step));
            this.settings.handicap = HANDICAP_IDS[i];
            saveSettings(this.settings);
            this.renderSetup();
        });
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startGame(saved);
            else {
                notifyBrokenSave();
                this.showTitle();
            }
        });
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#again').addEventListener('click', () => {
            if (!this.controller?.isOnline) return this.playAgain();
            $('#result').close();
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        $('#result-board').addEventListener('click', () => $('#result').close());
        // 結果を閉じて盤を見たあとの戻り口
        $('#result-open').addEventListener('click', () => this.showResult());
        $('#home').addEventListener('click', () => this.goHome());
        $('#undo').addEventListener('click', () => this.undo());
        $('#resign').addEventListener('click', () => this.askResign());
        $('#resign-yes').addEventListener('click', () => {
            $('#confirm-resign').close();
            this.selected = null;
            this.controller?.send({ type: 'resign' });
        });
        $('#open-kifu').addEventListener('click', () => {
            $('#kifu').showModal();
            this.scrollKifu();
        });
        $('#screen-game').addEventListener('click', (event) => {
            const delta = reviewStepOf(event);
            if (delta) this.stepReview(delta);
        });
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#promote-yes').addEventListener('click', () => this.answerPromote(true));
        $('#promote-no').addEventListener('click', () => this.answerPromote(false));
        $('#promote').addEventListener('close', () => {
            // 外を押して閉じたら、選び直す
            if (!this.pending) return;
            this.pending = null;
            this.render();
        });
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            // 窓の中の余白では閉じない。外側（背景）を押したときだけ閉じる
            dialog.addEventListener('click', event => {
                if (event.target !== dialog || dialog.id === 'handoff') return;
                const box = dialog.getBoundingClientRect();
                if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
            });
        });
        $('#board').addEventListener('click', (event) => {
            const cell = event.target.closest('[data-sq]');
            if (cell) this.onCell(Number(cell.dataset.sq));
        });
        for (const id of ['#hand-top', '#hand-bottom']) {
            $(id).addEventListener('click', (event) => {
                const chip = event.target.closest('[data-drop]');
                if (chip) this.onHand(Number(chip.dataset.drop));
            });
        }
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn;
    }

    movesFor(selected) {
        if (!selected || !this.view) return [];
        // 京都将棋の持ち駒は、どちらの面でも打てる
        const same = (drop) => drop !== null && (this.view.variant === 'kyoto' ? KYOTO_BASE[drop] === KYOTO_BASE[selected.drop] : drop === selected.drop);
        return this.view.moves.filter(m => (selected.drop ? same(m.drop) : m.from === selected.from));
    }

    // 駒の利きを見るだけの表示（もう一度押すか、駒のない升で消える）
    togglePeek(sq) {
        const board = this.shown.board;
        const had = this.peek !== null;
        this.peek = !board[sq] || this.peek?.sq === sq ? null : { sq, key: board.join() };
        if (this.peek) {
            music.play('select');
            const text = this.borrowedText(board, sq);
            if (text) this.toast(text, 2400);
        } else if (had) music.play('cancel');
        this.renderBoard(this.shown);
    }

    onCell(sq) {
        if (!this.view) return;
        // 自分の番でないとき（相手の手番・終局のあとの見返し）は、利きを見るだけ
        if (!this.myTurn()) return this.togglePeek(sq);
        const v = this.view;
        const p = v.board[sq];
        if (this.selected) {
            const targets = this.movesFor(this.selected).filter(m => m.to === sq);
            if (targets.length) {
                if (targets.length === 2) {
                    if (this.selected.drop) this.askFace(targets[0]);
                    else this.askPromote(targets[0]);
                }
                else this.play(targets[0]);
                return;
            }
            const why = p && sideOf(p) === v.current ? null : blockedReason(v, this.selected, sq);
            if (why) {
                this.selected = null;
                this.peek = null;
                music.play('error');
                this.toast(why, 2400);
                return this.render();
            }
        }
        if (p && sideOf(p) !== v.current) {
            this.selected = null;
            this.render();
            return this.togglePeek(sq);
        }
        this.peek = null;
        const same = this.selected?.from === sq;
        const had = !!this.selected;
        this.selected = !same && p ? { from: sq } : null;
        if (this.selected) this.selectSound();
        else if (had) music.play('cancel');
        this.render();
    }

    // 駒を選んだ音。指せる手が1つもなければ、理由を出す
    selectSound() {
        const why = blockedReason(this.view, this.selected);
        music.play(why ? 'error' : 'select');
        const text = [this.selected?.from === undefined ? '' : this.borrowedText(this.view.board, this.selected.from), why].filter(Boolean).join('。');
        if (text) this.toast(text, 2400);
    }

    // 安南将棋：後ろの味方の動きになっている駒の種類（なっていなければ null）
    borrowed(board, sq) {
        if (!this.view?.annan || !board[sq]) return null;
        const type = effectiveType(board, sq);
        return type === typeOf(board[sq]) ? null : type;
    }

    borrowedText(board, sq) {
        const type = this.borrowed(board, sq);
        return type === null ? '' : `後ろの${PIECE_NAME[type]}の動きになります`;
    }

    onHand(type) {
        if (!this.myTurn()) return;
        this.selected = this.selected?.drop === type ? null : { drop: type };
        this.peek = null;
        if (this.selected) this.selectSound();
        else music.play('cancel');
        this.render();
    }

    play(m) {
        this.selected = null;
        this.hintCommand = null;
        this.controller?.send(m.drop
            ? { type: 'drop', piece: m.drop, to: m.to }
            : { type: 'move', from: m.from, to: m.to, promote: m.promote });
    }

    askPromote(m) {
        const type = typeOf(this.view.board[m.from]);
        const side = this.view.current;
        const flipped = side !== this.bottomSide();
        this.pending = { from: m.from, to: m.to };
        $('#promote-title').textContent = '成りますか？';
        $('#promote-yes').innerHTML = `${pieceHtml(side, type + PROMOTE, { flipped })}成る`;
        $('#promote-no').innerHTML = `${pieceHtml(side, type, { flipped })}成らない`;
        $('#promote').showModal();
    }

    // 京都将棋：持ち駒を、どちらの面で打つかを聞く（成りの窓を使う）
    askFace(m) {
        const side = this.view.current;
        const flipped = side !== this.bottomSide();
        const base = KYOTO_BASE[m.drop];
        this.pending = { to: m.to, faces: [base, KYOTO_FLIP[base]] };
        $('#promote-title').textContent = 'どちらの面で打ちますか？';
        $('#promote-yes').innerHTML = `${pieceHtml(side, base, { flipped })}${PIECE_NAME[base]}`;
        $('#promote-no').innerHTML = `${pieceHtml(side, KYOTO_FLIP[base], { flipped })}${PIECE_NAME[KYOTO_FLIP[base]]}`;
        $('#promote').showModal();
    }

    answerPromote(promote) {
        const pending = this.pending;
        this.pending = null;
        $('#promote').close();
        if (pending?.faces) this.play({ drop: pending.faces[promote ? 0 : 1], to: pending.to });
        else if (pending) this.play({ from: pending.from, to: pending.to, drop: null, promote });
    }

    askResign() {
        const v = this.view;
        if (!v || v.over) return;
        const seat = v.twoPlayers ? v.current : v.you;
        $('#resign-text').textContent = v.twoPlayers ? `${this.sideText(seat)}が投了します。` : 'この対局を負けにします。';
        $('#confirm-resign').showModal();
    }

    undo() {
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.selected = null;
        this.resultTimer?.();
        this.resultTimer = null;
        $('#result').close();
    }

    // ---- 終局のあとの見返し ----

    // delta 手進む（負なら戻る）。盤などの表示だけを変え、音や演出は出し直さない
    stepReview(delta) {
        const controller = this.controller;
        if (!controller || !this.view?.over) return;
        this.review.step(delta, this.reviewFill());
        // 見返し始めたら、結果の窓はあとから出さない
        this.resultTimer?.();
        this.resultTimer = null;
        this.resultShown = true;
        this.hintCommand = null;
        this.render();
    }

    // 「続きから」の対局の、はじめの方の局面を作り直す（端末の中の対局だけ）
    reviewFill() {
        const controller = this.controller;
        return controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null));
    }

    loadTurning() {
        this.turningLoad ??= import('./turning-points.js').then(({ createTurningPoints, framesOf }) => {
            this.framesOf = framesOf;
            this.turning = createTurningPoints({
                root: () => $('#screen-game'),
                judge: this.feed.judge,
                schedule: this.feed.schedule,
                cancel: this.feed.cancel,
                threshold: THRESHOLD,
                describe: (mark, position) => describe(mark, position, side => this.sideText(side)),
                jump: (index) => this.jumpReview(index),
                onDone: () => this.render()
            });
            this.render();
        }).catch((error) => {
            console.error(error);
            this.toast('分かれ目を読み込めませんでした。ページを開き直してください');
        });
    }

    // 見返している間だけ、分かれ目の欄を出して調べる（衝立将棋も、終局のあとだけ）
    updateTurning(view, review) {
        if (!view.over) return this.resetTurning();
        if (!review?.reviewing) return this.turning?.hide();
        if (!this.turning) return this.loadTurning();
        this.turnFrames ??= this.framesOf(this.review, view, this.reviewFill());
        const at = Math.max(0, this.turnFrames.findIndex(frame => frame.ply === review.ply));
        return this.turning.show({ load: () => this.feed.use(this.turnFrames), at });
    }

    resetTurning() {
        this.turnFrames = null;
        this.turning?.reset();
        this.feed.reset();
    }

    // 分かれ目の局面（index 番目）へ移る
    jumpReview(index) {
        if (!this.turnFrames?.[index] || !this.view?.over) return;
        const fill = this.reviewFill();
        this.review.step(-1e9, fill);
        for (let i = 0; i < index; i++) this.review.step(1);
        this.stepReview(0);
    }

    // 衝立将棋の終局：隠れていた手順を記録から作り直して、見返しと棋譜に使う
    reveal(view) {
        this.review.reset();
        const views = replayViews(Game, view.record, game => createGameView(game, null, { reveal: true }));
        views.forEach(v => this.review.record(v));
        this.revealed = { logs: views.at(-1).logs };
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const { mode, level, side, clock, giver, layout, kind } = this.settings;
        const small = isFixed(kind);
        const handicap = small ? 'none' : this.settings.handicap;
        if (!$('#kind').children.length) {
            $('#kind').innerHTML = KIND_OPTIONS.map(o => `<button type="button" role="radio" data-value="${o.value}">${o.label}</button>`).join('');
        }
        if (!$('#clock').children.length) {
            $('#clock').innerHTML = CLOCK_OPTIONS.map(o => `<button type="button" role="radio" data-value="${o.value}">${o.label}</button>`).join('');
        }
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#side', side);
        mark('#clock', clock);
        mark('#giver', giver);
        mark('#layout', layout);
        mark('#kind', kind);
        $('#layout').hidden = small || handicap !== 'none';   // ランダム配置は 9×9 の平手だけ
        $('#handicap').hidden = small;
        $('#kind-desc').textContent = [KINDS[kind].desc, KINDS[kind].small ? '駒落ちとランダム配置は9×9の盤だけ' : KINDS[kind].fixed ? '最初の配置が決まっているので、駒落ちとランダム配置は選べません' : ''].filter(Boolean).join('。');
        const index = HANDICAP_IDS.indexOf(handicap);
        $('#handicap .value').textContent = handicapLabel(handicap);
        $('#handicap [data-step="-1"]').disabled = index === 0;
        $('#handicap [data-step="1"]').disabled = index === HANDICAP_IDS.length - 1;
        $('#subtitle').textContent = small ? `${KINDS[kind].label}${KINDS[kind].small ? 'の' : ''}将棋`
            : `${kind === 'standard' ? '本将棋' : KINDS[kind].label}・${handicapLabel(handicap)}${handicap === 'none' && layout === 'random' ? '・ランダム配置' : ''}`;
        // 駒落ちのときは、手番の代わりに、駒を落とす側を選ぶ
        $('#side').hidden = handicap !== 'none';
        $('#giver').hidden = handicap === 'none';
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 最下段の駒（香・桂・銀・金・玉）
    renderTitleArt() {
        $('#title-art').innerHTML = [2, 3, 4, 5, 8].map(t => `<span class="cell">${pieceHtml(SENTE, t)}</span>`).join('');
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3 data-tab="目的">目的</h3>
            <p>相手の玉（王）を詰ませた方が勝ちです。詰みとは、玉が取られるのを、どう指しても防げない状態です。先手（▲）から交互に1手ずつ指します。</p>
            ${pic('mate')}
            <h3 data-tab="遊び方">王手で勝ち</h3>
            <p>ほかの決まりは本将棋と同じで、<strong>先に王手をかけた側の勝ち</strong>です。王手が勝ちなので、打ち歩詰めの禁じ手はありません。</p>
            <h3 data-tab="遊び方">5×5の将棋</h3>
            <p>5×5 の盤に、玉・金・銀・角・飛と歩が1枚ずつ。<strong>敵陣は一番奥の1段</strong>で、歩はそこで必ず成ります。持ち駒・二歩・打ち歩詰め・千日手の決まりは本将棋と同じです。駒落ちとランダム配置はありません。</p>
            <p><strong>京都将棋</strong>も 5×5 です。玉のほかの駒は、<strong>指すたびに裏返ります</strong>（歩⇔飛、香⇔と、桂⇔金、銀⇔角）。升の隅の小さな字が、指すと出る裏の駒です。最初は、左から と・銀・玉・金・歩。持ち駒は、<strong>どちらの面でも</strong>打てます。成り・二歩・打ち歩詰め・行き所のない駒の決まりはありません（打ち歩で詰ませても、動けない所へ打ってもかまいません）。千日手と王手放置は本将棋と同じです。</p>
            <p><strong>禽将棋（とりしょうぎ）</strong>は 7×7 で、鳥の駒を使います。王にあたる<strong>鵬</strong>を詰ませば勝ちです。<strong>鵬</strong>は8方向に1升。<strong>鷹</strong>は真後ろ以外に1升、<strong>鶴</strong>は真横以外に1升。<strong>雉</strong>は2升先へ跳ぶか、斜め後ろに1升。<strong>左の鶉</strong>は前と右後ろに走り、左後ろに1升（<strong>右の鶉</strong>は左右が逆）。<strong>燕</strong>は前に1升。燕と鷹は、奥の2段に入ると必ず成ります。<strong>鳫</strong>（成った燕）は斜め前か真後ろの2升先へ跳びます。<strong>鵰</strong>（成った鷹）は斜め前と真後ろに走り、斜め後ろに2升まで、前と横に1升動けます。取った駒は打てます。燕は一番奥の段と、自分の燕が2枚ある筋には打てず、打った燕で詰ませるのは禁じ手です。同じ局面が3回目になったら、手番の側は（王手されていなければ）前と違う手を指します。それでも5回になれば引き分けです。</p>
            <h3 data-tab="遊び方">持ち駒なし</h3>
            <p>取った駒は盤から消え、打てません。詰みにくいので、千日手のほかに、<strong>盤に玉だけ</strong>になったときと、<strong>100手の間、駒を取らず、歩も進まず、成る手もない</strong>ときは引き分けです。駒落ち・ランダム配置と一緒に遊べます。</p>
            <h3 data-tab="遊び方">3×4の将棋</h3>
            <p>横3升・縦4升の小さな盤で、王・飛・角・歩を1枚ずつ持ちます。<strong>王</strong>は周りの8升、<strong>飛</strong>は縦横に1升だけ、<strong>角</strong>は斜めに1升だけ、<strong>歩</strong>は前に1升です。歩は一番奥に着くと必ず<strong>と</strong>（金の動き）になります。</p>
            <p><strong>相手の王を取る</strong>か、<strong>自分の王が一番奥の段に着いて、次の相手の手で取られなければ勝ち</strong>です。取った駒は持ち駒になり、空いた升ならどこにでも打てます（打った歩は、一番奥でも成りません）。王手を放置する手・二歩の禁じ手はありません。同じ局面が3回現れたら引き分けです。</p>
            <h3 data-tab="遊び方">衝立将棋</h3>
            <p>相手の駒と持ち駒は見えません。自分の駒の動きとして指せる手を選び、実際には指せない手（途中に相手の駒がある・打つ升が空いていない・玉が取られる・王手を放っておく・打ち歩詰め）だったときは<strong>反則</strong>になって、指し直します。反則が<strong>9回</strong>になると負けです。</p>
            <p>知らされるのは、王手がかかったこと、駒を取られたこと（升と駒）、反則の回数だけです。詰ませれば勝ちです。待ったとヒントはありません。2人で1台を使うときは、番が替わるたびに盤を隠します。観戦する人にも、対局中は駒を見せません。終局すると、全部の駒と手順を見返せます。</p>
            <h3 data-tab="遊び方">安南将棋</h3>
            <p><strong>真後ろに味方の駒がある駒は、その味方の駒の動き</strong>になります（自分から見て1升手前。後ろの駒が敵や空きなら元の動き）。今の動きが違う駒には、升の隅にその字が出ます。王手・詰み・打ち歩詰めもこの動きで決まります。歩・香・桂は、後ろの動きで先へ進めるなら、一番奥でも成らずに置けます。最初から2筋と8筋の歩が1つ前に出ています。駒落ち・ランダム配置とは併用できません。</p>
            ${pic('annan')}
            <h3 data-tab="駒">駒の動き</h3>
            <p>歩：前に1升。香：前にどこまでも。桂：前に2升・横に1升の所へ跳ぶ（ほかの駒を飛び越える）。銀：前3方向と斜め後ろ。金：前3方向・横・真後ろ。角：斜めにどこまでも。飛：縦横にどこまでも。玉：周りの8升。</p>
            ${pic('ginkin')}
            ${pic('kei')}
            <h3 data-tab="駒">成り</h3>
            <p>相手の陣地（奥の3段）に入るとき、その中で動くとき、そこから出るときに、駒を裏返して「成る」ことができます。歩・香・桂・銀は金と同じ動き（と・杏・圭・全）に、角は馬（角＋縦横に1升）、飛は龍（飛＋斜めに1升）になります。金と玉は成りません。行き所がなくなる駒（一番奥の歩・香、奥の2段の桂）は必ず成ります。</p>
            ${pic('promote')}
            <h3 data-tab="駒">持ち駒</h3>
            <p>取った相手の駒は自分の持ち駒になり、手番に空いた升へ打てます（成った駒も元に戻して打ちます）。</p>
            ${pic('drop')}
            <h3 data-tab="禁じ手">禁じ手</h3>
            <p>二歩（成っていない歩が同じ筋に2枚）、打ち歩詰め（歩を打って詰ませる）、行き所のない所へ打つ・動かす、王手を放置する手は指せません。この画面では、指せない手は選べないようになっています。</p>
            ${pic('nifu')}
            <h3 data-tab="禁じ手">千日手・投了</h3>
            <p>同じ局面が4回現れると千日手で、引き分けです。ただし王手をかけ続けた千日手は、王手をかけた側の負けです。勝てないと思ったら、旗のボタンで投了できます。</p>
            <p>入玉宣言・持将棋はありません（手数の上限もありません）。</p>
            <h3 data-tab="設定">駒落ち</h3>
            <p>強さに差があるときは、強い側（上手）が駒を外して指せます。CPU の強さとは別に選べます。<strong>香落ち</strong>（左の香）・<strong>角落ち</strong>・<strong>飛車落ち</strong>・<strong>二枚落ち</strong>（飛車と角）・<strong>四枚落ち</strong>（飛車・角・左右の香）・<strong>六枚落ち</strong>（さらに左右の桂）の順に、下手が有利になります。</p>
            <p>駒落ちでは<strong>上手（△）から先に指します</strong>。CPU 戦では、CPU が落とす（あなたが下手）か、あなたが落とす（あなたが上手）かを選びます。オンラインでは、ホストがロビーで選びます。</p>
            <h3 data-tab="設定">ランダム配置</h3>
            <p>平手では、<strong>ランダム配置</strong>を選べます。一番手前の段の9枚の並びと、角と飛の位置（入れ替わることがあります）がくじで決まり、相手は点対称の同じ配置になります。歩の並びは変わりません。玉は3〜7筋に置かれ、角と飛は一番手前の段の駒に守られます。定跡が使えないので、最初の1手から自分で考える勝負です。オンラインでは、ロビーで選びます。</p>
            <h3 data-tab="詰将棋">詰将棋</h3>
            <p>タイトル画面の「詰将棋」から遊びます。王手をかけ続けて、玉を詰ませる問題です。<strong>1手・3手・5手詰</strong>があり、解けた問題には印が付きます。玉方の持ち駒は、盤と攻め方の持ち駒にない駒の全部です。</p>
            <p>最初の手の正解は1つだけです。玉方は、詰むまでがいちばん長くなる手で応じます。取られてそのまま詰むだけの合駒（無駄合い）は打ちません。王手でない手や詰まなくなる手を指したら「1手戻す」でやり直せます。「ヒント」は次に動かす駒を示し、もう一度押すと行き先まで示します。「答え」は詰みまで指して見せます（答えを見た回は、解けた印が付きません）。</p>
            <h3 data-tab="操作">操作</h3>
            <p>自分の駒を押すと、動ける升に点が付きます。点の升を押すと指します。持ち駒は、押してから打つ升を押します。相手の駒を押すと（相手の番はどの駒でも）、その駒の利きが紫で出ます。指せない升を押すと、理由を出します。成れるときは「成る／成らない」を選びます。上のボタンで、棋譜を見る・待った（CPU 戦ではあなたの手と CPU の手をまとめて戻す）・投了ができます。</p>
            <p>終局のあとは、下の持ち駒の帯の両端の ‹ › で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。見返している間は、評価が大きく動いた手（分かれ目）を ◆ で示し、その局面では一番の手を盤に出します。衝立将棋でも、終局のあとに調べます。</p>
            <p>結果の窓の「棋譜をコピー」で、指した手順を KIF 形式の文字でコピーできます（本将棋の平手と駒落ちだけ）。</p>
            <h3 data-tab="設定">持ち時間</h3>
            <p>タイトル画面（オンラインはロビー）で選べます。<strong>切れ負け</strong>（3分・5分・10分）は、持ち時間を使い切ると負けです。<strong>3分+10秒</strong>・<strong>10分+30秒</strong>は、持ち時間を使い切ったあと、1手10秒・30秒の<strong>秒読み</strong>になります。秒読みの間に指せば、次の手もまた10秒・30秒から数えます。秒読みを超えると負けです。</p>
            <p>時計は手番の側の分が減ります。残り10秒で時計が赤くなり、音で知らせます。秒読みに入ると、時計に「秒読み」と出ます。CPU 戦では、アプリを閉じている間は時計が止まります（オンラインでは止まりません）。</p>
            <h3 data-tab="設定">CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。やさしいはほとんど読まずに指し、強いほど先の手まで読みます。ふつうは、ときどき見落とします。</p>`;
    }

    // ---- 対局の画面 ----

    // 盤の下に描く側
    // 2人で遊ぶときは先手（駒落ちは下手）が下
    bottomSide() {
        const v = this.view;
        // 衝立将棋の2人対戦は、盤を見ている側を下にする
        if (v && (!v.twoPlayers || (v.fog && !v.over)) && v.you !== null) return v.you;
        return v?.upper === 0 ? GOTE : SENTE;
    }

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        this.recordLocalResult(prev);
        // ヒントと待ったはローカル対局だけ（衝立将棋にはない）
        $('#hint').hidden = Boolean(this.controller.isOnline) || view.over || view.fog;
        // 終局のあとは、使えなくなるヒントの代わりに「結果」を出す（結果を閉じて盤を見ても戻れる）
        $('#result-open').hidden = !view.over;
        $('#undo').hidden = Boolean(this.controller.isOnline) || view.fog;
        if (!this.myTurn()) this.selected = null;
        this.playEvents(view, prev);
        if (view.over && view.record && !this.revealed) this.reveal(view);
        if (!view.over) this.revealed = null;
        this.review.record(view);
        // 衝立将棋の2人対戦：端末を渡すまで、盤と持ち駒を隠す
        const cover = view.fog && !view.over && view.twoPlayers && view.you !== this.handoffSeat;
        const shown = cover
            ? { ...view, board: view.board.map(() => 0), hands: view.hands.map(h => h.map(() => 0)), lastMove: null, lost: null }
            : this.review.apply(view);   // 見返しの間は、過去の局面
        if (cover && !$('#handoff').open) {
            $('#handoff-text').textContent = `${this.sideText(view.you)}の番です。端末を渡してから、押してください。`;
            $('#handoff').showModal();
            this.coveredAt = performance.now();
        } else if (!cover && $('#handoff').open) $('#handoff').close();
        const review = this.review.status(view, !this.controller.isOnline);
        // 受け渡しの間は、指し手の欄も伏せる
        const moves = cover ? { ...view, logs: view.logs.map(() => '？') } : view;
        this.renderStatus(moves, shown, review);
        this.renderHands(shown, review);
        this.renderBoard(shown);
        this.renderKifu(moves, review);
        this.updateTurning(view, review);
        $('#undo').disabled = !view.canUndo;
        $('#resign').disabled = view.over;
        $('#resign').hidden = view.over; // 終局のあとは、帯の場所を「結果」に譲る
        if (!view.over) this.resultShown = false;
        if (view.over && !$('#result').open && !this.resultTimer && !this.resultShown) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // 終局に切り替わった1回だけ送る。id は対局を始めた時刻から作る（同じ対局を2回数えない）。2人で遊ぶ対局（人が2人）は送らない
    recordLocalResult(prev) {
        const v = this.view;
        const controller = this.controller;
        if (!prev || controller.isOnline || v.twoPlayers || v.you === null) return;
        if (!v.over || prev.over) return;
        const startedAt = controller.game.options.startedAt;
        if (!startedAt) return;
        const outcome = v.winner === null ? 'draw' : v.winner === v.you ? 'win' : 'loss';
        recordResult({ game: GAME, id: `${GAME}-${startedAt}`, outcome });
    }

    // 印と呼び名（▲先手・△上手など）
    sideText(side) {
        return `${sideMarks(this.view.upper)[side]}${sideNames(this.view.upper)[side]}`;
    }

    sideLabel(side) {
        const v = this.view;
        if (v.twoPlayers) return this.sideText(side);
        return `${sideMarks(v.upper)[side]}${escapeHtml(v.players[side].name)}`;
    }

    renderStatus(view, shown, review) {
        let turn;
        let cls = '';
        if (review?.reviewing) {
            turn = reviewLabel(review);
        } else if (view.over) {
            turn = escapeHtml(this.resultTitle(view));
        } else if (view.players[view.current].isCPU) {
            turn = 'CPU 考え中…';
            cls = 'thinking';
        } else {
            turn = view.twoPlayers ? `${this.sideText(view.current)}の番` : 'あなたの番';
        }
        const check = shown.check ? '<span class="check">王手</span>' : '';
        // 見返しの間は、手数を上の行に出すので、手だけを出す
        const count = review?.reviewing ? review.ply : view.logCount;
        const text = count ? escapeHtml((this.revealed?.logs ?? view.logs)[count - 1]) : '';
        const tag = ruleTag(view);
        const head = tag ? `<b>${tag}</b> ` : '';
        const last = count ? `<span class="last">${head}${review?.reviewing ? '' : `<span class="ply">${count}手目 </span>`}${text}</span>` : `<span class="last">${head}開始</span>`;
        $('#status').innerHTML = `<span class="turn ${cls}">${turn}</span>${check}${last}`;
    }

    renderHands(view, review) {
        const bottom = this.bottomSide();
        const draw = (side, el) => {
            const mine = this.myTurn() && view.current === side;
            const active = !view.over && view.current === side;
            const chips = HAND_TYPES.filter(t => view.hands[side][t]).map(t => {
                const n = view.hands[side][t];
                const sel = mine && this.selected?.drop === t ? ' sel' : '';
                return `<button class="chip${sel}" data-drop="${t}" ${mine ? '' : 'disabled'} aria-label="${pieceName(t, view.variant)}${n > 1 ? ` ${n}枚` : ''}">${pieceHtml(side, t, { flipped: side !== bottom, variant: view.variant })}${n > 1 ? `<span class="n">${n}</span>` : ''}</button>`;
            }).join('');
            const nav = review && side === bottom;   // 終局のあとは、下の帯の両端を ‹ › にする
            const who = nav ? reviewButtonHtml(-1, review) : `<span class="who${active ? ' active' : ''}">${this.sideLabel(side)}</span>`;
            const clock = nav ? reviewButtonHtml(1, review) : view.clock ? `<span class="clock" data-clock-seat="${side}"></span>` : '';
            const hidden = view.fog && !view.over && !view.twoPlayers && side !== view.you;   // 相手の持ち駒は見せない
            const none = view.fog && !view.over && (hidden || view.you === null) ? '持ち駒は非公開' : '持ち駒なし';
            const fouls = view.fog && !view.over ? `<span class="fouls">反則${view.fouls[side]}</span>` : '';
            el.innerHTML = `${who}<span class="chips">${chips || `<span class="none">${none}</span>`}</span>${fouls}${clock}`;
        };
        draw(1 - bottom, $('#hand-top'));
        draw(bottom, $('#hand-bottom'));
        this.updateClocks();
    }

    // ---- 持ち時間 ----

    // 時計の数字だけを描き直す。手番の時計は、手番が始まった時刻からの経過を引いて出す
    // 秒読みに入ったら、その手の秒読みの残りを出し、「秒読み」の印を付ける
    updateClocks() {
        const v = this.view;
        paintClocks(v, this.controller, this, () => music.play('notify'), v?.ply);
    }

    renderBoard(view) {
        this.shown = view;
        const peek = this.peek?.key === view.board.join() ? this.peek.sq : null;
        const threats = new Set(peek === null ? [] : attacksFrom(view.board, peek, view.annan, view.variant));
        const flip = this.bottomSide() === GOTE;
        const mini = view.board.length === MINI_CELLS;
        const five = view.variant === 'five' || view.variant === 'kyoto';
        const kyoto = view.variant === 'kyoto';
        const tori = view.variant === 'tori';
        const small = five || tori ? (tori ? TORI : FIVE) : null;   // 9×9 の右上を使う盤の1辺
        const cols = mini ? MINI_COLS : small ?? SIZE;
        const rows = mini ? view.board.length / cols : cols;
        const targets = new Map();
        const hinted = this.hintTarget();
        // 分かれ目の手の前の局面では、一番の手を盤に示す
        const turn = this.view?.over ? this.turning?.markAt(view.ply) : null;
        this.movesFor(this.myTurn() ? this.selected : null).forEach(m => targets.set(m.to, m));
        const last = view.lastMove;
        const checkSq = view.check ? view.kings[view.current] : -1;
        const parts = [];
        // 上の段：筋の数字（9〜1。盤を回したら 1〜9）
        for (let i = 0; i < cols; i++) parts.push(`<span class="coord file">${flip ? i + 1 : cols - i}</span>`);
        parts.push('<span class="coord corner"></span>');
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                // 5×5 と禽将棋の 7×7 は 9×9 の右上を使う
                const sq = small ? (flip ? (small - 1 - r) * SIZE + SIZE - 1 - c : r * SIZE + SIZE - small + c)
                    : flip ? view.board.length - 1 - (r * cols + c) : r * cols + c;
                const p = view.board[sq];
                const cls = ['cell'];
                if (last && last.to === sq) cls.push('last');
                if (last && last.from === sq) cls.push('from');
                if (this.selected?.from === sq) cls.push('sel');
                if (sq === checkSq) cls.push('check');
                if (view.lost?.sq === sq) cls.push('lost');
                const target = targets.get(sq);
                if (target) cls.push(p ? 'target capture' : 'target');
                if (hinted === sq || (turn && (turn.from === sq || turn.to === sq))) cls.push('recommended');
                if (threats.has(sq)) cls.push('threat');
                if (sq === peek) cls.push('peek');
                const piece = p ? pieceHtml(sideOf(p), typeOf(p), { flipped: sideOf(p) !== this.bottomSide(), cls: this.placed === sq ? 'placed' : '', variant: view.variant }) : '';
                // 安南将棋：今の動きが駒の字と違うときは、隅に動きの駒の字を出す
                const as = this.borrowed(view.board, sq);
                // 京都将棋は、指すと出る裏の字を隅に出す
                const back = kyoto && p && typeOf(p) !== OU ? KYOTO_FLIP[typeOf(p)] : null;
                const badge = back !== null ? `<span class="as-move" aria-hidden="true">${PIECE_CHAR[back]}</span>`
                    : as === null ? '' : `<span class="as-move" aria-hidden="true">${PIECE_CHAR[as]}</span>`;
                parts.push(`<button class="${cls.join(' ')}" data-sq="${sq}" aria-label="${this.squareLabel(sq, p)}">${piece}${badge}</button>`);
            }
            parts.push(`<span class="coord rank">${KAN[flip ? rows - r : r + 1]}</span>`);
        }
        const dots = [[3, 3], [6, 3], [3, 6], [6, 6]].map(([x, y]) => `<span style="left:calc(${x} * var(--cw));top:calc(${y} * var(--ch))"></span>`).join('');
        $('#board').innerHTML = `${parts.join('')}<span class="stars" aria-hidden="true">${mini || small ? '' : dots}</span>`;
        $('#board').classList.toggle('mini', mini);
        $('#board').parentElement.classList.toggle('mini', mini);
        $('#board').classList.toggle('five', five);
        $('#board').parentElement.classList.toggle('five', five);
        $('#board').classList.toggle('tori', tori);
        $('#board').parentElement.classList.toggle('tori', tori);
        $('#board').classList.toggle('mine', this.myTurn());
        this.placed = null;
    }

    squareLabel(sq, p) {
        const name = squareText(this.shown.board, sq);
        const as = this.borrowed(this.shown.board, sq);
        return p ? `${name} ${sideNames(this.view.upper)[sideOf(p)]}の${pieceName(typeOf(p), this.view.variant)}${as === null ? '' : `（${PIECE_NAME[as]}の動き）`}${this.view.variant === 'kyoto' && typeOf(p) !== OU ? `（裏は${PIECE_NAME[KYOTO_FLIP[typeOf(p)]]}）` : ''}` : name;
    }

    renderKifu(view, review) {
        this.kifuPly = review?.reviewing ? review.ply : null;
        // ビューの logs は全部の手（since 0）
        const items = (this.revealed?.logs ?? view.logs).map((text, i) => `<li${i === this.kifuPly - 1 ? ' class="now"' : ''}><span class="no">${i + 1}</span>${escapeHtml(text)}</li>`);
        const end = view.events.findLast?.(e => e.type === 'end');
        if (view.over && end) items.push(`<li class="end">${escapeHtml(end.text)}</li>`);
        const setup = view.layoutSeed === null ? '' : `<li class="empty">ランダム配置（先手の1段目：${randomSetup(view.layoutSeed).back.map(t => PIECE_CHAR[t]).join('')}）</li>`;
        const html = setup + (items.join('') || '<li class="empty">まだ指していません</li>');
        for (const id of ['#kifu-side', '#kifu-dialog']) $(id).innerHTML = html;
        this.scrollKifu();
    }

    scrollKifu() {
        for (const id of ['#kifu-side', '#kifu-dialog']) {
            const el = $(id);
            const now = this.kifuPly === null ? null : el.querySelector('.now');
            if (now) el.scrollTop += now.getBoundingClientRect().top - el.getBoundingClientRect().top - el.clientHeight / 2;
            else el.scrollTop = this.kifuPly === 0 ? 0 : el.scrollHeight;
        }
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        // 待ったで最初まで戻すと events が空になるので 0 に戻す（オンラインは待ったがないので、前の番号を残す）
        this.lastSeq = view.events.at(-1)?.seq ?? (this.controller?.isOnline ? this.lastSeq : 0);
        if (!prev || !fresh.length) return;
        this.playSound(view, fresh);
        const foul = fresh.findLast(e => e.type === 'foul');
        if (foul && !view.over) {
            const own = view.twoPlayers || foul.seat === view.you;
            music.play(own ? 'error' : 'notify');
            this.toast(`${own ? '反則です' : '相手の反則'}（${foul.count}/${view.foulLimit}）`, 2000);
        }
        const move = [...fresh].reverse().find(e => e.type === 'move');
        if (move && !reduceMotion()) {
            this.placed = move.to;
            // 置いた駒の動きが終わるまで、CPU の手を待たせる
            Motion.hold(PLACE_MS);
        }
        if (move?.check && !view.over && !view.players[view.current].isCPU) this.toast('王手');
        if (move && view.lost && !view.over && !view.twoPlayers) {
            this.toast(`${squareText(view.board, view.lost.sq)}の${PIECE_NAME[view.lost.piece]}が取られました${move.check ? '（王手）' : ''}`, 2400);
        }
    }

    // 新しい出来事から効果音を1つ鳴らす。人の手は置く・取る音、CPU が指して自分の番になったら turn、終わりは勝ち負け
    playSound(view, fresh) {
        const end = fresh.find(e => e.type === 'end');
        if (end) {
            if (end.winner === null) return music.play('notify');
            return music.play(view.twoPlayers || end.winner === view.you ? 'win' : 'lose');
        }
        const move = fresh.findLast(e => e.type === 'move');
        if (!move) return;
        if (view.players[move.seat].isCPU) return music.play('turn');
        music.play(move.captured ? 'capture' : 'place');
    }

    // ---- ダイアログ ----

    resultTitle(v) {
        if (v.winner === null) return v.reason === 'repetition' ? '千日手（引き分け）' : '引き分け';
        if (v.twoPlayers) return `${this.sideText(v.winner)}の勝ち`;
        if (v.winner === v.you) return 'あなたの勝ち';
        return this.controller?.isOnline ? `${v.players[v.winner].name}の勝ち` : 'CPU の勝ち';
    }

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        $('#result-title').textContent = this.resultTitle(v);
        const reason = REASON_TEXT[v.reason] ?? '';
        const loser = v.winner === null ? null : 1 - v.winner;
        const names = sideNames(v.upper);
        const detail = v.reason === 'resign' ? `${names[loser]}の投了`
            : v.reason === 'timeout' ? `${names[loser]}の時間切れ`
            : v.reason === 'foul' ? `${names[loser]}の反則負け（${v.foulLimit}回）`
            : v.reason === 'perpetual-check' ? `${names[loser]}の${reason}`
                : reason;
        $('#result-text').innerHTML = `${escapeHtml(detail)}<small>まで${v.ply}手</small>`;
        showRecordCopy($('#record-copy'), kifText(v, { level: this.controller?.game?.players.find(p => p.isCPU)?.cpuLevel }));
        $('#result').showModal();
    }

    // ---- ヒント ----

    // おすすめの手の駒を選んだ状態にし、行き先に印を付ける（画面だけ。記録には入れず、指したら消す）
    showHint() {
        const command = this.myTurn() ? this.controller?.hint() : null;
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintCommand = command;
        this.selected = command.type === 'drop' ? { drop: this.view.variant === 'kyoto' ? KYOTO_BASE[command.piece] : command.piece } : { from: command.from };
        this.render();
        const name = command.type === 'drop' ? `${pieceName(command.piece, this.view.variant)}打` : `${pieceName(typeOf(this.view.board[command.from]), this.view.variant)}${command.promote ? '成' : ''}`;
        this.toast(`おすすめ：${squareText(this.view.board, command.to)}${name}`);
    }

    // 選んでいる駒がおすすめと同じときの、おすすめの行き先
    hintTarget() {
        const c = this.hintCommand;
        if (!c || !this.myTurn() || !this.selected) return null;
        const piece = this.view.variant === 'kyoto' ? KYOTO_BASE[c.piece] : c.piece;
        const same = c.type === 'drop' ? this.selected.drop === piece : this.selected.from === c.from;
        return same ? c.to : null;
    }

    toast(message, ms = 1400) {
        const el = $('#toast');
        el.textContent = message;
        // 盤（とヒントの印）を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('#board').getBoundingClientRect();
        el.style.top = board.height ? `${Math.max(8, board.top - el.offsetHeight - 8)}px` : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), ms);
    }
}
