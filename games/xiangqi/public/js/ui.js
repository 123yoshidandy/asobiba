/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 盤は SVG（board-svg.js）。動かせる駒を押すと選び、動き先の候補（点・赤い輪）を押すと動かす。ヒントは金の輪と★
 * - 王手をかけられた将は赤く光る。王手を外せない手は、動き先の候補に出ない（選べない）
 * - 自分の駒が下に来るように盤を向ける（黒を選んだときや、オンラインで黒の席のときは盤を回す。2人で1台のときは回さない）
 */

import { RED, BLACK, KING, piece, pieceChar, sideOf, startBoard, CELLS } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import Game, { moveError, pieceError } from './game.js';
import { createSeed } from './random.js';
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
import { recordText } from './notation.js';
import { showRecordCopy } from './record-copy.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { BYOYOMI_PRESETS } from './clock-kit.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'xiangqi.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1300;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき
const maskOf = (view) => (view.hidden ? Array.from({ length: CELLS }, (_, i) => (view.hidden.includes(i) ? 1 : 0)) : null);

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', side: RED, variant: 'standard' };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            side: [RED, BLACK].includes(saved.side) ? saved.side : defaults.side,
            variant: saved.variant === 'jieqi' ? 'jieqi' : defaults.variant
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
        this.review = createReview({ fields: ['board', 'current', 'lastMove', 'ply', 'checkSq', 'hidden', 'captured'] });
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
        this.resultTimer = null;
        this.resultShown = false;
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            settings: [{ key: 'variant', label: '遊び方', options: [{ value: 'standard', label: 'ふつう' }, { value: 'jieqi', label: '伏せ駒' }] }, clockSetting(BYOYOMI_PRESETS), cpuLevelSetting()],
            title: 'シャンチー',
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
        const { mode, level, side, variant } = this.settings;
        const players = mode === 'two'
            ? [{ name: 'プレイヤー1', isCPU: false }, { name: 'プレイヤー2', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && side === BLACK) players.reverse();
        const jieqi = variant === 'jieqi' ? { hidden: true, seed: createSeed() } : {};
        this.startGame({ players, options: { startedAt: Date.now(), ...jieqi } });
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
        pick('#variant', 'variant');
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
        return view.current === view.redSeat ? RED : BLACK;
    }

    // 駒 sq の動き先（Map：マス → 取るか）
    targetsOf(sq) {
        return new Map(this.view.moves.filter(m => m.from === sq).map(m => [m.to, Boolean(m.capture)]));
    }

    onCell(sq) {
        if (!this.myTurn()) return;
        const view = this.view;
        if (this.selected >= 0) {
            const targets = this.targetsOf(this.selected);
            if (targets.has(sq)) {
                const from = this.selected;
                this.selected = -1;
                this.hintCmd = null;
                this.controller?.send({ type: 'move', from, to: sq });
                return;
            }
        }
        const p = view.board[sq];
        if (p && sideOf(p) === this.turnSide()) {
            if (this.selected === sq) this.selected = -1;
            else if (this.targetsOf(sq).size) {
                this.selected = sq;
                music.play('select');
            } else {
                music.play('error');
                this.toast(pieceError(view.board, sq, maskOf(view)) ?? 'その駒は、いまは動かせません');
                return;
            }
            this.renderBoard(view);
            return;
        }
        if (this.selected >= 0) {
            music.play('error');
            this.toast(moveError(view.board, this.selected, sq, maskOf(view)) ?? 'そこへは動かせません');
            this.selected = -1;
            this.renderBoard(view);
        }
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
        const { mode, level, side, variant } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', side);
        mark('#variant', variant);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 盤の中ほどの小さな絵：河をはさんで、赤の炮が黒の馬を狙う場面
    renderTitleArt() {
        const board = startBoard();
        board[7 * 9 + 1] = 0;
        board[7 * 9 + 4] = piece(6, RED);       // 中央の炮
        board[0 * 9 + 7] = 0;
        board[2 * 9 + 6] = piece(4, BLACK);     // 出てきた馬
        board[4 * 9 + 4] = piece(7, RED);
        board[6 * 9 + 4] = 0;
        $('#title-art').innerHTML = boardSvg({ board, rows: [2, 7], cols: [0, 8], scale: 30, label: '赤の炮が河を越えて攻める盤' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>赤と黒が、相手の<b>将（帥）を詰ませる</b>ことを競います。将を取られる状態を「王手」、王手を外せなくなると「詰み」で、詰ませた方の勝ちです。赤が先手です。駒は、線の<b>交点</b>に置きます。</p>
            ${pic('start')}
            <h3>将・仕・相</h3>
            <p>将（赤は帥、黒は将）は、自分の陣の3×3の枠（<b>九宮</b>）の中を、縦横に1マス。仕は、九宮の中を斜めに1マス。2つの将は、間に駒が1つもないまま同じ筋で向き合ってはいけません（向き合うような手は指せません）。</p>
            ${pic('king')}
            ${pic('flying')}
            <p>相（黒は象）は、斜めにちょうど2マス（田の字）。間の点に駒があると動けません。<b>河を渡れません</b>（自分の側の半分だけ）。</p>
            ${pic('elephant')}
            <h3>馬・車</h3>
            <p><b>馬</b>は、縦か横に1マス進み、そこから斜めに1マス（日の字）。最初の1マス（馬の足）に駒があると、その向きには動けません。</p>
            ${pic('horse')}
            <p><b>車</b>は、縦か横に、駒に当たるまで何マスでも。相手の駒に当たれば、取れます。</p>
            ${pic('rook')}
            <h3>炮・兵</h3>
            <p>炮（黒は砲）は、動きは車と同じ。ただし<b>取るときだけ</b>、間にちょうど1つ駒（敵でも味方でも）を挟んで、その向こうの相手の駒を取ります。</p>
            ${pic('cannon')}
            <p>兵（黒は卒）は、前に1マス。<b>河を渡ったあと</b>は、横にも1マス動けます。後ろには戻れません。</p>
            ${pic('pawn')}
            <h3>王手と詰み</h3>
            <p>相手の将を取れる形にするのが<b>王手</b>で、王手をかけられた将は赤く光ります。王手のあとは、将を逃がす・取る・間を塞ぐのどれかをします。自分の将が王手のままになる手は指せません（動き先に出ません）。</p>
            ${pic('check')}
            <p>王手を外せる手がなければ<b>詰み</b>で、負けです。王手でなくても、<b>動かせる手が1つもなければ負け</b>です。</p>
            <p><b>千日手</b>（同じ局面が3回出る）は引き分けです。ただし、片方だけが王手をかけ続けて繰り返したときは、王手をかけ続けた側の負けです（両方が王手をかけ続けたときは引き分け）。駒を取らないまま120手（双方60手）続いたときも、引き分けです。同じ局面が2回目になったときと、手数の上限が近いときは、案内で知らせます。</p>
            <p>上の帯の旗で<b>投了</b>できます。自分の番には、丸に二本線のボタンで<b>引き分けを提案</b>できます。相手が「受ける」と引き分け、「断る」と対局が続きます（答えるまで手は指せません）。断られたら、自分が10手指すまで次の提案はできません。CPU は、序盤でなく、形勢が互角か CPU が不利なら受けます。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ › で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。また、見返している間は、形勢が大きく動いた手（分かれ目）を ◆ で示し、その局面ではよさそうな手を盤に出します（浅い読みなので目安です）。伏せ駒と、オンラインで途中からつないだときは、分かれ目を調べません。</p>
            <p>終局の窓の「棋譜をコピー」で、座標（ICCS。例：H2-E2）の棋譜を写せます（伏せ駒は出しません）。</p>
            <h3>伏せ駒</h3>
            <p>「くわしい設定」で選びます。将のほかの15枚を<b>裏にして混ぜ</b>、ふつうの場所に置きます。裏の駒は、<b>置かれた場所の駒</b>として動き、動くと表になります。表になった仕と相は、九宮や河の制限がなくなります。裏の中身は、だれにも分かりません。裏のまま取られた駒の中身は、最後まで伏せたままです。</p>
            ${pic('jieqi')}
            <h3>操作・CPU</h3>
            <p>動かせる駒を押すと選ばれ、動かせる点に印（取れる駒は赤い輪）が出ます。そこを押すと動かします。もう一度同じ駒を押すと、選びなおせます。最後の手は、動かす前と後の場所が色づいて見えます。上の帯の矢印で1手戻せます（待った。CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。電球は、おすすめの手を教えます。盤は、自分の駒が下になる向きで表示します。</p>
            <p><b>CPU の強さ</b>は、やさしい・ふつう・つよい の3つ。やさしいはほとんど思いつきで動かします。ふつうは、少し先を見て駒を取り合いますが、ときどき見落とします。つよいは、駒の価値と位置を見ながら、数手先まで読みます。</p>`;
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
        this.playEvents(view, prev);
        this.renderPlayers(view);
        this.renderStatus(view);
        this.renderBoard(view);
        $('#undo').disabled = !view.canUndo;
        // ヒントと「一手戻す」はローカル対戦だけ
        $('#undo').hidden = Boolean(this.controller.isOnline);
        paintDrawOffer(this, view);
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
        this.updateTurning(view, review);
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
        return (view.you === view.redSeat ? RED : BLACK) === BLACK;
    }

    renderPlayers(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        // 自分（盤の下側の駒）を先に出さず、席の順に並べる
        $('#players').innerHTML = [0, 1].map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            const side = seat === view.redSeat ? RED : BLACK;
            const checked = active && view.checkSq >= 0;
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''} ${checked ? 'checked' : ''}" data-seat="${seat}">
                ${pieceSvg(piece(KING, side))}<span class="who"><span class="name">${escapeHtml(this.nameOf(seat))}</span><span class="goal">${SIDE_LABEL[side]}${side === RED ? '（先手）' : '（後手）'}${checked ? '・王手！' : ''}</span></span></div>`;
        }).join('');
    }

    renderStatus(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        let text = '';
        if (!view.over) {
            const mine = view.myTurn;
            if (mine) text = this.hotseat(view) ? `${this.nameOf(view.current)}の番です` : 'あなたの番です';
            else text = view.players[view.current].isCPU ? 'CPU が考えています' : `${this.nameOf(view.current)}の番です`;
            if (view.checkSq >= 0) text += '：王手です！';
            else if (mine && this.selected >= 0) text += '（動かす先を選びます）';
            const last = view.lastMove;
            if (mine && last?.capture) text += `　${last.hiddenCapture ? '伏せ駒' : pieceChar(last.capture)}を取られました`;
            if (last?.reveal) text += `　伏せ駒は${pieceChar(last.piece)}でした`;
            if (view.warning) text += `\n${view.warning}`;   // 下の行に出す
            text = drawStatus(this, view) || text;
        }
        $('#status').textContent = text;
    }

    renderBoard(view) {
        const lastPly = view.ply;
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const ended = view.over && view.ply === lastPly; // 終局した局面そのもの（見返しの途中は、王手の輪だけを出す）
        const mine = this.myTurn();
        const movable = mine ? new Set(view.moves.map(m => m.from)) : null;
        const targets = mine && this.selected >= 0 ? this.targetsOf(this.selected) : null;
        // 分かれ目の手の前の局面では、よさそうな手を盤に示す
        const turn = this.view?.over ? this.turning.markAt(view.ply) : null;
        const hint = turn ? { from: turn.from, to: turn.to }
            : this.hintCmd?.type === 'move' && mine ? { from: this.hintCmd.from, to: this.hintCmd.to } : null;
        // 詰まされた将（終局で、動ける手がなかった側の将）にも赤い輪を残す
        const matedSq = ended && view.endReason === 'mate' ? view.board.findIndex((p, i) => p === piece(KING, view.winner === view.redSeat ? BLACK : RED)) : -1;
        $('#board').innerHTML = boardSvg({
            board: view.board,
            hidden: view.hidden,
            flip: this.flipped(view),
            selected: this.selected,
            targets,
            movable,
            last: view.lastMove ? { from: view.lastMove.from, to: view.lastMove.to } : null,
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
        const winnerSide = draw ? RED : (v.winner === v.redSeat ? RED : BLACK);
        let title;
        if (draw) title = '引き分け';
        else if (twoPlayers) title = `${this.nameOf(v.winner)}（${SIDE_LABEL[winnerSide]}）の勝ち`;
        else title = v.winner === v.you ? 'あなたの勝ち' : this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
        const loser = draw ? '' : this.nameOf(1 - v.winner);
        const why = {
            mate: '詰み',
            stalemate: `${loser}に動かせる手がない`,
            perpetual: `${loser}が王手をかけ続けた反則`,
            repeat: '千日手（同じ局面が3回）',
            norun: '駒を取らずに長く続いた',
            resign: `${loser}の投了`,
            agreement: '合意で引き分け'
        }[v.endReason] ?? '';
        $('#result-title').textContent = title;
        $('#result-text').innerHTML = `<span class="score">${draw ? '' : pieceSvg(piece(KING, winnerSide))}${why}</span>`;
        showRecordCopy($('#record-copy'), recordText(v, { level: this.controller?.game?.players.find(p => p.isCPU)?.cpuLevel }));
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
export default withClockUI(UI, { game: 'xiangqi', presets: BYOYOMI_PRESETS, notify: () => music.play('notify') });
