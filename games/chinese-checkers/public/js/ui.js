/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 盤は六角の星形（board-svg.js）。自分の駒を押すと、動かせる穴（歩く先・飛んで着く先。連続ジャンプの先も）が光り、飛ぶ道すじが線で見える。光った穴を押すと、仮の駒と道すじが出て、同じ穴をもう一度押すと動く
 *   連続ジャンプは、途中の穴で止まってもよい（途中の穴も光る）
 * - 盤は、見ている人の陣が下になるように回して描く。ヒントは、動かす駒・道すじ・着く穴を金で示す
 * - 最後の手の道すじを点線で残す（CPU がどう動かしたかが分かる）。自分の直前の手より後の、ほかの席の手は、席の色の薄い印で残す
 * - 自分の駒が10個ともゴールに入ったら勝ち。入った陣を金の輪で光らせる
 */

import { reachFrom, CELLS, CORNERS } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, pegSvg, COLOR_NAME, PEG_COLORS } from './art.js';
import { movesSince } from './game-view.js';
import { boardSvg, positionOf } from './board-svg.js';
import { pic } from './help-pictures.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'chinese-checkers.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1300;
const HOP_MS = 170;      // 駒が1回飛ぶ（歩く）動きの長さ
const CONFIRM_GUARD_MS = 450; // 着き先を選んだ押下の二度押しで、そのまま確定しないように待つ
const COUNTS = [2, 3, 4, 6];

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', count: 2, jump: 'short' };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            count: COUNTS.includes(saved.count) ? saved.count : defaults.count,
            jump: saved.jump === 'long' ? 'long' : defaults.jump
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
        this.hintCmd = null;
        this.view = null;
        this.lastSeq = 0;
        this.sel = -1;           // 選んでいる駒の穴
        this.reach = new Map();  // 選んでいる駒が着ける穴 → 道すじ
        this.pend = -1;          // 確定前の着き先（もう一度押すと動く）
        this.guardUntil = 0;     // これより前の、指やマウスの確定は受け付けない（performance.now の時刻）
        this.anim = null;        // 動いたばかりの駒 { path, seat }
        this.resultTimer = null;
        this.resultShown = false;
        // 終局のあとの見返し（盤と欄を描くのに使う、手で変わる項目）
        this.review = createReview({ fields: ['board', 'current', 'phase', 'ply', 'lastMove', 'winner', 'players', 'trail', 'winCells'] });
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2〜6人（5人は遊べない）で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'ダイヤモンドゲーム',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 650,
            minPlayers: 2,
            maxPlayers: 6,
            settings: [{ key: 'jump', label: '跳び方', options: [{ value: 'short', label: '隣の駒だけ' }, { value: 'long', label: '長跳び' }] }, cpuLevelSetting()],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => {
                this.stopGame();
                this.showTitle();
            }
        });
        this.bindStatic();
        // 動きを減らす設定：CSS の動きの長さに倍率（1 か 0）を掛ける
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
        this.renderTitleArt();
        this.renderHelp();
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
                onUpdate: () => this.onControllerUpdate(),
                onError: (message) => this.onControllerError(message)
            });
        } catch (error) {
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    onControllerUpdate() {
        // ヒントを出している間は、今の場面のおすすめに出し直す
        if (this.hintCmd) this.hintCmd = this.controller.hint();
        this.render();
    }

    onControllerError(message) {
        music.play('error');
        this.toast(message);
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id は始めた時刻から作る（同じ対戦を2回数えない）。1台で交代する対戦は送らない
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || this.hotseat(view) || !controller.game.options.startedAt) return;
        const winners = view.winner === null ? [] : [view.winner];
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.startedAt}`, outcome: outcomeFromWinners(winners, view.you, view.players.length) });
    }

    // 同じ端末で人どうしが交代で動かす遊び方か（オンラインは、それぞれの端末で自分の席だけを動かす）
    hotseat(view) {
        return !this.controller?.isOnline && view.players.every(p => !p.isCPU);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.hintCmd = null;
        this.clearSelection();
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.anim = null;
        this.resultShown = false;
        this.review.reset();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, count, jump } = this.settings;
        const players = mode === 'two'
            ? Array.from({ length: count }, (_, i) => ({ name: `プレイヤー${i + 1}`, isCPU: false }))
            : [{ name: currentUser() || 'あなた', isCPU: false }, ...Array.from({ length: count - 1 }, (_, i) => ({ name: count === 2 ? 'CPU' : `CPU${i + 1}`, isCPU: true, cpuLevel: level }))];
        this.startGame({ players, options: { startedAt: Date.now(), blockedWin: true, ...(jump === 'long' ? { longJump: true } : {}) } });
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
        this.hintCmd = null;
        this.clearSelection();
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        // 終局のあとの見返しの ‹ ›
        $('#screen-game').addEventListener('click', (event) => {
            const delta = reviewStepOf(event);
            if (delta) this.stepReview(delta);
        });
        const pick = (selector, key, parse = (v) => v) => $(selector).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        pick('#mode', 'mode');
        pick('#cpu-level', 'level');
        pick('#count', 'count', Number);
        pick('#jump', 'jump');
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startGame(saved);
            else {
                notifyBrokenSave();
                this.showTitle();
            }
        });
        $('#again').addEventListener('click', () => {
            if (this.controller?.isOnline) {
                $('#result').close();
                this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
                return;
            }
            this.playAgain();
        });
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#result-board').addEventListener('click', () => $('#result').close());
        // 盤の画面の「もう一度」は、結果の窓のボタンと同じ処理
        $('#again-board').addEventListener('click', () => $('#again').click());
        $('#result-open').addEventListener('click', () => this.showResult());
        // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#undo').addEventListener('click', () => this.undo());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#hint').addEventListener('click', () => this.showHint());
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            // 窓の中の余白では閉じない。外側（背景）を押したときだけ閉じる
            dialog.addEventListener('click', event => {
                if (event.target !== dialog) return;
                const box = dialog.getBoundingClientRect();
                if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
            });
        });
        $('#board').addEventListener('click', (event) => {
            const hole = event.target.closest('[data-sq]');
            if (hole) this.onHole(Number(hole.dataset.sq), event.detail);
        });
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn;
    }

    clearSelection() {
        this.sel = -1;
        this.reach = new Map();
        this.pend = -1;
    }

    // 駒を選ぶ：着ける穴（歩く先・飛んで着く先）を求めて光らせる
    select(sq) {
        const found = reachFrom(Int8Array.from(this.view.board), sq, this.view.longJump);
        if (!found.length) {
            music.play('error');
            this.toast('この駒は動かせません');
            return;
        }
        this.sel = sq;
        this.pend = -1;
        this.reach = new Map(found.map(m => [m.to, m.path]));
        music.play('select');
        this.render();
    }

    // detail：click の回数（キーボードは 0）
    onHole(sq, detail = 0) {
        if (!this.myTurn()) {
            const v = this.view;
            if (v && !v.over && v.you !== null) this.toast('相手の番です');
            return;
        }
        const mine = this.view.you + 1;
        if (this.sel >= 0 && this.reach.has(sq)) {
            // 1回目は仮の駒と道すじを出し、同じ穴をもう一度押して動かす
            if (this.pend !== sq) {
                this.pend = sq;
                this.guardUntil = performance.now() + CONFIRM_GUARD_MS;
                music.play('select');
                this.render();
                return;
            }
            if (detail > 0 && performance.now() < this.guardUntil) return;
            const path = this.reach.get(sq);
            this.hintCmd = null;
            this.clearSelection();
            if (!this.controller?.send({ type: 'move', path })) this.render();
            return;
        }
        if (this.view.board[sq] === mine) {
            if (this.sel === sq) {
                this.clearSelection();
                music.play('cancel');
                this.render();
            } else this.select(sq);
            return;
        }
        if (this.sel >= 0) {
            music.play('error');
            this.toast(this.view.board[sq] ? 'そこには動かせません。自分の駒を選び直せます' : 'そこへは動かせません');
        }
    }

    undo() {
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.clearSelection();
        this.resultTimer?.();
        this.resultTimer = null;
        $('#result').close();
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const { mode, level, count, jump } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#count', count);
        mark('#jump', jump);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 盤全体の小さな絵：6人の陣に駒が並んだ場面（陣 c の駒を、持ち主 c + 1 として置く）
    renderTitleArt() {
        const board = new Int8Array(CELLS);
        CORNERS.forEach((holes, c) => holes.forEach(i => { board[i] = c + 1; }));
        $('#title-art').innerHTML = boardSvg({ board, colorOf: (n) => n - 1, label: '6人で遊ぶときの盤' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>六角の星形の盤で、自分の10個の駒を、<b>むかいの陣</b>へ先に全部移した人の勝ちです。2・3・4・6人で遊べます。</p>
            ${pic('goal')}
            <h3>歩く</h3>
            <p>自分の番に、駒を1つ選んで動かします。1つ目の動かし方は<b>歩く</b>。隣の空いている穴へ1歩だけ進みます（6方向）。</p>
            ${pic('step')}
            <h3>飛ぶ</h3>
            <p>2つ目の動かし方は<b>飛ぶ</b>。隣に駒があるとき（だれの駒でもよい）、それを飛び越して、すぐ向こうの空いている穴に着きます。飛び越した駒は取りません。</p>
            ${pic('jump')}
            <h3>連続ジャンプ</h3>
            <p>飛んで着いた先から、また飛べるなら、続けて何度でも飛べます（1回の番の中で）。途中の穴で止まってもかまいません。長い連続ジャンプは、一気に遠くまで進める大きな手です。</p>
            ${pic('chain')}
            <p>歩いたあとに飛ぶことはできません（歩くか、飛ぶかのどちらか）。</p>
            <p><b>長跳び</b>（跳び方の設定）では、同じ直線の上なら、離れた駒も跳び越せます。跳び越す駒は1個だけで、駒までの空き穴と同じ数だけ向こうも空いていて、その先の穴に着きます（駒をはさんで対称）。隣の駒を飛ぶのも、今までどおりできます。連続ジャンプに、長い跳びと短い跳びを混ぜられます。</p>
            <h3>人数と陣</h3>
            <p>人数によって、使う陣が決まります。向かい合う陣が、たがいのゴールです。3人のときは、むかいの陣は空いています。</p>
            ${pic('camps')}
            <h3>勝ち</h3>
            <p>10個の駒を、全部ゴールの陣に入れたら勝ちです。陣の穴がすべてふさがって、自分の駒がそのうち9個以上入っているときも勝ちです（相手の駒が1つ居座っても、入れなくならないように）。また、陣の穴がすべてふさがって、ほかの駒がどれも<b>持ち主の元の陣に残っている駒</b>なら、自分の駒を元の陣から全部出していて、1個でもゴールに入っていれば勝ちです。勝つと、入った陣が金色に光ります。</p>
            ${pic('win')}
            <h3>操作</h3>
            <p>自分の駒を押すと、動かせる穴が光ります。飛んで着く穴には、飛ぶ道すじの線が見えます。光った穴を押すと仮の駒と道すじが出るので、同じ穴をもう一度押すと動きます（連続ジャンプも1回で動きます。途中の穴で止まりたいときは、その穴を押します）。最後の手の道すじは点線で、あなたの直前の手より後のほかの人の手は、色の薄い印で残ります。上の帯の矢印で1手戻せます（待った。CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。電球は、おすすめの手を教えます。盤は、自分の陣が下になるように回して表示します。</p>
            <p>終局のあとは、盤の上の手数の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。</p>
            <h3>CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。やさしいはほとんど思いつきで動かします。ふつうは、一番前へ進む手を選びます。つよいは、数手先の連続ジャンプまで読み、取り残した駒を作りません。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        // 選んでいた駒が動かされたり、番が変わったら、選びを解く
        if (this.sel >= 0 && (!this.myTurn() || view.board[this.sel] !== view.you + 1)) this.clearSelection();
        this.review.record(view);
        this.playEvents(view, prev);
        this.renderPlayers(view);
        $('#rule-note').textContent = view.longJump ? '長跳び' : '';
        this.renderStatus(view);
        this.renderBoard(view);
        $('#undo').disabled = !view.canUndo;
        // ヒントと「一手戻す」はローカル対戦だけ
        $('#undo').hidden = Boolean(this.controller.isOnline);
        $('#hint').hidden = Boolean(this.controller.isOnline) || view.over;
        // 終局のあとは、使えなくなるヒントの代わりに「もう一度」「結果」を出す（結果を閉じて盤を見ても戻れる）
        $('#again-board').hidden = !view.over || Boolean(this.controller.lobby?.spectator);
        $('#result-open').hidden = !view.over;
        if (!view.over) this.resultShown = false;
        if (view.over && !$('#result').open && !this.resultTimer && !this.resultShown) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
        // 終局のあとの見返し
        const review = this.review.status(view, !this.controller.isOnline);
        paintReviewButtons($('#screen-game'), review);
        if (review?.reviewing) $('#status').textContent = reviewLabel(review);
    }

    // delta 手進む（負なら戻る）。盤などの表示だけを変え、音や演出は出し直さない
    stepReview(delta) {
        const controller = this.controller;
        if (!controller || !this.view?.over) return;
        this.review.step(delta, controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null)));
        // 見返し始めたら、結果の窓はあとから出さない
        this.resultTimer?.();
        this.resultTimer = null;
        this.resultShown = true;
        this.render();
    }

    // 席の呼び名（CPU 戦は「あなた」「CPU」、1台で交代するときは「プレイヤー1」…）
    nameOf(seat) {
        return this.view.players[seat].name;
    }

    renderPlayers(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        $('#players').dataset.count = String(view.players.length);
        $('#players').innerHTML = view.players.map((p, seat) => {
            const active = !view.over && view.current === seat;
            const thinking = active && p.isCPU;
            const won = view.over && view.winner === seat;
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${pegSvg(p.home)}<span class="who"><span class="name">${escapeHtml(this.nameOf(seat))}</span><span class="goal">${COLOR_NAME[p.home]}：${p.inGoal}/10</span></span></div>`;
        }).join('');
    }

    renderStatus(view) {
        let text = '';
        if (!view.over) {
            const mine = view.myTurn;
            const p = view.players[view.current];
            if (mine) text = this.hotseat(view) ? `${this.nameOf(view.current)}の番です` : (this.sel >= 0 ? '光った穴を押して動かします' : 'あなたの番です。動かす駒を押します');
            else text = p.isCPU ? `${this.nameOf(view.current)}が考えています` : `${this.nameOf(view.current)}の番です`;
        }
        if (this.myTurn() && this.pend >= 0) text = 'もう一度押すと動きます';
        $('#status').textContent = text;
    }

    renderBoard(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const orientCorner = view.players[view.orient]?.home ?? 0;
        const viewer = view.players[this.hotseat(view) ? view.current : view.you ?? view.orient];
        const routes = [];
        const seen = new Set();
        for (const path of this.reach.values()) {
            if (path.length < 2) continue;
            for (let k = 1; k < path.length; k++) {
                const key = `${path[k - 1]}-${path[k]}`;
                if (!seen.has(key)) {
                    seen.add(key);
                    routes.push([path[k - 1], path[k]]);
                }
            }
        }
        const hint = this.hintCmd?.type === 'move' && this.myTurn() ? { path: this.hintCmd.path } : null;
        const you = view.over ? null : view.you;
        const trail = you === null || you === undefined ? [] : movesSince(view.trail ?? [], you)
            .map(t => ({ from: t.from, to: t.to, color: PEG_COLORS[view.players[t.seat].home].main }));
        const ghost = this.pend >= 0 && this.reach.has(this.pend)
            ? { path: this.reach.get(this.pend), color: view.players[view.you].home }
            : null;
        $('#board').innerHTML = boardSvg({
            trail,
            ghost,
            board: view.board,
            colorOf: (n) => view.players[n - 1].home,
            orient: orientCorner,
            open: this.sel >= 0 ? new Set(this.reach.keys()) : null,
            sel: this.sel,
            routes: routes.filter(([a, b]) => this.isJumpEdge(a, b)),
            last: view.lastMove?.path ?? [],
            hint,
            win: view.winCells ?? [],
            goalCorner: viewer ? viewer.goal : null,
            anim: this.anim?.path.at(-1) ?? -1,
            className: this.myTurn() ? 'mine' : '',
            label: '盤'
        });
        if (this.anim) {
            this.animatePeg(this.anim.path, orientCorner);
            this.anim = null;
        }
    }

    // 隣どうしでない（飛んだ）区間か
    isJumpEdge(a, b) {
        const [xa, ya] = positionOf(a);
        const [xb, yb] = positionOf(b);
        return Math.hypot(xa - xb, ya - yb) > 1.5;
    }

    // 動いた駒を、道すじに沿って動かして見せる（駒は、すでに行き先に描いてあるので、出発の位置から戻す向きの動きを付ける）
    animatePeg(path, orient) {
        const el = $('#board').querySelector(`[data-peg="${path.at(-1)}"]`);
        if (!el || typeof el.animate !== 'function') return;
        const points = path.map(i => positionOf(i, orient));
        const end = points.at(-1);
        const frames = points.map(([x, y]) => ({ transform: `translate(${(x - end[0]).toFixed(3)}px, ${(y - end[1]).toFixed(3)}px)` }));
        el.parentNode.appendChild(el); // ほかの駒より上に
        el.animate(frames, { duration: HOP_MS * (path.length - 1) * Motion.speedScale(), easing: 'ease-in-out' });
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        // 待ったで記録が縮むと、出来事の番号も戻る。戻った分は、新しい出来事として数えない
        const top = view.events.at(-1)?.seq ?? 0;
        if (top < this.lastSeq) this.lastSeq = top;
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = top || this.lastSeq;
        if (!prev || !fresh.length) return;
        const passed = fresh.filter(e => e.type === 'pass');
        if (passed.length) this.toast(`${passed.map(e => view.players[e.seat].name).join('・')}は動かせる駒がないので、番を飛ばします`);
        const move = [...fresh].reverse().find(e => e.type === 'move');
        // 音：自分の手は「動かす」、CPU の手のあとは自分の番（1台で交代するときは、どの手も自分の手）。終わったら勝ち負け
        const hotseat = this.hotseat(view);
        const ending = view.over && !prev.over;
        if (move) {
            const mine = hotseat || move.seat === view.you;
            const name = mine ? 'place' : (this.myTurn() ? 'turn' : 'notify');
            music.play(ending ? 'place' : name);
        }
        if (ending) {
            const result = hotseat || view.winner === view.you ? 'win' : 'lose';
            const controller = this.controller; // ホームに戻る・次を始める・待ったのあとは、結果の音を鳴らさない
            setTimeout(() => { if (this.controller === controller && this.view?.over) music.play(result); }, 350);
            this.recordLocalResult(view);
        }
        if (move && !reduceMotion()) {
            this.anim = { path: move.path, seat: move.seat };
            // 駒が動き終わるまで、CPU の手を待たせる
            Motion.hold(HOP_MS * (move.path.length - 1) + 100);
        }
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const hotseat = this.hotseat(v);
        if (v.winner === null) {
            $('#result-title').textContent = 'ひきわけ';
            $('#result-text').textContent = 'だれも駒を動かせなくなりました';
        } else {
            const winner = v.players[v.winner];
            $('#result-title').textContent = hotseat ? `${this.nameOf(v.winner)}（${COLOR_NAME[winner.home]}）の勝ち`
                : v.winner === v.you ? 'あなたの勝ち' : `${this.nameOf(v.winner)}の勝ち`;
            $('#result-text').innerHTML = `<span class="score">${pegSvg(winner.home)}${winner.inGoal}個の駒がゴールに入った</span>`;
        }
        $('#result').showModal();
    }

    // ---- ヒント ----

    // おすすめの手に印を付ける（画面だけ。記録には入れず、自分が動かしたら消す）
    showHint() {
        const command = this.myTurn() ? this.controller?.hint() : null;
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintCmd = command;
        this.clearSelection();
        music.play('select');
        this.render();
        this.toast('おすすめの駒と道すじに金の印を付けました');
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        // 盤（とヒントの印）を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('#board').getBoundingClientRect();
        el.style.top = board.height ? `${Math.max(8, board.top - el.offsetHeight - 8)}px` : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}
