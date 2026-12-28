/**
 * 画面（タイトル・ゲーム・王のカード・記録・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import { TERRAINS, LOCATIONS, KING_CARDS, CASTLE_POINTS } from './boards.js';
import { MANDATORY, MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { buildTargets, tileTargets, moveSources, usableTiles, buildBlock, tileBlock, tilesLost } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { music } from './music.js';
import * as Motion from './motion/motion.js';
import * as PieceMotion from './piece-motion.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import BoardView from './board-view.js';
import { symbolsSvg, icon, terrainHex, locationHex, houseSvg, PLAYER_COLORS } from './art.js';
import { helpHtml, titleArtHtml } from './help.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'kingdom-builder.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const RESULT_DELAY_MS = 1000;
const AUTO_END_MS = 2500; // オンラインで番を自動で終えるまでの間（ローカルは待ったができるので、自分で終える）

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { count: [2, 3, 4].includes(saved.count) ? saved.count : 3, level: normalizeLevel(saved.level) };
    } catch {
        return { count: 3, level: 'normal' };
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
        this.mode = null;            // 場所タイルを使う途中 { tile, from }
        this.recent = new Set();     // 自分の前の番のあとに、ほかの人が建てた家
        this.moved = new Set();      // その間に、ほかの人の家が動いて空いたマス
        this.seenCommands = 0;
        this.cancelResult = null;
        this.cancelEnd = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'キングダムビルダー',
            game: 'kingdom-builder',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [cpuLevelSetting()],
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
        $('#title-art').innerHTML = titleArtHtml();
        $('#help-body').innerHTML = helpHtml();
        this.board = new BoardView($('#map'), {
            onPick: (cell) => this.pick(cell),
            onInfo: (cell) => this.info(cell)
        });
        this.bindStatic();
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

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        else document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        // オンラインの再戦は同じコントローラーで始まるので、前の対局の結果の予約をここで戻す（戻さないと、2局目の結果の窓が出ない）
        this.cancelResult?.();
        this.cancelResult = null;
        this.hint = null;
        this.view = null;
        this.mode = null;
        this.recent = new Set();
        this.moved = new Set();
        this.seenCommands = this.controller.getView().commandCount;
        this.animateNext = false; // 前の対戦の盤との差も動かさない
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.board.resize();
        this.board.resetZoom();
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false },
            ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true, cpuLevel: level }))];
        this.startGame({ players, options: {} });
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
        this.cancelResult?.();
        this.cancelEnd?.();
        this.cancelResult = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    send(command) {
        if (!this.controller) return false;
        this.cancelEnd?.();
        return this.controller.send(command);
    }

    bindStatic() {
        $('#player-count').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-count]');
            if (!button) return;
            this.settings.count = Number(button.dataset.count);
            saveSettings(this.settings);
            this.renderSetup();
        });
        $('#cpu-level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-level]');
            if (!button) return;
            this.settings.level = button.dataset.level;
            saveSettings(this.settings);
            this.renderSetup();
        });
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
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        // 結果を閉じて盤を見たあとの戻り口
        $('#result-open').addEventListener('click', () => this.showResult());
        $('#result-board').addEventListener('click', () => $('#result').close());
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => this.showLog());
        $('#cards').addEventListener('click', () => this.showCards());
        $('#zoom-in').addEventListener('click', () => this.board.zoomBy(1.6));
        $('#zoom-out').addEventListener('click', () => this.board.zoomBy(1 / 1.6));
        $('#zoom-fit').addEventListener('click', () => this.board.resetZoom());
        $('#mine').addEventListener('click', (event) => {
            const tile = event.target.closest('[data-tile]');
            if (tile) return this.pressTile(tile.dataset.tile);
            if (event.target.closest('#end-turn')) return this.send({ type: 'end' });
            if (event.target.closest('#hint')) return this.showHint();
            if (event.target.closest('#undo')) {
                this.cancelEnd?.();
                this.mode = null;
                if (this.controller?.undo()) music.play('cancel');
            }
        });

        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            // 窓の中の余白では閉じない。外側（背景）を押したときだけ閉じる
            dialog.addEventListener('click', event => {
                if (event.target !== dialog) return;
                const box = dialog.getBoundingClientRect();
                if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
            });
        });
    }

    renderSetup() {
        document.querySelectorAll('#player-count button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === this.settings.count)));
        document.querySelectorAll('#cpu-level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
    }

    // ---- 操作 ----

    myTurn(view = this.view) {
        return view && view.phase === 'play' && view.active === view.you;
    }

    pressTile(type) {
        const view = this.view;
        if (!view) return;
        const info = LOCATIONS[type];
        const why = tileBlock(view, view.you, type);
        if (why) {
            this.toast(`${info.name}：${info.text}（${why}）`);
            return;
        }
        this.mode = this.mode?.tile === type ? null : { tile: type, from: -1 };
        music.play(this.mode ? 'select' : 'cancel');
        if (this.mode) this.toast(`${info.name}：${info.text}`);
        this.render();
    }

    // おすすめの手を示す。建てるマスか、使う場所タイルと動かす家・行き先を選んでおき、盤のマスを光らせる
    showHint() {
        if (!this.myTurn()) return;
        const command = this.controller?.isOnline ? null : this.controller?.suggest();
        if (!command) return;
        music.play('select');
        this.hint = { at: this.view.commandCount, command };
        if (command.type === 'tile') this.mode = { tile: command.tile, from: command.from ?? -1 };
        this.render();
    }

    // ヒントの手（今の手番の、今の手数のときだけ）
    hinted(view) {
        if (this.hint && (this.hint.at !== view.commandCount || !this.myTurn(view))) this.hint = null;
        return this.hint?.command ?? null;
    }

    // 盤で選べるマスと、その意味
    picking(view) {
        if (!this.myTurn(view)) return { pick: [], kind: null };
        const seat = view.you;
        if (this.mode) {
            const { tile, from } = this.mode;
            if (LOCATIONS[tile].kind === 'build') return { pick: tileTargets(view, seat, tile), kind: 'tile' };
            if (from < 0) return { pick: moveSources(view, seat, tile), kind: 'source' };
            return { pick: tileTargets(view, seat, tile, from), kind: 'target' };
        }
        if (!view.mandatoryDone) return { pick: buildTargets(view, seat), kind: 'build' };
        return { pick: [], kind: null };
    }

    pick(cell) {
        const view = this.view;
        const { kind } = this.picking(view);
        if (kind === 'build') this.send({ type: 'build', cell });
        else if (kind === 'tile') {
            const tile = this.mode.tile;
            this.mode = null;
            this.send({ type: 'tile', tile, cell });
        } else if (kind === 'source') {
            music.play('select');
            this.mode.from = cell;
            this.render();
        } else if (kind === 'target') {
            const { tile, from } = this.mode;
            this.mode = null;
            this.send({ type: 'tile', tile, from, cell });
        }
    }

    // 選べないマスをタップした：動かす家の選び直し、場所や城の説明
    info(cell) {
        const view = this.view;
        if (!view) return;
        if (this.mode && LOCATIONS[this.mode.tile].kind === 'move' && this.mode.from >= 0 && view.owner[cell] === view.you
            && moveSources(view, view.you, this.mode.tile).includes(cell)) {
            this.mode.from = cell;
            this.render();
            return;
        }
        const t = view.terrain[cell];
        if (t === 'L') {
            const loc = view.locations.find(l => l.cell === cell);
            this.toast(`${LOCATIONS[loc.type].name}（残り${loc.tiles}枚）：${LOCATIONS[loc.type].text}`);
        } else if (t === 'K') {
            this.toast(`城：隣接して建てると${CASTLE_POINTS}点`);
        } else if (this.myTurn()) {
            // 建てられないマスを押した理由
            if (this.mode) this.toast(`${LOCATIONS[this.mode.tile].name}：光るマスだけ選べます`);
            else {
                const why = view.mandatoryDone ? '3軒建て終えました' : buildBlock(view, view.you, cell);
                if (why) this.toast(why);
            }
        }
    }

    // ---- 描画 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        this.view = view;
        this.playSound(view);
        this.trackRecent(view);
        if (this.mode && (!this.myTurn(view) || !usableTiles(view, view.you).includes(this.mode.tile))) this.mode = null;
        const { pick, kind } = this.picking(view);
        // 終局のあとは、結果を閉じて盤を見ても開き直せる
        $('#result-open').hidden = view.phase !== 'end';
        // 描き直す前に家・点の位置を測り、描いたあとで前との差を動かす
        const before = this.animateNext ? PieceMotion.measure($('#screen-game')) : null;
        this.animateNext = true;
        this.board.setMap(view.terrain, view.locations);
        this.board.render({
            owner: view.owner,
            locations: view.locations,
            pick,
            picking: kind === 'source' ? 'source' : null,
            losing: kind === 'target' ? pick.filter(cell => tilesLost(view, view.you, this.mode.from, cell).length) : [],
            selected: this.mode?.from ?? -1,
            suggested: ['build', 'tile'].includes(this.hinted(view)?.type) ? this.hint.command.cell : -1,
            recent: [...this.recent],
            moved: [...this.moved]
        });
        this.renderStatus(view, kind);
        this.renderPlayers(view);
        this.renderCards(view);
        this.renderMine(view);
        PieceMotion.animate(before, $('#screen-game'));
        this.scheduleAutoEnd(view);
        if (view.phase === 'end' && !this.cancelResult && !$('#result').open) {
            // 盤の動きが終わってから出す
            this.cancelResult = Motion.afterIdle(() => this.showResult(), RESULT_DELAY_MS);
        }
        if ($('#log').open) this.renderLog();
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({
            game: 'kingdom-builder',
            id: `kingdom-builder-${controller.game.options.seed}`,
            outcome: outcomeFromWinners(view.winners, view.you, view.players.length)
        });
    }

    // 1つの更新に1つの音。自分の手は建てる・タイルを得る、ほかの人の手は notify、自分の番になったら turn
    playSound(view) {
        const last = view.events.at(-1)?.seq ?? 0;
        const myTurn = this.myTurn(view);
        // 始めたとき・一手戻したとき（出来事の番号が戻る）は、鳴らさずに今の番号から数える
        if (this.soundController !== this.controller || last < this.soundSeq) {
            this.soundController = this.controller;
            this.soundSeq = last;
            this.wasMyTurn = myTurn;
            return;
        }
        const fresh = view.events.filter(e => e.seq > this.soundSeq);
        this.soundSeq = last;
        const wasMyTurn = this.wasMyTurn;
        this.wasMyTurn = myTurn;
        if (fresh.some(e => e.type === 'end')) {
            this.recordLocalResult(view);
            return music.play(view.winners.includes(view.you) ? 'win' : 'lose');
        }
        const mine = fresh.filter(e => e.seat === view.you).map(e => e.type);
        if (mine.includes('take')) return music.play('gain');
        if (mine.includes('build') || mine.includes('move')) return music.play('place');
        if (mine.includes('drop')) return music.play('pay');
        if (myTurn && !wasMyTurn) return music.play('turn');
        if (fresh.some(e => e.seat !== undefined && e.seat !== view.you && e.type !== 'turn')) music.play('notify');
    }

    // 引き直しと、失ったタイルを知らせる
    noticeEvents(view) {
        const who = (seat) => (seat === view.you ? '' : `${view.players[seat].name}は`);
        const lines = view.events.flatMap(event => {
            if (event.type === 'redraw') return [`${who(event.seat)}${TERRAINS[event.card].name}に建てる場所がないので引き直し`];
            if (event.type === 'drop') return [`${who(event.seat)}${LOCATIONS[event.tile].name}のタイルを失った`];
            return [];
        });
        if (lines.length) this.toast(lines.join('\n'));
    }

    // 自分の前の番のあとに、ほかの人が建てた家と動かした家を覚えておく（盤に印を付ける）
    // 自分の番の間も見えるように、消すのは自分の番が終わった（次の人の番になった）とき
    trackRecent(view) {
        if (view.commandCount <= this.seenCommands) {
            this.seenCommands = view.commandCount;
            return;
        }
        this.seenCommands = view.commandCount;
        this.noticeEvents(view);
        view.events.forEach(event => {
            if (event.type === 'turn' && event.seat === (view.you + 1) % view.players.length) {
                this.recent.clear();
                this.moved.clear();
            }
            if (event.seat === view.you) return;
            if (event.type === 'build') {
                this.recent.add(event.cell);
                this.moved.delete(event.cell);
            }
            if (event.type === 'move') {
                this.recent.delete(event.from);
                this.moved.add(event.from);
                this.recent.add(event.cell);
                this.moved.delete(event.cell);
            }
        });
    }

    renderStatus(view, kind) {
        const active = view.players[view.active];
        let html;
        if (view.phase === 'end') {
            html = '<span class="who">終わり</span>';
        } else if (this.myTurn(view)) {
            const card = active.card;
            let what = '';
            if (kind === 'build') what = `${TERRAINS[card].name}に建てる<small>あと${MANDATORY - view.built}軒</small>`;
            else if (this.mode) {
                const name = LOCATIONS[this.mode.tile].name;
                const losing = kind === 'target' && this.picking(view).pick.some(cell => tilesLost(view, view.you, this.mode.from, cell).length);
                what = kind === 'source' ? `${name}：動かす家` : `${name}：行き先${losing ? '<small>赤はタイルを失う</small>' : ''}`;
            } else what = usableTiles(view, view.you).length ? '場所タイルを使えます' : '番を終えてください';
            html = `<span class="who me">あなたの番</span><span class="what">${what}</span>`;
        } else {
            html = `<span class="dot" style="--c:${PLAYER_COLORS[view.active]}"></span><span class="who">${escapeHtml(active.name)}の番</span>`
                + (active.card ? `<span class="what">${terrainHex(active.card, 18)}${TERRAINS[active.card].name}</span>` : '');
        }
        if (view.finalRound && view.phase === 'play') html += `<span class="final">${this.turnsLeft(view)}</span>`;
        $('#status').innerHTML = html;
    }

    // 最後の巡で、自分の番があと何回あるか（1巡は start の人から）
    turnsLeft(view) {
        if (this.myTurn(view)) return 'これが最後の番';
        const n = view.players.length;
        const at = (seat) => (seat - view.start + n) % n;
        return at(view.you) > at(view.active) ? '最後の巡・あと1回' : '最後の巡・自分は終了';
    }

    renderPlayers(view) {
        $('#players').style.setProperty('--n', view.players.length);
        $('#players').innerHTML = view.players.map((p, i) => {
            const tiles = p.tiles.map(t => `<span class="${t.fresh || t.used ? 'dim' : ''}">${locationHex(t.type, 15)}</span>`).join('');
            return `<div class="pl${i === view.active && view.phase === 'play' ? ' active' : ''}" style="--c:${PLAYER_COLORS[i]}">
                <div class="pl-top">${houseSvg(i, 13)}<span class="pl-name">${escapeHtml(p.name)}</span><b class="pl-score" data-mk="score-${i}" data-mv="${view.scores[i].total}">${view.scores[i].total}</b></div>
                <div class="pl-bottom"><span class="pl-supply">${houseSvg(i, 11)}<span data-mk="supply-${i}" data-mv="${p.supply}">${p.supply}</span></span><span class="pl-tiles">${tiles}</span></div>
            </div>`;
        }).join('');
    }

    renderCards(view) {
        const mine = view.scores[view.you ?? 0];
        $('#cards').innerHTML = view.cards.map((id, k) => `<span class="kc"><b>${KING_CARDS[id].name}</b><small>${mine.cards[k]}</small></span>`).join('')
            + `<span class="kc castle">${terrainHex('K', 16)}<small>${mine.castles}</small></span>`;
    }

    renderMine(view) {
        const me = view.players[view.you];
        const my = this.myTurn(view);
        const usable = my ? usableTiles(view, view.you) : [];
        const card = me.card ? `<div class="hand">${terrainHex(me.card, 38)}<span>${TERRAINS[me.card].name}</span></div>` : '<div class="hand none">−</div>';
        const progress = my ? `<div class="progress" aria-label="建てた数">${Array.from({ length: MANDATORY }, (_, i) => `<i class="${i < view.built || view.mandatoryDone ? 'on' : ''}"></i>`).join('')}</div>` : '';
        // 同じ種類のタイルは1つのボタンにまとめ、使える回数を出す
        const groups = new Map();
        me.tiles.forEach(t => {
            const g = groups.get(t.type) ?? { total: 0, ready: 0 };
            g.total++;
            if (!t.fresh && !t.used) g.ready++;
            groups.set(t.type, g);
        });
        const tiles = [...groups].map(([type, g]) => {
            const can = usable.includes(type);
            const cls = [can ? 'can' : '', this.mode?.tile === type ? 'on' : '', g.ready ? '' : 'dim'].filter(Boolean).join(' ');
            return `<button class="tile ${cls}" data-tile="${type}">${locationHex(type, 24)}<span>${LOCATIONS[type].name}</span>${g.total > 1 ? `<small>×${g.ready}</small>` : ''}</button>`;
        }).join('') || '<span class="none">場所タイルなし</span>';
        // 待ったとヒントはローカル対戦だけ（オンラインのコントローラーはゲームの中身を持たない）
        const local = !this.controller?.isOnline;
        const canUndo = my && local && this.controller.canUndo();
        const endBtn = my ? `<button id="end-turn" class="btn primary"${view.mandatoryDone ? '' : ' disabled'}>番を終える</button>` : '';
        const hint = this.hinted(view);
        const hintBtn = my && local ? `<button type="button" id="hint" class="icon-btn" aria-label="ヒント" title="おすすめの手"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/></svg></button>` : '';
        $('#mine').innerHTML = `
            <div class="mine-top">${card}${progress}
                ${hintBtn}${local ? `<button id="undo" class="icon-btn" aria-label="1手戻す" title="1手戻す"${canUndo ? '' : ' disabled'}>${icon('undo')}</button>` : ''}${endBtn}</div>
            <div class="tiles">${tiles}</div>`;
        if (my && view.mandatoryDone && !usable.length) $('#end-turn')?.classList.add('ready');
        if (hint?.type === 'end') $('#end-turn')?.classList.add('suggested');
        if (hint?.type === 'tile') $(`#mine [data-tile="${hint.tile}"]`)?.classList.add('suggested');
    }

    // オンラインは、3軒建て終えて使える場所タイルもなければ、少し待って番を終える（ほかの人を待たせない）
    // ローカルは自動で終えない（終えるまでは、1手戻せる）
    scheduleAutoEnd(view) {
        this.cancelEnd?.();
        if (!this.controller?.isOnline || !this.myTurn(view) || !view.mandatoryDone || this.mode || usableTiles(view, view.you).length) return;
        const count = view.commandCount;
        // 盤の動きが終わってから番を終える
        this.cancelEnd = Motion.afterIdle(() => {
            const now = this.controller?.getView();
            if (now && this.myTurn(now) && now.commandCount === count && now.mandatoryDone && !usableTiles(now, now.you).length) this.send({ type: 'end' });
        }, AUTO_END_MS);
    }

    // ---- ダイアログ ----

    showCards() {
        const view = this.view;
        if (!view) return;
        const head = view.players.map((p, i) => `<th><span class="dot" style="--c:${PLAYER_COLORS[i]}"></span>${escapeHtml(p.name)}</th>`).join('');
        const row = (label, text, get) => `<tr><th>${label}<small>${text}</small></th>${view.scores.map(s => `<td>${get(s)}</td>`).join('')}</tr>`;
        const rows = view.cards.map((id, k) => row(KING_CARDS[id].name, KING_CARDS[id].text, s => s.cards[k])).join('')
            + row('城', `隣接する城1つにつき${CASTLE_POINTS}点`, s => s.castles)
            + `<tr class="sum"><th>計</th>${view.scores.map(s => `<td>${s.total}</td>`).join('')}</tr>`;
        $('#cards-body').innerHTML = `<table class="ktable"><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table>
            <p class="note">今の盤で数えた点です。</p>`;
        $('#cards-dialog').showModal();
    }

    showLog() {
        this.renderLog();
        $('#log').showModal();
        const list = $('#log-list');
        list.scrollTop = list.scrollHeight;
    }

    renderLog() {
        if (!this.view) return;
        $('#log-list').innerHTML = this.view.logs.map(text => `<li>${escapeHtml(text)}</li>`).join('');
    }

    showResult() {
        const view = this.controller?.getView();
        if (!view) return;
        const won = view.winners.includes(view.you);
        $('#result-title').textContent = won ? (view.winners.length > 1 ? '引き分け（勝ち）' : 'あなたの勝ち') : `${view.winners.map(i => view.players[i].name).join('・')}の勝ち`;
        const head = view.cards.map(id => `<th>${KING_CARDS[id].name}</th>`).join('');
        const order = view.players.map((_, i) => i).sort((a, b) => view.scores[b].total - view.scores[a].total);
        const rows = order.map(i => {
            const s = view.scores[i];
            const cls = [view.winners.includes(i) ? 'win' : '', i === view.you ? 'you' : ''].join(' ');
            return `<tr class="${cls}"><th><span class="dot" style="--c:${PLAYER_COLORS[i]}"></span>${escapeHtml(view.players[i].name)}</th>${s.cards.map(v => `<td>${v}</td>`).join('')}<td>${s.castles}</td><td class="total">${s.total}</td></tr>`;
        }).join('');
        $('#result-table').innerHTML = `<table><thead><tr><th></th>${head}<th>城</th><th>計</th></tr></thead><tbody>${rows}</tbody></table>`;
        $('#result').showModal();
    }

    toast(message) {
        const toast = $('#toast');
        toast.textContent = message;
        toast.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
    }
}
