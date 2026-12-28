/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 盤は SVG（board-svg.js）。駒を押すと動ける先に印が出る。相手の駒を押すと、その駒が動ける先を薄い点で出す
 * - はじめに、漢・楚の順で馬と象の並びを選ぶ（盤の下のボタン。選ぶと盤に仮に並び、「決定」で決まる）
 * - 休むボタンは2回押し。王が向かい合ったときは「向かい合いを受ける」になる
 * - 自分の駒が下に来るように盤を向ける（2人で1台のときは回さない）
 */

import { CHO, HAN, KING, piece, pieceChar, sideOf, typeOf, startBoard, placeFormation, pseudoMovesFrom, formationText, FORMATIONS, PIECE_MOVES_TEXT, facing } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import Game, { moveError, pieceError, pointsText } from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { createTurningView } from './turning-feed.js';
import { framesOf } from './turning-points.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, pieceSvg, SIDE_LABEL } from './art.js';
import { boardSvg } from './board-svg.js';
import { pic } from './help-pictures.js';
import { music } from './music.js';
import { bindDrawOffer, paintDrawOffer, drawStatus, announceDrawOffer } from './draw-offer-ui.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { BYOYOMI_PRESETS } from './clock-kit.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'janggi.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1300;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', side: CHO };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            side: [CHO, HAN].includes(saved.side) ? saved.side : defaults.side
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
        this.review = createReview({ fields: ['board', 'current', 'lastMove', 'ply', 'checkSq', 'phase', 'points', 'bikjang'] });
        // 分かれ目（終局のあとの見返し）
        this.turning = createTurningView({
            review: this.review,
            root: () => $('#screen-game'),
            fill: () => this.reviewFill(),
            step: (delta) => this.stepReview(delta),
            render: () => this.render()
        });
        this.anim = -1;          // 動かしたばかりの駒
        this.selected = -1;      // 選んでいる駒
        this.peeked = -1;        // 動きを見ている相手の駒
        this.formation = 0;      // 選んでいる最中の並び
        this.passArmed = false;  // 休むボタンを1回押した
        this.resultTimer = null;
        this.resultShown = false;
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            settings: [clockSetting(BYOYOMI_PRESETS), cpuLevelSetting()],
            title: 'チャンギ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: 2,
            maxPlayers: 2,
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
        if (this.hintCmd) {
            this.hintCmd = null;
            let now = true;
            this.controller.requestHint?.((command) => {
                this.hintCmd = command;
                if (!now) this.render();
            });
            now = false;
        }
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
        this.peeked = -1;
        this.passArmed = false;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.review.reset();
        this.turning.reset();
        this.anim = -1;
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, side } = this.settings;
        const players = mode === 'two'
            ? [{ name: 'プレイヤー1', isCPU: false }, { name: 'プレイヤー2', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && side === HAN) players.reverse();
        this.startGame({ players, options: { startedAt: Date.now() } });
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
        this.review.reset();
        this.turning.reset();
        this.controller?.stop();
        this.controller = null;
        this.hintCmd = null;
        this.selected = -1;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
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
        pick('#color', 'side', Number);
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
        // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#undo').addEventListener('click', () => this.undo());
        bindDrawOffer(this);
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#hint').addEventListener('click', () => this.showHint());
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            // 窓の中の余白では閉じない。外側（背景）を押したときだけ閉じる
            // 引き分けの提案は、外を押しても閉じない（答えるまで待つ）
            if (dialog.id !== 'draw-offer') dialog.addEventListener('click', event => {
                if (event.target !== dialog) return;
                const box = dialog.getBoundingClientRect();
                if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
            });
        });
        $('#formation').addEventListener('click', (event) => {
            const button = event.target.closest('button');
            if (!button || !this.myTurn()) return;
            if (button.dataset.formation !== undefined) {
                this.formation = Number(button.dataset.formation);
                music.play('select');
                this.render();
            } else this.controller?.send({ type: 'setup', formation: this.formation });
        });
        $('#pass').addEventListener('click', (event) => this.pass(event));
        $('#board').addEventListener('click', (event) => {
            const cell = event.target.closest('[data-sq]');
            if (cell) this.onCell(Number(cell.dataset.sq));
        });
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn;
    }

    // 今の手番の駒の側
    turnSide(view = this.view) {
        return view.current === view.choSeat ? CHO : HAN;
    }

    // 駒 sq の動き先（Map：マス → 取るか）
    targetsOf(sq) {
        return new Map(this.view.moves.filter(m => m.from === sq).map(m => [m.to, Boolean(m.capture)]));
    }

    onCell(sq) {
        const view = this.view;
        if (!view || view.phase !== 'play') return;
        if (this.myTurn() && this.selected >= 0 && this.targetsOf(this.selected).has(sq)) {
            const from = this.selected;
            this.selected = -1;
            this.hintCmd = null;
            this.controller?.send({ type: 'move', from, to: sq });
            return;
        }
        const p = view.board[sq];
        const own = p && this.myTurn() && sideOf(p) === this.turnSide();
        this.passArmed = false;
        if (own) {
            this.peeked = -1;
            if (this.selected === sq) this.selected = -1;
            else if (this.targetsOf(sq).size) {
                this.selected = sq;
                music.play('select');
            } else {
                music.play('error');
                this.selected = -1;
                this.toast(pieceError(view.board, sq) ?? 'その駒は、いまは動かせません');
            }
        } else if (this.myTurn() && this.selected >= 0 && !p) {
            music.play('error');
            this.toast(moveError(view.board, this.selected, sq) ?? 'そこへは動かせません');
            this.selected = -1;
        } else if (p && !view.over) {
            // 相手の駒や、自分の番でないときの駒：動き方を見る
            this.selected = -1;
            this.peeked = this.peeked === sq ? -1 : sq;
        } else {
            this.selected = -1;
            this.peeked = -1;
        }
        this.render();
    }

    // 休む（向かい合いを受ける）。2回押しで決める
    pass(event) {
        if (!this.myTurn() || !this.view.canPass) return;
        // 素早い二度押しは、確かめたことにしない
        if (this.passArmed && event?.detail > 0 && performance.now() - this.passArmedAt < 400) return;
        if (!this.passArmed) {
            this.passArmed = true;
            this.passArmedAt = performance.now();
            this.render();
            return;
        }
        this.passArmed = false;
        this.selected = -1;
        this.hintCmd = null;
        this.controller?.send({ type: 'pass' });
    }

    undo() {
        this.selected = -1;
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.resultTimer?.();
        this.resultTimer = null;
        $('#result').close();
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const { mode, level, side } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', side);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 下の宮のまわりの小さな絵：漢の砲が台を跳び越えて宮を狙う場面
    renderTitleArt() {
        const board = startBoard([0, 0]);
        board[7 * 9 + 1] = 0;
        board[7 * 9 + 7] = 0;
        board[5 * 9 + 4] = piece(6, HAN);
        $('#title-art').innerHTML = boardSvg({ board, rows: [5, 9], cols: [0, 8], scale: 30, label: '漢の砲が楚の陣を狙う盤' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>楚（緑）と漢（朱）が、相手の<b>王を詰ませる</b>ことを競う、韓国の将棋です。駒は線の<b>交点</b>に置き、楚が先手です。河はありません。</p>
            ${pic('start')}
            <p>はじめに<b>漢</b>が、次に<b>楚</b>が、馬と象の並びを4通りから選びます（左右の組ごとに、どちらを内側にするか）。楚は漢の並びを見てから選べます。</p>
            <h3>王・士・卒</h3>
            <p><b>王</b>（楚・漢）と<b>士</b>は、3×3の<b>宮</b>の中を、線に沿って1歩。斜めの線がある所は、斜めにも進めます。<b>卒・兵</b>は前か横に1歩（後ろは不可）。宮の中では、斜めの線で前にも進めます。</p>
            ${pic('palace')}
            ${pic('pawn')}
            <h3>車・砲</h3>
            <p><b>車</b>は縦横に何マスでも。宮の中では斜めの線も進めます。</p>
            ${pic('chariot')}
            <p><b>砲</b>は、動くときも取るときも、間の駒を<b>ちょうど1つ跳び越え</b>ます。砲は<b>跳び越せず、取れません</b>。宮の中は、斜めの線でも跳べます。はじめは台がないと動けません。</p>
            ${pic('cannon')}
            <h3>馬・象</h3>
            <p><b>馬</b>は縦横に1歩、そこから斜め前へ1歩。<b>象</b>は縦横に1歩、そこから斜め前へ<b>2歩</b>。途中の点に駒があると、その向きには進めません（足止め）。象は盤のどこへでも行けます。</p>
            ${pic('horse')}
            ${pic('elephant')}
            <h3>王手・休み・向かい合い</h3>
            <p>王を取れる形が<b>王手</b>です。王手を外せなければ<b>詰み</b>で負け。王手でないときは、手番を<b>休めます</b>（下のボタンを2回押す）。</p>
            <p>2つの王が、間に駒がないまま同じ筋で向き合うこと（<b>向かい合い</b>）は指せます。向かい合わされた側は、次の手で解くか、「向かい合いを受ける」かを選びます。受けると、<b>点の多い側の勝ち</b>です。</p>
            ${pic('facing')}
            <h3>点の勝負</h3>
            <p>点は 車13・砲7・馬5・象3・士3・卒2 の合計で、後手の<b>漢に1.5点</b>を足すので、点の勝負に引き分けはありません。次のときも点で決めます：同じ局面が3回出た／駒を取らない手が100手（双方50手）続いた。ただし、片方だけが王手をかけ続けて繰り返したら、かけ続けた側の負けです。</p>
            <p>上の帯の旗で<b>投了</b>できます。自分の番には、丸に二本線のボタンで<b>引き分けを提案</b>できます。相手が「受ける」と引き分け、「断る」と対局が続きます（答えるまで手は指せません）。断られたら、自分が10手指すまで次の提案はできません。CPU は、序盤でなく、形勢が互角か CPU が不利なら受けます。提案で合意したときだけは、引き分けになります。</p>
            <p>終局のあとは、‹ › で1手ずつ見返せます。また、見返している間は、形勢が大きく動いた手（分かれ目）を ◆ で示し、その局面ではよさそうな手を盤に出します（浅い読みなので目安です）。</p>
            <h3>操作・CPU</h3>
            <p>駒を押すと、動ける先に印が出ます（取れる駒は赤い輪）。相手の駒を押すと、その駒の動ける先が薄い点で出ます。上の帯の矢印で1手戻せます（待った。CPU 戦では、あなたの手と CPU の手を戻します）。電球は、おすすめの手を教えます。</p>
            <p><b>CPU の強さ</b>は3つ。やさしいはほとんど思いつきで動かします。ふつうは少し先を読みますが、ときどき見落とします。つよいは数手先まで読みます。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        this.review.record(view);
        // 選んだ駒が動かせなくなった（手番が替わった・待ったなど）ら、選びなおす
        if (this.selected >= 0 && (!this.myTurn() || !this.targetsOf(this.selected).size)) this.selected = -1;
        if (this.peeked >= 0 && (!view.board[this.peeked] || prev?.ply !== view.ply || view.over)) this.peeked = -1;
        if (!this.myTurn() || prev?.ply !== view.ply) this.passArmed = false;
        this.playEvents(view, prev);
        this.renderPlayers(view);
        this.renderStatus(view);
        this.renderBoard(view);
        $('#undo').disabled = !view.canUndo;
        // ヒントと「一手戻す」はローカル対戦だけ
        $('#undo').hidden = Boolean(this.controller.isOnline);
        paintDrawOffer(this, view);
        $('#hint').hidden = Boolean(this.controller.isOnline) || view.over || view.phase === 'setup';
        this.renderChoices(view);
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
        this.updateTurning(view, review);
    }

    // 盤の下：並びを選ぶボタン（並べ方の番）か、休むボタン
    renderChoices(view) {
        const choosing = view.phase === 'setup' && this.myTurn();
        const box = $('#formation');
        box.hidden = !choosing;
        box.innerHTML = choosing ? `<div class="formations" role="radiogroup" aria-label="馬と象の並び">${FORMATIONS.map((_, i) => `<button type="button" role="radio" data-formation="${i}" aria-checked="${i === this.formation}">${formationText(i)}</button>`).join('')}</div>
            <button type="button" class="btn primary">この並びで決定</button>` : '';
        const pass = $('#pass');
        pass.hidden = view.phase !== 'play' || view.over || !this.myTurn() || !view.canPass;
        const label = view.bikjang ? '向かい合いを受ける' : '手番を休む';
        pass.textContent = this.passArmed ? `もう一度押すと${view.bikjang ? '受ける' : '休む'}` : label;
        pass.classList.toggle('armed', this.passArmed);
    }

    // 見返しで、はじめの方の局面を作り直す関数（オンラインはなし）
    reviewFill() {
        const controller = this.controller;
        return !controller || controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null));
    }

    // 分かれ目の欄。オンラインで手順がそろっていないときは、出さない
    updateTurning(view, review) {
        const partial = view.over && review?.reviewing && this.controller.isOnline
            && framesOf(this.review, view, null).length !== view.ply + 1;
        this.turning.update(view, partial ? null : review);
    }

    // delta 手進む（負なら戻る）。盤などの表示だけを変え、音や演出は出し直さない
    stepReview(delta) {
        const controller = this.controller;
        if (!controller || !this.view?.over) return;
        this.review.step(delta, this.reviewFill());
        // 見返し始めたら、結果の窓はあとから出さない
        this.resultTimer?.();
        this.resultTimer = null;
        this.resultShown = true;
        this.hintCmd = null;
        this.render();
    }

    // 席の呼び名（CPU 戦は「あなた」「CPU」、2人で遊ぶときは「プレイヤー1」「プレイヤー2」）
    nameOf(seat) {
        return this.view.players[seat].name;
    }

    // 盤を回して描くか：自分の駒を下にする（2人で1台のときは回さない）
    flipped(view = this.view) {
        if (!view || this.hotseat(view) || view.you === null || view.you === undefined) return false;
        return view.you !== view.choSeat;
    }

    renderPlayers(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        // 自分（盤の下側の駒）を先に出さず、席の順に並べる
        $('#players').innerHTML = [0, 1].map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            const side = seat === view.choSeat ? CHO : HAN;
            const checked = active && view.checkSq >= 0;
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''} ${checked ? 'checked' : ''}" data-seat="${seat}">
                ${pieceSvg(piece(KING, side))}<span class="who"><span class="name">${escapeHtml(this.nameOf(seat))}</span><span class="goal">${SIDE_LABEL[side]}${side === CHO ? '先手' : '後手'}・${view.points[side]}点${checked ? '・王手' : ''}</span></span></div>`;
        }).join('');
    }

    renderStatus(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        let text = '';
        if (!view.over) {
            const mine = view.myTurn;
            const who = this.hotseat(view) ? this.nameOf(view.current) : mine ? 'あなた' : view.players[view.current].isCPU ? 'CPU ' : this.nameOf(view.current);
            if (view.phase === 'setup') text = mine ? `${this.hotseat(view) ? `${who}（${SIDE_LABEL[this.turnSide(view)]}）：` : ''}馬と象の並びを選びます` : `${who.trim()}が並びを選んでいます`;
            else {
                text = mine ? `${who}の番です` : view.players[view.current].isCPU ? 'CPU が考えています' : `${who}の番です`;
                const shown = this.selected >= 0 ? this.selected : this.peeked;
                const last = view.lastMove;
                if (view.bikjang) text += '：王の向かい合い。解くか受けます';
                else if (view.checkSq >= 0) text += '：王手です！';
                else if (mine && last?.pass) text += '（相手は休みました）';
                if (shown >= 0 && view.board[shown]) text += `\n${PIECE_MOVES_TEXT[typeOf(view.board[shown])]}`;
                else if (view.warning) text += `\n${view.warning}`;
                text = drawStatus(this, view) || text;
            }
        }
        $('#status').textContent = text;
    }

    renderBoard(view) {
        const lastPly = view.ply;
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const ended = view.over && view.ply === lastPly;
        const mine = this.myTurn() && view.phase === 'play';
        const movable = mine ? new Set(view.moves.map(m => m.from)) : null;
        const targets = mine && this.selected >= 0 ? this.targetsOf(this.selected) : null;
        // 分かれ目の手の前の局面では、よさそうな手を盤に示す
        const turn = this.view?.over ? this.turning.markAt(view.ply) : null;
        const hint = turn && turn.from !== null ? { from: turn.from, to: turn.to }
            : this.hintCmd?.type === 'move' && mine ? { from: this.hintCmd.from, to: this.hintCmd.to } : null;
        const matedSq = ended && view.endReason === 'mate' ? view.board.findIndex(p => p === piece(KING, view.winner === view.choSeat ? HAN : CHO)) : -1;
        let board = view.board;
        // 並びを選ぶ番では、選んでいる並びを盤に仮に置く
        if (view.phase === 'setup' && this.myTurn()) board = placeFormation([...board], this.turnSide(view), this.formation);
        const peeking = !targets && this.peeked >= 0 && board[this.peeked];
        $('#board').innerHTML = boardSvg({
            board,
            flip: this.flipped(view),
            selected: peeking ? this.peeked : this.selected,
            targets,
            peek: peeking ? new Set(pseudoMovesFrom(board, this.peeked, [])) : null,
            movable,
            last: view.lastMove && !view.lastMove.pass ? { from: view.lastMove.from, to: view.lastMove.to } : null,
            hint,
            check: ended ? -1 : view.checkSq,
            mate: matedSq,
            anim: this.anim,
            className: mine ? 'mine' : '',
            label: '盤'
        });
        this.anim = -1;
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        // 待ったで記録が縮むと、出来事の番号も戻る。戻った分は、新しい出来事として数えない
        const top = view.events.at(-1)?.seq ?? 0;
        if (top < this.lastSeq) this.lastSeq = top;
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = top || this.lastSeq;
        if (!prev || !fresh.length) return;
        if (announceDrawOffer(this, view, fresh)) music.play('notify');
        const move = [...fresh].reverse().find(e => e.type === 'move');
        // 音：自分の手は「動かす・取る」、CPU の手のあとは自分の番（2人で遊ぶときは、どちらの手も自分の手）。終わったら勝ち負け
        const twoPlayers = this.hotseat(view);
        const ending = view.over && !prev.over;
        if (move) {
            const mine = twoPlayers || move.seat === view.you;
            const name = move.capture ? 'capture' : mine ? 'place' : (this.myTurn() ? 'turn' : 'notify');
            music.play(ending ? 'place' : name);
            if (move.check && !ending) this.toast('王手！');
        }
        if (ending) {
            const result = view.winner === null ? null : twoPlayers || view.winner === view.you ? 'win' : 'lose';
            const controller = this.controller; // ホームに戻る・次を始めたあとは、結果の音を鳴らさない
            if (result) setTimeout(() => { if (this.controller === controller) music.play(result); }, 350);
            this.recordLocalResult(view);
        }
        const pass = fresh.find(e => e.type === 'pass');
        if (pass && !ending && pass.seat !== view.you && !twoPlayers) this.toast('相手は休みました');
        if (move?.bikjang && !ending) this.toast('王の向かい合い！');
        if (move && !reduceMotion()) {
            this.anim = move.to;
            // 駒が出るまで、CPU の手を待たせる
            Motion.hold(300);
        }
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const twoPlayers = this.hotseat(v);
        const draw = v.winner === null;
        const winnerSide = draw ? CHO : (v.winner === v.choSeat ? CHO : HAN);
        let title;
        if (draw) title = '引き分け';
        else if (twoPlayers) title = `${this.nameOf(v.winner)}（${SIDE_LABEL[winnerSide]}）の勝ち`;
        else title = v.winner === v.you ? 'あなたの勝ち' : this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
        const loser = draw ? '' : this.nameOf(1 - v.winner);
        const byPoints = `点の勝負：${pointsText(v.points)}`;
        const why = {
            mate: '詰み',
            bikjang: `王の向かい合い。${byPoints}`,
            repeat: `同じ局面が3回。${byPoints}`,
            perpetual: `${loser}が王手をかけ続けた反則`,
            norun: `駒を取らない手が続いた。${byPoints}`,
            resign: `${loser}の投了`,
            agreement: '合意で引き分け'
        }[v.endReason] ?? '';
        $('#result-title').textContent = title;
        $('#result-text').innerHTML = `<span class="score">${draw ? '' : pieceSvg(piece(KING, winnerSide))}${why}</span>`;
        $('#result').showModal();
    }

    // ---- ヒント ----

    // おすすめの手に印を付ける（画面だけ。記録には入れず、自分が打ったら消す）
    showHint() {
        if (!this.myTurn()) return this.toast('いまはあなたの番ではありません');
        this.controller?.requestHint?.((command) => this.applyHint(command));
    }

    // 裏で読んだおすすめの手を出す
    applyHint(command) {
        if (!command) return this.toast('いまはあなたの番ではありません');
        if (command.type === 'pass') return this.toast('おすすめは、下のボタンで休むことです');
        this.hintCmd = command;
        music.play('select');
        this.render();
        this.toast('おすすめの手に★を付けました');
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
export default withClockUI(UI, { game: 'janggi', presets: BYOYOMI_PRESETS, notify: () => music.play('notify') });
