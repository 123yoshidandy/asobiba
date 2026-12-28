/**
 * ルドーの画面
 * - 盤（#board）は 15×15 の SVG。駒は art.js が描き、押して動かす。動かせる駒は光り、行き先に丸が出る
 * - 下に、サイコロ（#dice）と操作（#actions）。自分の番に「サイコロを振る」を押すと振り、駒を選ぶ
 * - 取る・ゴール・6の無効は、盤の上に大きく出す
 * - 人の欄（#status）に、色の模様・名前・ゴールの数を出す
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import * as Motion from './motion/motion.js';
import { GOAL, PIECES, YARD, blockedReason } from './rules.js';
import { eventText, lastMoveOf, stuckOf } from './game.js';
import { normalizeLevel } from './cpu-player.js';
import * as art from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'ludo';
const SETTINGS_KEY = 'ludo.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const AUTO_MOVE_DELAY_MS = 600;   // 動かせる駒が1つだけのときの、自動で動かすまでの間
const CALLOUT_MS = 1500;          // 盤の上の知らせを出しておく時間
const $ = (id) => document.getElementById(id);
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const s = loadJson(key, null);
        return {
            count: [2, 3, 4].includes(s?.count) ? s.count : 4,
            level: normalizeLevel(s?.level),
            voidSixes: s?.voidSixes !== false,
            looseGoal: s?.looseGoal === true,
            teams: s?.teams === true
        };
    } catch {
        return { count: 4, level: 'normal', voidSixes: true, looseGoal: false, teams: false };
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
        this.hint = null;         // ヒント { seq, key }
        this.picked = null;       // 1回押して、まだ動かしていない駒 { seq, piece }
        this.resultShown = false;
        this.resultTimer = null;  // 結果の表示の予約（Motion.afterIdle の取り消し）
        this.autoTimer = null;    // 動かせる駒が1つだけのときの自動の手
        this.lastSeq = 0;         // 描いた最後の出来事の番号
        this.log = [];            // 履歴の行（ビューの出来事から作る）
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2〜4人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'ルドー',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            minPlayers: 2,
            maxPlayers: 4,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] },
                { key: 'voidSixes', label: '6が3回続いたら無効', options: [{ value: true, label: 'する' }, { value: false, label: 'しない' }] },
                { key: 'looseGoal', label: 'ぴったりでなくてもゴール', options: [{ value: false, label: 'しない' }, { value: true, label: 'する' }] },
                { key: 'teams', label: '2対2のチーム戦（4人）', options: [{ value: false, label: 'しない' }, { value: true, label: 'する' }] }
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
        const players = [0, 1, 2, 3].map(color => ({ color, pieces: [YARD, YARD, 3 + color * 3, GOAL] }));
        players[0].pieces = [YARD, 4, 12, GOAL];
        players[1].pieces = [YARD, YARD, 8, 30];
        $('title-art').innerHTML = art.boardSvg({ players, px: 126 });
        renderHelpPictures($('help'));
    }

    bind() {
        // 設定
        $('players').addEventListener('click', e => {
            const b = e.target.closest('button[data-count]');
            if (!b) return;
            this.settings.count = Number(b.dataset.count);
            saveSettings(this.settings);
            this.renderSettings();
        });
        $('level').addEventListener('click', e => {
            const b = e.target.closest('button[data-level]');
            if (!b) return;
            this.settings.level = b.dataset.level;
            saveSettings(this.settings);
            this.renderSettings();
        });
        $('void-sixes').addEventListener('change', e => {
            this.settings.voidSixes = e.target.checked;
            saveSettings(this.settings);
        });
        $('teams').addEventListener('change', e => {
            this.settings.teams = e.target.checked;
            saveSettings(this.settings);
        });
        $('loose-goal').addEventListener('change', e => {
            this.settings.looseGoal = e.target.checked;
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
        // 盤：駒を押して動かす
        $('board').addEventListener('click', e => {
            const pc = e.target.closest('.pc');
            if (pc) this.onPieceTap(Number(pc.dataset.seat), Number(pc.dataset.piece));
            else this.unpick();
        });
        $('dice').addEventListener('click', () => this.roll());
        $('actions').addEventListener('click', e => {
            const b = e.target.closest('button[data-act]');
            if (!b) return;
            if (b.dataset.act === 'roll') this.roll();
            else if (b.dataset.act === 'result') this.showResult();
        });
        // 長押しのメニューを出さない
        document.addEventListener('contextmenu', e => e.preventDefault());
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.controller?.stop();
        this.controller = null;
        this.resultTimer?.();
        this.resultTimer = null;
        clearTimeout(this.autoTimer);
        this.autoTimer = null;
        this.renderSettings();
        $('resume').hidden = !peekSavedGame();
        $('start').className = $('resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('online-button').hidden = !this.online.available;
        $('screen-game').hidden = true;
        $('screen-title').hidden = false;
    }

    renderSettings() {
        document.querySelectorAll('#players button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === this.settings.count)));
        document.querySelectorAll('#level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
        $('void-sixes').checked = this.settings.voidSixes;
        $('loose-goal').checked = this.settings.looseGoal;
        const four = this.settings.count === 4;
        $('teams').disabled = !four;
        $('teams').checked = four && this.settings.teams;
        $('teams-label').textContent = four ? '2対2のチーム戦' : 'チーム戦は4人のとき';
    }

    startNew() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level, voidSixes, looseGoal } = this.settings;
        const teams = count === 4 && this.settings.teams;
        clearSavedGame();
        const players = [{ name: currentUser() || 'あなた' }];
        for (let i = 1; i < count; i++) players.push({ name: `CPU${i}`, isCPU: true });
        this.start({ players, options: { voidSixes, looseGoal, ...(teams ? { teams } : {}) }, level });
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
        music.play('error');
        this.toast(message);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.resultTimer?.();
        this.resultTimer = null;
        clearTimeout(this.autoTimer);
        this.autoTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        const view = controller.getView();
        this.view = null;
        this.resultShown = view.over;
        this.lastSeq = view.eventSeq;
        this.hint = null;
        this.picked = null;
        this.log = [];
        $('callout').classList.remove('show');
        $('screen-title').hidden = true;
        $('screen-game').hidden = false;
        art.drawBoard($('board'), view.players.map(p => p.color));
        this.render({ still: true });
    }

    // ---- 描画 ----

    // 自分が駒を選ぶ番か
    get myMove() {
        const v = this.view;
        return !!v && v.phase === 'move' && v.current === v.seat && v.moves.length > 0;
    }

    get myRoll() {
        const v = this.view;
        return !!v && v.phase === 'roll' && v.current === v.seat;
    }

    // 自分が動かす駒の持ち主の席
    get mover() {
        return this.view.mover ?? this.view.seat;
    }

    // 自分（の組）が勝ったか
    wonBy(v) {
        return v.winners ? v.winners.includes(v.seat) : v.winner === v.seat;
    }

    winnerName(v) {
        return v.winners ? `${v.winners.map(seat => this.nameOf(seat)).join('と')}の組` : this.nameOf(v.winner);
    }

    nameOf(seat) {
        return seat === this.view.seat ? (currentUser() || 'あなた') : this.view.players[seat].name;
    }

    render({ still = false } = {}) {
        const view = this.controller.getView();
        this.view = view;
        if (this.hint && this.hint.seq !== view.eventSeq) this.hint = null;
        if (this.picked && this.picked.seq !== view.eventSeq) this.picked = null;
        $('hint').disabled = !(this.myRoll || this.myMove);
        $('hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        this.collectLog(view);
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        const lastSeq = this.lastSeq;
        this.lastSeq = view.eventSeq;
        this.renderTurn();
        this.renderPanels();
        this.renderBoard();
        this.renderBottom(!still && fresh.some(e => e.type === 'roll'));
        if (!still && fresh.length) {
            this.announce(fresh);
            if (fresh.some(e => e.type === 'move' || e.type === 'roll')) Motion.hold(fresh.some(e => e.type === 'move') ? 420 : 520);
        }
        this.scheduleAutoMove(lastSeq);
        if (view.over && !this.resultShown) {
            this.resultShown = true;
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, 1100);
        }
    }

    renderTurn() {
        const v = this.view;
        let text;
        if (v.over) text = this.wonBy(v) ? (v.winners ? 'あなたの組の勝ち' : 'あなたの勝ち') : `${this.winnerName(v)}の勝ち`;
        else if (this.myRoll) text = v.tries > 0 ? 'もう一度振ろう' : 'サイコロを振ろう'; // 幅375で切れない長さにする
        else if (v.phase === 'move' && v.current === v.seat) text = `${v.dice}が出た`;
        else text = `${this.nameOf(v.current)}の番`;
        $('turn-info').textContent = text;
    }

    renderPanels() {
        const v = this.view;
        $('status').innerHTML = v.players.map((p, seat) => {
            const won = v.winners ? v.winners.includes(seat) : v.winner === seat;
            const cls = ['panel', v.current === seat && !v.over ? 'active' : '', won ? 'won' : '', seat === v.seat ? 'me' : 'rival'].join(' ');
            // チーム戦：味方か相手か（観戦者には組の名前）
            const side = !v.options.teams || seat === v.seat ? '' : v.seat === null ? (seat % 2 ? '組B' : '組A') : seat % 2 === v.seat % 2 ? '味方' : '相手';
            const pips = Array.from({ length: PIECES }, (_, i) => `<i class="${i < p.goal ? 'on' : ''}"></i>`).join('');
            return `<div class="${cls}" data-seat="${seat}" title="${p.colorName}（${p.mark}）">
                <span class="who">${art.markSvg(p.color, 20)}<span class="name">${escapeHtml(this.nameOf(seat))}</span></span>
                <span class="goal-pips" aria-label="ゴール ${p.goal}/${PIECES}">${pips}${side ? `<span class="side${side === '味方' ? ' mate' : ''}">${side}</span>` : ''}</span>
            </div>`;
        }).join('');
    }

    renderBoard() {
        const v = this.view;
        const mover = this.mover;
        const movable = new Set(v.moves.map(m => `${mover},${m.piece}`));
        const ghosts = [];
        const seen = new Set();
        // 選んだ駒があるときは、その行き先だけを出す
        const shown = this.picked ? v.moves.filter(m => m.piece === this.picked.piece) : v.moves;
        shown.forEach(m => {
            const [x, y] = art.pointOf(v.players[mover].color, m.to, m.piece);
            const key = `${x},${y}`;
            if (seen.has(key)) return;
            seen.add(key);
            ghosts.push({ x, y, capture: m.captures > 0 });
        });
        const selected = this.picked ? `${mover},${this.picked.piece}` : null;
        // 直前に動いた駒の、元のマスと行き先
        const last = lastMoveOf(v.events);
        const trail = last ? [last.from, last.to].map(p => art.pointOf(v.players[last.owner ?? last.seat].color, p, last.piece)) : [];
        art.drawPieces($('board'), v.players, { movable, ghosts, trail, selected, recommended: this.hint?.key ?? null });
        $('board-wrap').dataset.mode = this.myMove ? 'pick' : 'view';
    }

    renderBottom(rolled) {
        const v = this.view;
        const dice = $('dice');
        dice.innerHTML = art.diceMarkup(v.dice, 64, rolled ? 'rolling' : '');
        dice.disabled = !this.myRoll;
        const actions = $('actions');
        if (this.myRoll) {
            const hinted = this.hint?.key === 'roll';
            actions.innerHTML = `<button class="btn primary big${hinted ? ' recommended' : ''}" data-act="roll">サイコロを振る</button>
                <span class="aim">${v.tries > 0 ? `駒が盤にないので、あと${3 - v.tries}回振れます` : '6が出たら、駒を出せます'}</span>`;
        } else if (v.over) {
            actions.innerHTML = '<button class="btn secondary big" data-act="result">結果</button>';
        } else if (v.phase === 'move' && v.current === v.seat) {
            actions.innerHTML = `<span class="aim"><b>${v.dice}</b> が出た。${this.picked ? 'もう一度押すと動きます' : this.mover !== v.seat ? '味方の駒を押そう' : '光っている駒を押そう'}</span>`;
        } else {
            actions.innerHTML = `<span class="aim">${escapeHtml(this.nameOf(v.current))}が${v.phase === 'roll' ? '振っています…' : '駒を選んでいます…'}</span>`;
        }
    }

    // 取る・ゴール・6の無効・動かせる駒がないことを、盤の上に大きく出す
    announce(events) {
        const v = this.view;
        let text = null;
        let kind = 'info';
        const capture = events.find(e => e.type === 'move' && e.captures.length);
        const goal = events.find(e => e.type === 'move' && e.to === GOAL);
        const voided = events.find(e => e.type === 'void');
        const stuck = stuckOf(events);
        if (capture) {
            const mine = capture.seat === v.seat;
            const lost = capture.captures.some(c => c.seat === v.seat);
            text = mine ? '取った！' : lost ? '取られた…' : `${this.nameOf(capture.seat)}が取った`;
            kind = mine ? 'good' : lost ? 'bad' : 'info';
        } else if (goal) {
            text = goal.seat === v.seat ? 'ゴール！' : `${this.nameOf(goal.seat)}がゴール`;
            kind = goal.seat === v.seat ? 'good' : 'info';
        } else if (voided) {
            text = '6が3回続いて無効';
            kind = 'bad';
        } else if (stuck) {
            const who = stuck.seat === v.seat ? '' : `${this.nameOf(stuck.seat)}：`;
            text = `${who}${stuck.dice}が出たが\n動かせる駒がない`;
            // 読み終わるまで、次の CPU の手を待たせる
            Motion.read(CALLOUT_MS);
        }
        if (!text) return;
        const callout = $('callout');
        callout.textContent = text;
        callout.className = `callout ${kind}`;
        void callout.offsetWidth; // 動きを最初からやり直す
        callout.classList.add('show');
        clearTimeout(this.calloutTimer);
        this.calloutTimer = setTimeout(() => callout.classList.remove('show'), CALLOUT_MS);
    }

    // 1回の更新に1つの音。駒の動き（取る・ゴール）を優先し、なければサイコロ、自分の番のチャイム
    playUpdateSound(previous) {
        const v = this.view;
        if (!previous) return;
        if (v.over) {
            if (!previous.over) {
                music.play(v.seat === null || this.wonBy(v) ? 'win' : 'lose');
                this.recordLocalResult(v);
            }
            return;
        }
        const fresh = v.events.filter(e => e.seq > previous.eventSeq);
        const move = fresh.filter(e => e.type === 'move').at(-1);
        if (move) {
            const mine = move.seat === v.seat;
            if (move.captures.length) music.play(mine ? 'capture' : move.captures.some(c => c.seat === v.seat) ? 'pay' : 'notify');
            else if (move.to === GOAL) music.play(mine ? 'gain' : 'notify');
            else music.play(mine ? 'place' : 'notify');
            return;
        }
        if (fresh.some(e => e.type === 'roll')) {
            music.play('dice');
            return;
        }
        const wasMine = previous.current === previous.seat;
        if (v.current === v.seat && !wasMine) music.play('turn');
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。1台で人が交代する対戦（人が2人以上）は送らない
    recordLocalResult(v) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.seed}`, outcome: outcomeFromWinners(v.winners ?? [v.winner], v.seat, v.players.length) });
    }

    // ---- 操作 ----

    roll() {
        if (!this.myRoll) return;
        this.hint = null;
        this.controller.send({ type: 'roll' });
    }

    onPieceTap(seat, piece) {
        const v = this.view;
        if (!v || v.seat === null || seat !== this.mover) return;
        if (!this.myMove) {
            if (v.phase === 'move' || v.current !== v.seat) this.toast(v.current === v.seat ? 'その駒は動かせません' : 'あなたの番ではありません');
            return;
        }
        if (!v.moves.some(m => m.piece === piece)) {
            this.unpick();
            music.play('error');
            this.toast(blockedReason(v.players[seat].pieces[piece], v.dice)); // seat は動かせる駒の持ち主
            return;
        }
        // ほかの動かせる駒が近いときは、1回目は選ぶだけ。同じ駒をもう一度押すと動く
        if (this.picked?.piece !== piece && art.needsConfirm(v.players, this.mover, v.moves, piece)) {
            music.play('select');
            this.picked = { seq: v.eventSeq, piece };
            this.renderPick();
            return;
        }
        this.sendMove(piece);
    }

    unpick() {
        if (!this.picked) return;
        this.picked = null;
        this.renderPick();
    }

    renderPick() {
        this.renderBoard();
        this.renderBottom(false);
    }

    sendMove(piece) {
        clearTimeout(this.autoTimer);
        this.autoTimer = null;
        this.hint = null;
        this.picked = null;
        this.controller.send({ type: 'move', piece });
    }

    // 動かせる駒がすべて同じ位置にある（選びようがない）なら、少し置いて自動で動かす
    scheduleAutoMove() {
        clearTimeout(this.autoTimer);
        this.autoTimer = null;
        const v = this.view;
        if (!this.myMove || new Set(v.moves.map(m => m.from)).size !== 1) return;
        const seq = v.eventSeq;
        this.autoTimer = setTimeout(() => {
            this.autoTimer = null;
            if (this.view?.eventSeq === seq && this.myMove) this.sendMove(this.view.moves[0].piece);
        }, AUTO_MOVE_DELAY_MS);
    }

    // ---- ヒント・履歴 ----

    // おすすめを示す（その手番の間だけ）：振る番ならボタン、駒を選ぶ番なら駒
    showHint() {
        if (!(this.myRoll || this.myMove)) return;
        const command = this.controller.suggest();
        if (!command) return;
        this.hint = { seq: this.view.eventSeq, key: command.type === 'roll' ? 'roll' : `${this.mover},${command.piece}` };
        music.play('select');
        this.renderBoard();
        this.renderBottom(false);
        if (command.type === 'roll') this.toast('サイコロを振りましょう');
    }

    // ビューの出来事から、履歴の行を足していく（同じ出来事は1度だけ）
    collectLog(view) {
        const last = this.log.at(-1)?.seq ?? 0;
        for (const e of view.events) {
            if (e.seq <= last) continue;
            const text = eventText(e, seat => this.nameOf(seat));
            if (text) this.log.push({ seq: e.seq, text });
        }
    }

    renderLog() {
        $('log').innerHTML = this.log.length
            ? this.log.map(l => `<li>${escapeHtml(l.text)}</li>`).reverse().join('')
            : '<li class="empty">まだ何も起きていません</li>';
    }

    // ---- 結果・知らせ ----

    showResult() {
        const v = this.view;
        if (!v?.over || $('screen-game').hidden) return;
        const won = this.wonBy(v);
        $('result-title').textContent = won ? (v.winners ? 'あなたの組の勝ち' : 'あなたの勝ち') : `${this.winnerName(v)}の勝ち`;
        $('result-detail').textContent = v.winners
            ? `${this.winnerName(v)}が、8つの駒をすべてゴールに入れました`
            : won
            ? '4つの駒を、すべてゴールに入れました'
            : `${this.nameOf(v.winner)}が、4つの駒をすべてゴールに入れました${v.seat === null ? '' : `（あなたは${v.players[v.seat].goal}つ）`}`;
        $('again').hidden = v.seat === null;
        $('result').showModal();
    }

    toast(message) {
        const t = $('toast');
        t.textContent = message;
        // 盤とおすすめの印を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('board').getBoundingClientRect();
        t.style.top = board.height ? `${Math.max(8, board.top - t.offsetHeight - 8)}px` : '';
        t.style.bottom = board.height ? 'auto' : '';
        t.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
    }
}
