/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 盤は9×5の交点（board-svg.js）。動かせる駒を押すと選び、動き先の点（黒い点。赤い輪＝取れる）を押すと動かす。ヒントは金の輪と★
 * - 接近と後退の両方で取れる動きは、点を押したあと、取り方のボタンで選ぶ（取られる駒に、接近は赤・後退は青の輪が付く）
 * - 連続して取る途中は、続けて取る先の点を押すか、「ここで止める」を押す
 */

import { sideOfSeat, startBoard, MAX_TURNS, QUIET_LIMIT, BLACK, VELA_LEFT } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, sidePieceSvg, SIDE_NAME } from './art.js';
import { boardSvg } from './board-svg.js';
import { pic } from './help-pictures.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'fanorona.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1300;
const QUIET_WARN = 10;   // 取る手のない番の引き分けまで、残りこれだけになったら案内に出す
const KIND_LABEL = { approach: '接近', withdraw: '後退' };
const END_TEXT = {
    wiped: '相手の駒を全部取った',
    blocked: '相手が動かせなくなった',
    quiet: `取る手のないまま${QUIET_LIMIT}番続いた`,
    limit: `${MAX_TURNS}番に達した`
};

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', color: 1, vela: 'off' };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [1, 2].includes(saved.color) ? saved.color : defaults.color,
            vela: saved.vela === 'on' ? 'on' : 'off'
        };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hintCmd = null;
        this.view = null;
        this.lastSeq = 0;
        this.anim = -1;          // 動かしたばかりの駒
        this.selected = -1;      // 選んでいる駒
        this.choice = null;      // 取り方を選んでいる最中：{ from, to, moves }
        this.resultTimer = null;
        this.resultShown = false;
        // 終局のあとの見返し（盤と欄を描くのに使う、手で変わる項目）
        this.review = createReview({ fields: ['board', 'current', 'phase', 'ply', 'lastMove', 'winner', 'pieces', 'chain'], plyOf: (view) => view.ply + (view.over && view.chain ? 1 : 0) });
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'ファノロナ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [clockSetting(FISCHER_PRESETS), cpuLevelSetting(),
                { key: 'vela', label: '決まり', options: [{ value: 'off', label: 'ふつう' }, { value: 'on', label: 'ヴェラ' }] }],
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
    // id は始めた時刻から作る（同じ対戦を2回数えない）。2人で1台を使う対戦は送らない
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || this.hotseat(view) || !controller.game.options.startedAt) return;
        const outcome = view.winner === null ? 'draw' : view.winner === view.you ? 'win' : 'loss';
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.startedAt}`, outcome });
    }

    // 同じ端末で2人が交代で打つ遊び方か（オンラインは、それぞれの端末で自分の席だけを打つ）
    hotseat(view) {
        return !this.controller?.isOnline && view.players.every(p => !p.isCPU);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.hintCmd = null;
        this.selected = -1;
        this.choice = null;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.anim = -1;
        this.resultShown = false;
        this.review.reset();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, color, vela } = this.settings;
        const players = mode === 'two'
            ? [{ name: 'プレイヤー1', isCPU: false }, { name: 'プレイヤー2', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 2) players.reverse();
        this.startGame({ players, options: { startedAt: Date.now(), ...(vela === 'on' && { vela: true }) } });
    }

    // 終わった対局から、ヴェラで再戦するときの、挑戦者（白・先手）の席。出せないときは null
    // ふつうの対局のあとは負けた側。ヴェラで黒が勝ったら、同じ挑戦者がもう一度挑む
    velaChallenger(view) {
        if (this.controller?.isOnline || !view.over || view.winner === null) return null;
        const loser = 1 - view.winner;
        return view.vela && sideOfSeat(view.winner, view.whiteSeat ?? 0) !== BLACK ? null : loser;
    }

    velaRematch() {
        const seat = this.view && this.velaChallenger(this.view);
        if (seat === null || seat === undefined) return;
        const { players } = this.controller.game.persist();
        this.startGame({ players, options: { startedAt: Date.now(), vela: true, firstSeat: seat } });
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
        this.selected = -1;
        this.choice = null;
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
        pick('#color', 'color', Number);
        pick('#vela', 'vela');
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
        $('#vela-again').addEventListener('click', () => this.velaRematch());
        $('#result-board').addEventListener('click', () => $('#result').close());
        // 盤の画面の「もう一度」は、結果の窓のボタンと同じ処理
        $('#again-board').addEventListener('click', () => $('#again').click());
        $('#result-open').addEventListener('click', () => this.showResult());
        // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#undo').addEventListener('click', () => this.undo());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#history').addEventListener('click', () => this.showLog());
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
            const cell = event.target.closest('[data-sq]');
            if (cell) this.onCell(Number(cell.dataset.sq));
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button');
            if (!button) return;
            if (button.dataset.act === 'stop') this.send({ type: 'stop' });
            else if (button.dataset.kind && this.choice) {
                const m = this.choice.moves.find(x => x.kind === button.dataset.kind);
                if (m) this.sendMove(m);
            }
        });
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn;
    }

    // 今の手番の陣営（白 1・黒 2。駒の番号と同じ）
    turnSide(view = this.view) {
        return sideOfSeat(view.current, view.whiteSeat ?? 0);
    }

    // いま動かしている（動かす）駒の点。連続して取る途中は、取っている駒に決まる
    activeSq() {
        return this.view?.chain ? this.view.chain.sq : this.selected;
    }

    // 駒 sq の、動き先ごとの動き Map（点 → [動き]）
    targetsFrom(sq) {
        const map = new Map();
        for (const m of this.view.moves) {
            if (m.from !== sq) continue;
            if (!map.has(m.to)) map.set(m.to, []);
            map.get(m.to).push(m);
        }
        return map;
    }

    send(command) {
        this.selected = -1;
        this.choice = null;
        this.hintCmd = null;
        this.controller?.send(command);
    }

    sendMove(m) {
        this.send({ type: 'move', from: m.from, to: m.to, kind: m.kind });
    }

    onCell(sq) {
        if (!this.myTurn()) return;
        const view = this.view;
        const active = this.activeSq();
        if (active >= 0) {
            const list = this.targetsFrom(active).get(sq);
            if (list) {
                if (list.length === 1) return this.sendMove(list[0]);
                this.choice = { from: active, to: sq, moves: list };
                music.play('select');
                this.render();
                return;
            }
        }
        if (this.choice) {
            // 輪の付いた（取られる）駒を押したら、その取り方を選ぶ
            const hits = this.choice.moves.filter(m => m.caps.includes(sq));
            if (hits.length === 1) return this.sendMove(hits[0]);
            this.choice = null;
            this.render();
        }
        if (view.chain) {
            music.play('error');
            this.toast('続けて取る点を押すか、「ここで止める」を押します');
            return;
        }
        if (view.board[sq] === this.turnSide(view)) {
            if (this.selected === sq) this.selected = -1;
            else if (view.moves.some(m => m.from === sq)) {
                this.selected = sq;
                music.play('select');
            } else {
                music.play('error');
                const blocked = view.velaActive && this.turnSide(view) === BLACK ? '白が取れる形を残す手だけ指せます' : 'その駒は、いまは動かせません';
                this.toast(view.moves.some(m => m.kind !== 'paika') ? '取れる駒があるときは、取る動きをします' : blocked);
                return;
            }
            this.render();
            return;
        }
        if (this.selected >= 0) {
            music.play('error');
            this.toast('そこへは動かせません');
            this.selected = -1;
            this.render();
        }
    }

    undo() {
        this.selected = -1;
        this.choice = null;
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.resultTimer?.();
        this.resultTimer = null;
        $('#result').close();
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const { mode, level, color, vela } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#vela', vela);
        $('#vela-note').hidden = vela !== 'on';
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 盤全体の小さな絵：始めの並び
    renderTitleArt() {
        $('#title-art').innerHTML = boardSvg({ board: startBoard(), label: 'ファノロナの盤' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>9×5の交点の盤で、<b>相手の駒をすべて取れば勝ち</b>です。駒は22個ずつ。白が先手です。始めは、真ん中の点だけが空いています。</p>
            ${pic('start')}
            <h3>動き方</h3>
            <p>駒は、線でつながった隣の<b>空いている点へ1つ</b>動きます。縦横の線はどの点にもありますが、<b>斜めの線は、印のある点（1つおきの点）からだけ</b>です。</p>
            ${pic('diag')}
            <h3>接近で取る</h3>
            <p>動いた向きの、着いた点の<b>すぐ先</b>に相手の駒があれば取れます。その先に相手の駒が同じ線で並んでいれば、<b>途切れるところまで全部</b>取ります。</p>
            ${pic('approach')}
            <h3>後退で取る</h3>
            <p>動いた向きと<b>逆</b>の、元いた点の<b>すぐ後ろ</b>に相手の駒があっても取れます。こちらも、後ろに並んでいる駒を全部取ります。</p>
            ${pic('withdraw')}
            <p>同じ動きで、接近でも後退でも取れるときは、<b>どちらで取るかを選びます</b>。</p>
            ${pic('both')}
            <h3>取るのは義務</h3>
            <p>取れる動きがあるときは、<b>必ず取る動き</b>をします（どの駒で取るかは自由）。取れる動きがないときだけ、取らない動きを好きに選べます。</p>
            <h3>続けて取る</h3>
            <p>取ったあと、同じ駒でさらに取れるなら、<b>同じ番のうちに続けて</b>動けます。続けるかは選べます（「ここで止める」で番を終えます）。ただし次の決まりがあります。</p>
            <p>・その番に通った点（始めの点を含む）へは戻れない<br>・直前と同じ向きには続けて動けない<br>・続ける動きは、必ず取る動き</p>
            ${pic('chain')}
            <h3>勝ち負け</h3>
            <p>相手の駒を全部取れば勝ちです。取る手のないまま${QUIET_LIMIT}番（両者の合計）続くか、${MAX_TURNS}番に達すると<b>引き分け</b>です。取る手のない番の残りが${QUIET_WARN}番以下になると、盤の上の案内に出ます。</p>
            <p><b>ヴェラ</b>は再戦の特別な決まりです（前に負けた側が白・先手）。黒の駒が${VELA_LEFT}個になるまで、白は必ず取りますが、<b>いちばん近い1個だけ</b>で、続けては取れません。黒は<b>取れず</b>、白が取れる形を残す動きだけを指します（指せなければ黒の負け）。黒が${VELA_LEFT}個になったら、ふつうの決まりに戻ります。タイトルの「くわしい設定」で選ぶか、対局のあとの「ヴェラで再戦」で遊びます。</p>
            <h3>操作</h3>
            <p>動かせる駒を押すと選ばれ、動かせる点に黒い点（取れる点は赤い輪）が出ます。その点を押すと動かします。接近と後退の両方で取れるときは、取り方のボタンが出ます（取られる駒は、接近が赤い輪・後退が青い輪）。ボタンのかわりに、輪の付いた駒を押しても選べます。続けて取れるときは、次の点を押すか「ここで止める」を押します。上の帯の矢印で、自分の直前の番を戻せます（待った。CPU 戦では、あなたの番とそのあとの CPU の番を戻します）。電球は、おすすめの手を教えます。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。</p>
            <h3>CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。やさしいはほとんど思いつきで動かします。ふつうは、少し先を見て動かします。つよいは、連続して取る手の止めどころまで含めて、数番先まで読みます。ふつうは、ときどき見落とします。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        // 選んだ駒が動かせなくなった（手番が替わった・待ったなど）ら、選びなおす
        if (this.selected >= 0 && (!this.myTurn() || !view.moves.some(m => m.from === this.selected))) this.selected = -1;
        if (this.choice && (!this.myTurn() || !this.choice.moves.every(c => view.moves.some(m => m.from === c.from && m.to === c.to && m.kind === c.kind)))) this.choice = null;
        // 連続して取る途中は残さない（手数が同じで、前の番のあとの局面が消える）
        if (!view.chain || view.over) this.review.record(view);
        this.playEvents(view, prev);
        this.renderPlayers(view);
        this.renderStatus(view);
        this.renderBoard(view);
        this.renderActions(view);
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
        this.review.step(delta, controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null)).filter(v => !v.chain || v.over));
        // 見返し始めたら、結果の窓はあとから出さない
        this.resultTimer?.();
        this.resultTimer = null;
        this.resultShown = true;
        this.render();
    }

    // 席の呼び名（CPU 戦は「あなた」「CPU」、2人で遊ぶときは「プレイヤー1」「プレイヤー2」）
    nameOf(seat) {
        return this.view.players[seat].name;
    }

    renderPlayers(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const whiteSeat = view.whiteSeat ?? 0;
        // 席の順に並べる
        $('#players').innerHTML = [0, 1].map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            // オンラインでは、自分の欄がどれか分かるようにする（観戦は you が null）
            const mine = Boolean(this.controller?.isOnline) && view.you === seat;
            const side = sideOfSeat(seat, whiteSeat);
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${sidePieceSvg(side)}<span class="who"><span class="name">${mine ? 'あなた・' : ''}${escapeHtml(this.nameOf(seat))}</span><span class="goal">${SIDE_NAME[side]}・残り${view.pieces[side - 1]}個</span></span></div>`;
        }).join('');
    }

    renderStatus(view) {
        let text = '';
        if (!view.over) {
            const mine = view.myTurn;
            if (mine) text = this.hotseat(view) ? `${this.nameOf(view.current)}の番です` : 'あなたの番です';
            else text = view.players[view.current].isCPU ? 'CPU が考えています' : `${this.nameOf(view.current)}の番です`;
            if (mine && this.choice) text = '接近か後退か、取り方を選びます';
            else if (mine && view.chain) text = '続けて取れます。取る先の点か、「ここで止める」を押します';
            else if (mine && this.selected >= 0) text += '（動かす先を選びます）';
            else if (mine && view.moves.some(m => m.kind !== 'paika')) text += '（取る動きをします）';
            // 引き分けまでの残りは、下の行に出す。連続して取る途中の番は、取らない番に数えない
            const left = QUIET_LIMIT - view.quiet;
            if (!view.chain && left <= QUIET_WARN) text += `\n取らない番はあと${left}番で引き分け`;
            else if (view.velaActive) text += `\nヴェラ：黒があと${view.pieces[BLACK - 1] - VELA_LEFT}個で通常に`;
        }
        $('#status').textContent = text;
    }

    renderBoard(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const mine = this.myTurn();
        const active = mine ? this.activeSq() : -1;
        const movable = mine && !view.chain ? new Set(view.moves.map(m => m.from)) : null;
        const targets = active >= 0 ? new Map([...this.targetsFrom(active)].map(([to, list]) => [to, Math.max(...list.map(m => m.capture))])) : null;
        const hint = this.hintCmd?.type === 'move' && mine ? { from: this.hintCmd.from, to: this.hintCmd.to } : null;
        const choose = this.choice?.moves ?? [];
        $('#board').innerHTML = boardSvg({
            board: view.board,
            selected: active,
            targets,
            movable,
            path: view.chain ? view.chain.visited.slice(1, -1) : [],
            capA: choose.find(m => m.kind === 'approach')?.caps ?? [],
            capW: choose.find(m => m.kind === 'withdraw')?.caps ?? [],
            last: view.lastMove ? { from: view.lastMove.from, to: view.lastMove.to, captured: view.lastMove.captured } : null,
            hint,
            anim: this.anim,
            className: mine ? 'mine' : '',
            label: '盤'
        });
        this.anim = -1;
    }

    // 盤の下の操作：取り方の選択、「ここで止める」
    renderActions(view) {
        const mine = this.myTurn();
        const hint = this.hintCmd;
        let html = '';
        if (mine && this.choice) {
            html = this.choice.moves.map(m => {
                const rec = hint?.type === 'move' && hint.from === m.from && hint.to === m.to && hint.kind === m.kind;
                return `<button type="button" class="btn choice ${m.kind}${rec ? ' recommended' : ''}" data-kind="${m.kind}">${KIND_LABEL[m.kind]}で取る（${m.capture}個）</button>`;
            }).join('');
        } else if (mine && view.canStop) {
            html = `<button type="button" class="btn secondary${hint?.type === 'stop' ? ' recommended' : ''}" data-act="stop">ここで止める</button>`;
        }
        $('#actions').innerHTML = html;
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        // 待ったで記録が縮むと、出来事の番号も戻る。戻った分は、新しい出来事として数えない
        const top = view.events.at(-1)?.seq ?? 0;
        if (top < this.lastSeq) this.lastSeq = top;
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = top || this.lastSeq;
        if (!prev || !fresh.length) return;
        const moves = fresh.filter(e => e.type === 'move');
        const move = moves.at(-1);
        // 音：取ったら「取る」、自分の動きは「置く」、CPU の動きのあとは自分の番（2人で遊ぶときは、どちらの手も自分の手）。終わったら勝ち負け
        const twoPlayers = this.hotseat(view);
        const ending = view.over && !prev.over;
        if (move) {
            const mine = twoPlayers || move.seat === view.you;
            const took = moves.some(e => e.captured?.length);
            const name = took ? 'capture' : mine ? 'place' : (this.myTurn() ? 'turn' : 'notify');
            music.play(ending ? 'place' : name);
        }
        if (ending) {
            const result = twoPlayers || view.winner === view.you ? 'win' : view.winner === null ? 'place' : 'lose';
            const controller = this.controller; // ホームに戻る・次を始める・待ったのあとは、結果の音を鳴らさない
            setTimeout(() => { if (this.controller === controller && this.view?.over) music.play(result); }, 350);
            this.recordLocalResult(view);
        }
        if (move && !reduceMotion()) {
            this.anim = move.to;
            // 駒が動くまで、CPU の手を待たせる
            Motion.hold(300);
        }
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const twoPlayers = this.hotseat(v);
        const side = v.winner === null ? null : sideOfSeat(v.winner, v.whiteSeat ?? 0);
        let title;
        if (v.winner === null) title = '引き分け';
        else if (twoPlayers) title = `${this.nameOf(v.winner)}（${SIDE_NAME[side]}）の勝ち`;
        else if (v.winner === v.you) title = 'あなたの勝ち';
        else title = this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
        $('#result-title').textContent = title;
        const challenger = this.velaChallenger(v);
        $('#vela-again').hidden = challenger === null;
        $('#vela-again').textContent = v.vela ? 'ヴェラにもう一度挑む' : 'ヴェラで再戦';
        $('#result-text').innerHTML = `<span class="score">${side ? sidePieceSvg(side) : ''}${END_TEXT[v.winReason] ?? ''}${v.vela && side ? (side === BLACK ? '。ヴェラは残った' : '。ヴェラを食べた') : ''}</span>`;
        $('#result').showModal();
    }

    // 対局の記録（履歴）
    showLog() {
        const v = this.view;
        // logs は出来事（events。新しい分だけを残す）と違って、長い対局でも古い手が残る。オンラインで届かなかった行は飛ばす
        const logs = (v?.logs ?? []).filter(Boolean);
        $('#log-list').innerHTML = logs.length ? logs.map(t => `<li>${escapeHtml(t)}</li>`).join('') : '<li>まだ動いていません</li>';
        $('#log').showModal();
        const list = $('#log-list');
        list.scrollTop = list.scrollHeight;
    }

    // ---- ヒント ----

    // おすすめの手に印を付ける（画面だけ。記録には入れず、自分が打ったら消す）
    showHint() {
        const command = this.myTurn() ? this.controller?.hint() : null;
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintCmd = command;
        music.play('select');
        this.render();
        this.toast(command.type === 'stop' ? 'ここで止めるのがおすすめです' : 'おすすめの手に★を付けました');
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

// 持ち時間の選択・対局の時計・時間切れの表示・遊び方は clock-ui.js
export default withClockUI(UI, { game: 'fanorona', notify: () => music.play('notify') });
