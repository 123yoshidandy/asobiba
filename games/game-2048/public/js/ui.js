/**
 * 2048 スライドの画面
 *
 * 操作はすべて move() / undo() から game.js の applyCommand に通す。途中経過は、操作のたびに端末へ保存する（シード・難しさ・操作の列）
 * タイルは作り置きせず、局面に合わせて作る。動かしたときは、滑る → 合体（できたタイルがふくらむ）→ 新しいタイルが現れる、の順に見せる
 * 動きの長さは CSS の --slide・--pop で決める。OS の「視差効果を減らす」のときは 0（Motion.enabled() も false になる）
 */

import {
    GAME, createGame, applyCommand, replay, canMove, LEVELS, WALL, normalizeLevel, normalizeVariant, levelNote, nextValue, VARIANTS, HEX_DIRS, DIR_ARROWS, DIR_LABELS, logText
} from './game.js';
import { suggest } from './hint.js';
import DuelView, { normalizeFoe } from './duel-ui.js';
import { normalizeStats, recordProgress, createRecorder, formatScore, statsRow } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { tileClass, titleArtHtml } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { createSeed } from './random.js';
import * as Motion from './motion/motion.js';
import { recordResult } from './netplay/user-stats.js';

const SLIDE_MS = 110; // 滑る長さ（style.css の --slide と同じ）
const RESULT_DELAY_MS = 520; // 目標を作った・動かせなくなってから、結果を出すまで
const SWIPE_MIN = 22; // スワイプとみなす距離（px）
const MAX_BOARD = 560; // 盤の大きさの上限（px）
const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間
const CONFIRM_MS = 4000; // 確かめの表示を戻すまで
const HEX_SWIPE_MIN = 30; // 六角は向きが細かいので、長めに滑らせてから決める
const HEX_DEAD_DEG = 6; // 向きの境目からこの角度以内は、決めずに指の続きを待つ
const HEX_ROW = Math.sqrt(3) / 2; // 六角の行の間隔

// 六角の盤のスワイプの向き（境目に近いときは null）
export function hexSwipeDir(dx, dy) {
    const angle = (Math.atan2(-dy, dx) * 180 / Math.PI + 360) % 360;
    const k = Math.round(angle / 60);
    if (Math.abs(angle - k * 60) > 30 - HEX_DEAD_DEG) return null;
    return ['right', 'upright', 'upleft', 'left', 'downleft', 'downright'][k % 6];
}

// 名前（'3の倍数・ふつう' のように。2048 は難しさだけ）
const modeName = (level, variant) => (variant === 'classic' ? LEVELS[level].label : `${VARIANTS[variant].label}・${LEVELS[level].label}`);

const $ = (id) => document.getElementById(id);

export default class UI {
    constructor() {
        this.els = {
            title: $('screen-title'), game: $('screen-game'), stage: $('stage'), board: $('board'), boardBg: $('board-bg'), tiles: $('tiles'),
            level: $('level'), variant: $('variant'), nextStat: $('next-stat'), next: $('next'), levelNote: $('level-note'), start: $('start'), resume: $('resume'), record: $('record'),
            modeLabel: $('mode-label'), score: $('score'), best: $('best'), moves: $('moves'), scorePop: $('score-pop'),
            undo: $('undo'), hint: $('hint'), menu: $('menu'), menuDialog: $('menu-dialog'), log: $('log'), newGame: $('new-game'),
            result: $('result'), resultTitle: $('result-title'), resultSub: $('result-sub'), resultList: $('result-list'), resultBest: $('result-best'),
            resultContinue: $('result-continue'), again: $('again'), resultUndo: $('result-undo'), resultView: $('result-view'),
            help: $('help'), toast: $('toast')
        };
        this.settings = this.loadSettings();
        this.stats = normalizeStats(load('stats'));
        this.recorder = createRecorder({
            stats: this.stats, load, save,
            fresh: () => this.freshStats(), keep: () => this.keepStats(),
            report: ({ seed, level, variant, won }) => recordResult({ game: GAME, id: `${GAME}-${seed}-${level}${variant ? `-${variant}` : ''}-${won ? 'w' : 'l'}`, outcome: won ? 'win' : 'loss' })
        });
        this.recorder.settle(); // 詰んだまま閉じた回は、もう戻せない
        this.game = null;
        this.session = null; // { counted（成績に数えたか）, debug（確かめる用の盤。記録しない）, bestShown, online（オンラインの対戦中か） }
        this.race = null; // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.tiles = []; // マスごとのタイルの要素（なければ null）
        this.pending = null; // 動いている最中の { leaving（あとで消す要素）, timer }
        this.hintDir = null;
        this.swipe = null;
        this.resultTimer = null;
        this.armed = null; // 2回押しの確かめを待っているボタン

        $('title-art').innerHTML = titleArtHtml();
        renderHelpPictures(document);
        this.bind();
        new ResizeObserver(() => {
            if (!this.els.game.hidden) this.layout();
        }).observe(this.els.stage);
        this.duel = new DuelView(this); // 置く側と動かす側の対戦
    }

    loadSettings() {
        const raw = load('settings') ?? {};
        return { level: normalizeLevel(raw.level), variant: normalizeVariant(raw.variant), play: raw.play === 'duel' ? 'duel' : 'solo', foe: normalizeFoe(raw.foe) };
    }

    saveSettings() {
        save('settings', this.settings);
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.cancelResult();
        this.persist();
        this.recorder.settle();
        this.closeDialogs();
        this.duel.leave();
        this.els.game.hidden = true;
        this.els.title.hidden = false;
        this.refreshTitle();
    }

    showDuel() {
        this.disarm();
        this.els.title.hidden = true;
        this.els.game.hidden = true;
        $('screen-duel').hidden = false;
    }

    showGame() {
        this.duel.leave();
        this.els.title.hidden = true;
        this.els.game.hidden = false;
    }

    // 続きから遊べる保存（操作が1つもなければ、続きとは言わない）
    freeSave() {
        const raw = load('save');
        if (!raw || !Number.isInteger(raw.seed) || typeof raw.commands !== 'string' || !raw.commands.length) return null;
        return raw;
    }

    refreshTitle() {
        this.disarm();
        const { level, variant } = this.settings;
        this.els.variant.querySelectorAll('button').forEach(button => button.setAttribute('aria-checked', String(button.dataset.variant === variant)));
        this.els.level.querySelectorAll('button').forEach(button => button.setAttribute('aria-checked', String(button.dataset.level === level)));
        this.els.levelNote.textContent = levelNote(level, variant);
        this.els.resume.hidden = !this.freeSave();
        this.els.start.className = this.els.resume.hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        const row = statsRow(this.stats, level, variant);
        const name = modeName(level, variant);
        const parts = [];
        if (row.played) parts.push(`${name}：${row.won}勝（${row.played}回）`);
        if (row.bestScore) parts.push(`ベスト ${formatScore(row.bestScore)}`);
        if (row.bestTile) parts.push(`最大 ${row.bestTile}`);
        this.els.record.textContent = parts.join('・');
        // 対戦は 4×4 の 2048 だけなので、遊び方と難しさは隠して、相手を選ぶ
        const duel = this.settings.play === 'duel';
        document.querySelectorAll('#play button').forEach(button => button.setAttribute('aria-checked', String(button.dataset.play === this.settings.play)));
        document.querySelectorAll('#foe button').forEach(button => button.setAttribute('aria-checked', String(button.dataset.foe === this.settings.foe)));
        $('variant-row').hidden = duel;
        $('level-row').hidden = duel;
        $('foe-row').hidden = !duel;
        this.els.start.textContent = duel ? '対戦を始める' : 'ゲーム開始';
        if (!duel) return;
        this.els.levelNote.textContent = '片方がタイルを置き、片方が動かします。4×4の2048だけです';
        this.els.resume.hidden = !this.duel.saved();
        this.els.start.className = this.els.resume.hidden ? 'btn primary' : 'btn secondary';
        this.els.record.textContent = this.duel.recordText(this.settings.foe);
    }

    // needed のときは、2回押して run する（二度押しの勢いの2回目は無視する。キーボードは detail が 0 なので待たせない）
    confirmTwice(button, event, needed, label, run) {
        if (needed && this.armed?.button !== button) {
            this.disarm();
            this.armed = { button, html: button.innerHTML, guardUntil: performance.now() + CONFIRM_GUARD_MS, timer: setTimeout(() => this.disarm(), CONFIRM_MS) };
            button.textContent = label;
            return;
        }
        if (needed && event.detail > 0 && performance.now() < this.armed.guardUntil) return;
        this.disarm();
        run();
    }

    disarm() {
        const armed = this.armed;
        if (!armed) return;
        clearTimeout(armed.timer);
        armed.button.innerHTML = armed.html;
        this.armed = null;
    }

    // ---- 盤 ----

    // 難しさに合わせて、盤の背景のマスを作り直す
    buildBoard() {
        const { board, boardBg } = this.els;
        const n = this.game.size;
        const hex = this.game.variant === 'hex';
        board.style.setProperty('--n', String(n));
        board.classList.toggle('hex', hex);
        boardBg.textContent = '';
        this.game.board.forEach((value, i) => {
            const cell = document.createElement('i');
            if (value === WALL) cell.className = hex ? 'out' : 'wall';
            if (hex) this.setPos(cell, i);
            boardBg.append(cell);
        });
        // 向きのボタンは、盤の形に合わせて出し分ける
        document.querySelector('#screen-game .dpad').classList.toggle('six', hex);
        document.querySelectorAll('#screen-game .dir').forEach(button => {
            const dir = button.dataset.dir;
            button.hidden = hex ? !HEX_DIRS.includes(dir) : !['up', 'right', 'down', 'left'].includes(dir);
        });
        this.layout();
    }

    // 場の大きさから、盤の大きさを決める
    layout() {
        const { stage, board } = this.els;
        if (!stage.clientWidth || !stage.clientHeight) return;
        const size = Math.floor(Math.min(stage.clientWidth - 16, stage.clientHeight - 14, MAX_BOARD));
        board.style.setProperty('--b', `${Math.max(120, size)}px`);
    }

    makeTile(value, i, extra = '') {
        const { size } = this.game;
        const el = document.createElement('div');
        el.className = `${tileClass(value, this.game.variant)}${extra}`;
        el.dataset.value = String(value);
        this.setPos(el, i);
        const span = document.createElement('span');
        span.textContent = String(value);
        el.append(span);
        this.els.tiles.append(el);
        return el;
    }

    setPos(el, i) {
        const { size, variant } = this.game;
        let x = i % size;
        let y = Math.floor(i / size);
        if (variant === 'hex') {
            const half = (size - 1) / 2;
            x += (y - half) / 2;
            y = half + (y - half) * HEX_ROW;
        }
        el.style.setProperty('--x', String(x));
        el.style.setProperty('--y', String(y));
    }

    // 動いている最中なら、終わらせる（古い要素を片づける）
    settle() {
        if (!this.pending) return;
        clearTimeout(this.pending.timer);
        this.pending.leaving.forEach(el => el.remove());
        this.pending = null;
    }

    // 局面どおりに、タイルを作り直す（動きなし）
    renderBoard() {
        this.settle();
        const { tiles } = this.els;
        tiles.textContent = '';
        this.tiles = this.game.board.map((value, i) => (value > 0 ? this.makeTile(value, i) : null));
    }

    // 動かした結果を、滑る → 合体 → 出現 の動きで見せる
    animate(result) {
        this.settle();
        const { game } = this;
        const next = new Array(game.board.length).fill(null);
        const leaving = [];
        for (const m of result.moves) {
            const el = this.tiles[m.from];
            if (!el) continue;
            this.setPos(el, m.to);
            if (m.merged) {
                // 先に着いたタイルと、いま着いたタイルが消えて、合体した数字のタイルがふくらむ
                leaving.push(el);
                if (next[m.to]) leaving.push(next[m.to]);
                for (const gone of leaving.slice(-2)) gone.classList.add('leaving');
                next[m.to] = this.makeTile(game.board[m.to], m.to, ' merged');
            } else {
                next[m.to] = el;
            }
        }
        if (result.spawn) next[result.spawn.i] = this.makeTile(result.spawn.value, result.spawn.i, ' spawn');
        this.tiles = next;
        const wait = Motion.enabled() ? Motion.ms(SLIDE_MS) + 20 : 0;
        if (!wait) leaving.forEach(el => el.remove());
        else this.pending = { leaving, timer: setTimeout(() => this.settle(), wait) };
    }

    // ---- 始める・続ける ----

    // いまの対局の記録
    row() {
        return statsRow(this.stats, this.game.level, this.game.variant);
    }

    start(level = this.settings.level, variant = this.settings.variant) {
        this.recorder.settle();
        saveResume('save', null);
        this.begin(createGame({ seed: createSeed(), level, variant }), { counted: false });
    }

    resume() {
        const raw = this.freeSave();
        if (!raw) return this.start();
        const game = replay({ seed: raw.seed, level: normalizeLevel(raw.level), variant: normalizeVariant(raw.variant), commands: raw.commands });
        game.hints = Number.isInteger(raw.hints) ? raw.hints : 0;
        if (game.over) {
            saveResume('save', null);
            return this.start(game.level, game.variant);
        }
        this.begin(game, { counted: raw.counted === true });
    }

    begin(game, { counted }) {
        this.cancelResult();
        this.closeDialogs();
        this.game = game;
        this.session = { counted, debug: false, bestShown: false };
        this.hintDir = null;
        this.settings.level = game.level;
        this.settings.variant = game.variant;
        this.saveSettings();
        this.showGame();
        this.buildBoard();
        this.renderBoard();
        this.updateHud();
        this.persist();
    }

    // オンライン：配られたシードの盤を出す（記録・ベスト・続きからの保存には数えない。記録は race が送る）
    beginOnline(game, race) {
        this.recorder.settle();
        this.cancelResult();
        this.closeDialogs();
        this.race = race;
        this.game = game;
        this.session = { counted: true, debug: false, bestShown: true, online: true };
        this.hintDir = null;
        this.showGame();
        this.buildBoard();
        this.renderBoard();
        this.updateHud();
    }

    // オンラインの部屋を出た
    endOnline() {
        this.race = null;
        this.game = null;
        this.session = null;
        this.showTitle();
    }

    get isOnline() {
        return this.session?.online === true;
    }

    // 途中経過を保存する（終わったゲームは、続きから遊べないので消す）
    persist() {
        const { game, session } = this;
        if (!game || session?.debug || session?.online) return;
        if (game.over) saveResume('save', null);
        else if (game.commands.length) saveResume('save', { seed: game.seed, level: game.level, variant: game.variant, commands: game.commands, hints: game.hints, counted: session.counted });
    }

    // ---- 操作 ----

    move(dir) {
        const { game } = this;
        if (!game || this.els.game.hidden || document.querySelector('dialog[open]')) return;
        if (this.isOnline && !this.race?.canPlay()) return;
        const result = applyCommand(game, { type: 'move', dir });
        if (!result.ok) {
            if (result.reason === 'no-move') {
                music.play('error');
                this.shakeBoard();
            }
            return;
        }
        this.clearHint();
        this.animate(result);
        this.playMoveSound(result);
        this.afterMove(result);
        this.updateHud(result);
    }

    shakeBoard() {
        const { board } = this.els;
        if (!Motion.enabled()) return;
        board.animate([{ translate: '0 0' }, { translate: '-4px 0' }, { translate: '4px 0' }, { translate: '0 0' }], { duration: 160 });
    }

    // 1つの操作に1つの音。大きな合体は、ほめる音
    playMoveSound(result) {
        if (result.newlyWon || result.over) return;
        if (result.biggest >= 256) music.play('gain');
        else if (result.merges) music.play('capture');
        else music.play('place');
    }

    // 成績はほかのタブも同じ鍵に書くので、足す直前に読み直して、この1局の分だけを足す
    freshStats() {
        if (!this.unsaved) this.stats = normalizeStats(load('stats'));
        return this.stats;
    }

    // 書けなかった端末では、次からは読み直さずに、画面に持っている値へ足していく
    keepStats() {
        save('stats', this.stats);
        this.unsaved = JSON.stringify(load('stats')) !== JSON.stringify(this.stats);
    }

    // 得点・ベストの記録と、終わりの判定
    afterMove(result) {
        const { game, session } = this;
        // オンライン：結果は対戦の終わりに順位の窓で出す。目標を作っても、動かせなくなるか時間切れまで続ける
        if (session.online) {
            if (result.newlyWon) {
                music.play('win');
                this.toast(`${game.target} を作りました！ このまま得点をのばしましょう`);
            } else if (result.over) music.play('lose');
            this.race?.changed();
            return;
        }
        if (!session.debug) {
            const assisted = game.hints > 0 || game.undos > 0;
            this.freshStats();
            const updated = recordProgress(this.stats, game.level, { variant: game.variant, score: game.score, tile: Math.max(...game.board), assisted });
            this.keepStats();
            if (updated.score && !session.bestShown && this.row().played > 0) {
                session.bestShown = true;
                this.toast('ベストの得点を更新しました');
            } else if (assisted && !session.bestShown && this.row().bestScore > 0 && game.score > this.row().bestScore) {
                session.bestShown = true;
                this.toast('ヒント・1手戻すを使ったので、ベストは変わりません', 3200);
            }
        }
        this.persist();
        if (result.newlyWon) {
            music.play('win');
            this.finish(true);
        } else if (result.over) {
            music.play('lose');
            this.finish(false);
        }
    }

    // 目標を作った（won）・動かせなくなった（!won）。成績に数えるのは1ゲームにつき1回。詰んだ負けは、戻せなくなるまで控える
    finish(won) {
        const { game, session } = this;
        if (!session.debug && !session.counted) {
            if (won) {
                session.counted = true;
                this.recorder.win(game);
                this.persist();
            } else this.recorder.hold(game);
        }
        this.cancelResult();
        this.resultTimer = setTimeout(() => this.showResult(won ? 'won' : 'over'), RESULT_DELAY_MS);
    }

    cancelResult() {
        clearTimeout(this.resultTimer);
        this.resultTimer = null;
    }

    undo() {
        const { game } = this;
        if (!game || !game.prev || this.isOnline) return;
        if (!applyCommand(game, { type: 'undo' }).ok) return;
        this.cancelResult();
        this.recorder.cancel();
        this.els.result.close();
        this.clearHint();
        music.play('cancel');
        this.renderBoard();
        this.updateHud();
        this.persist();
    }

    // ヒント：期待値の探索でよい向きを選び、向きのボタンを光らせる
    showHint() {
        const { game } = this;
        if (!game || game.over || this.isOnline) return;
        const { dir } = suggest(game);
        if (!dir) return;
        game.hints++;
        this.clearHint();
        this.hintDir = dir;
        document.querySelector(`#screen-game .dir[data-dir="${dir}"]`)?.classList.add('recommended');
        music.play('select');
        this.toast(`おすすめ：${DIR_ARROWS[dir]} ${DIR_LABELS[dir]}`, 3000);
        this.persist();
    }

    clearHint() {
        this.hintDir = null;
        document.querySelectorAll('#screen-game .dir.recommended').forEach(el => el.classList.remove('recommended'));
    }

    // ---- 表示 ----

    updateHud(result = null) {
        const { game, els } = this;
        const spec = LEVELS[game.level];
        els.modeLabel.textContent = game.variant === 'classic'
            ? `${spec.label}　${spec.size}×${spec.size}・目標 ${game.target}`
            : `${modeName(game.level, game.variant)}・目標 ${game.target}`;
        const next = nextValue(game);
        els.nextStat.hidden = next === null;
        if (next !== null) {
            els.next.className = `next-tile ${tileClass(next, game.variant).replace('tile ', '')}`;
            els.next.textContent = String(next);
        }
        els.score.textContent = formatScore(game.score);
        els.best.textContent = formatScore(Math.max(this.row().bestScore, 0));
        els.moves.textContent = String(game.moves);
        els.undo.disabled = !game.prev;
        // オンラインでは、ヒントと1手戻すを出さない
        els.undo.hidden = this.isOnline;
        els.hint.hidden = this.isOnline;
        els.board.classList.toggle('over', game.over);
        if (result?.gained && Motion.enabled()) {
            const pop = els.scorePop;
            pop.textContent = `+${result.gained}`;
            pop.classList.remove('show');
            void pop.offsetWidth;
            pop.classList.add('show');
        }
    }

    showResult(kind) {
        const { game, els } = this;
        if (!game) return;
        const spec = LEVELS[game.level];
        const name = game.variant === 'classic' ? `${spec.label}　${spec.size}×${spec.size}` : modeName(game.level, game.variant);
        const won = kind === 'won';
        els.resultTitle.textContent = won ? `${game.target} を作りました！` : 'ゲームオーバー';
        els.resultSub.textContent = won ? `${name}・そのまま続けて、さらに大きな数も目指せます` : `${name}・動かせる向きがなくなりました`;
        const rows = [['得点', formatScore(game.score)], ['最大のタイル', String(Math.max(...game.board))], ['手数', `${game.moves}手`], ['ヒント', game.hints ? `${game.hints}回` : 'なし'], ['1手戻す', game.undos ? `${game.undos}回` : 'なし']];
        els.resultList.innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        const assisted = game.hints > 0 || game.undos > 0;
        const isBest = !assisted && game.score > 0 && game.score >= this.row().bestScore;
        els.resultBest.hidden = !isBest && !assisted;
        els.resultBest.textContent = assisted ? 'ヒント・1手戻すを使ったので、ベストには数えていません' : isBest ? 'ベストの得点です' : '';
        els.resultBest.classList.toggle('note', assisted);
        els.resultContinue.hidden = !won;
        els.again.className = won ? 'btn secondary' : 'btn primary';
        els.resultUndo.hidden = won || !game.prev;
        els.resultView.hidden = won;
        if (!els.result.open) els.result.showModal();
    }

    openMenu() {
        const lines = this.game ? this.game.log.map(entry => `<li>${logText(entry)}</li>`) : [];
        this.els.log.innerHTML = lines.join('');
        this.els.newGame.hidden = this.isOnline;
        this.els.menuDialog.showModal();
        this.els.log.scrollTop = this.els.log.scrollHeight;
    }

    closeDialogs() {
        document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    }

    toast(text, ms = 2600) {
        const { toast } = this.els;
        toast.textContent = text;
        toast.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => toast.classList.remove('show'), ms);
    }

    // ---- 確かめる用 ----

    debugMove(dir) {
        this.move(dir);
        this.settle();
    }

    // 盤の並びを差し替える（記録には数えない）
    debugSet(board, score = this.game.score) {
        this.session.debug = true;
        this.game.board = board.slice();
        this.game.score = score;
        this.game.over = !canMove(board, this.game.size, this.game.variant);
        this.game.prev = null;
        this.renderBoard();
        this.updateHud();
    }

    // ---- 入力 ----

    bind() {
        const { els } = this;
        els.level.addEventListener('click', event => {
            const button = event.target.closest('button[data-level]');
            if (!button) return;
            this.settings.level = normalizeLevel(button.dataset.level);
            this.saveSettings();
            music.play('select');
            this.refreshTitle();
        });
        els.variant.addEventListener('click', event => {
            const button = event.target.closest('button[data-variant]');
            if (!button) return;
            this.settings.variant = normalizeVariant(button.dataset.variant);
            this.saveSettings();
            music.play('select');
            this.refreshTitle();
        });
        for (const [id, key] of [['play', 'play'], ['foe', 'foe']]) {
            $(id).addEventListener('click', event => {
                const button = event.target.closest(`button[data-${key}]`);
                if (!button) return;
                this.settings[key] = button.dataset[key];
                this.saveSettings();
                music.play('select');
                this.refreshTitle();
            });
        }
        // 途中のゲームは1つだけ保存しているので、始めると消える。あるときは2回押し
        els.start.setAttribute('aria-live', 'polite');
        els.newGame.setAttribute('aria-live', 'polite');
        els.start.addEventListener('click', event => {
            music.play('select');
            if (this.settings.play === 'duel') {
                this.confirmTwice(els.start, event, this.duel.saved() !== null, '途中の対戦は消えます。もう一度押す', () => this.duel.start());
                return;
            }
            this.confirmTwice(els.start, event, this.freeSave() !== null, '途中のゲームは消えます。もう一度押す', () => this.start());
        });
        els.menuDialog.addEventListener('close', () => this.disarm());
        els.resume.addEventListener('click', () => {
            music.play('select');
            if (this.settings.play === 'duel') this.duel.resume();
            else this.resume();
        });
        $('home').addEventListener('click', () => (this.isOnline && this.onlineLeave ? this.onlineLeave() : this.showTitle()));
        $('open-help-title').addEventListener('click', () => els.help.showModal());
        $('open-help-game').addEventListener('click', () => els.help.showModal());
        document.querySelectorAll('dialog .close').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
        // 外側（背景）を押したら閉じる（結果は、選ばせたいので閉じない）
        document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => {
            if (event.target === dialog && dialog !== els.result && dialog.id !== 'duel-result') dialog.close();
        }));

        document.querySelectorAll('#screen-game .dir').forEach(button => button.addEventListener('click', () => this.move(button.dataset.dir)));
        els.undo.addEventListener('click', () => this.undo());
        els.hint.addEventListener('click', () => this.showHint());
        els.menu.addEventListener('click', () => this.openMenu());
        els.newGame.addEventListener('click', event => {
            music.play('select');
            const playing = Boolean(this.game && !this.game.over && this.game.commands.length && !this.session.debug);
            this.confirmTwice(els.newGame, event, playing, '今のゲームは消えます。もう一度押す',
                () => this.start(this.game?.level ?? this.settings.level, this.game?.variant ?? this.settings.variant));
        });
        els.again.addEventListener('click', () => this.start(this.game?.level ?? this.settings.level, this.game?.variant ?? this.settings.variant));
        els.resultContinue.addEventListener('click', () => els.result.close());
        els.resultUndo.addEventListener('click', () => this.undo());
        els.resultView.addEventListener('click', () => els.result.close());
        $('result-home').addEventListener('click', () => this.showTitle());

        // スワイプ（指でも、マウスのドラッグでも）。しきい値を超えたら、その場で動かす
        const { stage } = els;
        stage.addEventListener('pointerdown', event => {
            this.swipe = { id: event.pointerId, x: event.clientX, y: event.clientY, fired: false };
        });
        stage.addEventListener('pointermove', event => {
            const s = this.swipe;
            if (!s || s.fired || s.id !== event.pointerId) return;
            const dx = event.clientX - s.x;
            const dy = event.clientY - s.y;
            const hex = this.game?.variant === 'hex';
            if (hex ? Math.hypot(dx, dy) < HEX_SWIPE_MIN : Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_MIN) return;
            const dir = hex ? hexSwipeDir(dx, dy) : Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
            if (!dir) return;
            s.fired = true;
            this.move(dir);
        });
        const endSwipe = () => { this.swipe = null; };
        stage.addEventListener('pointerup', endSwipe);
        stage.addEventListener('pointercancel', endSwipe);

        document.addEventListener('visibilitychange', () => {
            if (document.hidden) this.persist();
        });
        window.addEventListener('pagehide', () => this.persist());
    }
}
