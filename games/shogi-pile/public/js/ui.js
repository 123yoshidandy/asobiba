/**
 * 駒の山崩しの画面。盤は SVG で描き、指で駒を引く
 * 引いている間は、手元で同じ物理を刻みごとに動かして見せ、指を離したら道すじを controller.send() に送る
 */

import Shell, { $, escapeHtml } from './shell.js';
import { KINDS, MAX_PATH, MAX_TURNS } from './game.js';
import { BOARD, R, TICK_MS, LIMIT, startDrag, stepDrag, encodePath, decodePath, distance } from './physics.js';
import { CPU_OPTIONS } from './cpu-player.js';
import { music } from './music.js';
import { renderHelpPictures } from './help-pictures.js';
import { currentUser } from './netplay/user-stats.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#setup-rows'));

const ROWS = [
    { key: 'count', label: '人数', values: [2, 3, 4].map(n => ({ value: n, label: `${n}人` })), default: 2 },
    { key: 'mode', label: '相手', values: [{ value: 'cpu', label: 'CPU' }, { value: 'people', label: '人だけ' }], default: 'cpu' },
    { key: 'level', label: 'CPU', values: CPU_OPTIONS, default: 'normal' }
];
const SHAPE = '0,-20 14,-12 17,18 -17,18 -14,-12';
const MIN_PULL = 3;   // これより動かしていなければ、引かなかったことにする

const pieceSvg = (piece, extra = '') => `<g class="piece ${extra}" data-id="${piece.id}" transform="translate(${piece.x} ${piece.y})"><g transform="rotate(${piece.turn})"><polygon class="shadow" points="${SHAPE}" transform="translate(2 3)"/><polygon class="body" points="${SHAPE}"/><text y="7">${KINDS[piece.kind].name}</text></g></g>`;

export default class UI extends Shell {
    constructor() {
        super({
            id: 'shogi-pile',
            title: '駒の山崩し',
            rows: ROWS,
            Controller: LocalGameController,
            saves: { load: loadSavedGame, peek: peekSavedGame, clear: clearSavedGame },
            setup: (settings) => ({
                players: Array.from({ length: settings.count }, (_, i) => {
                    if (settings.mode === 'people') return { name: `プレイヤー${i + 1}`, isCPU: false };
                    return i ? { name: `CPU${i}`, isCPU: true } : { name: currentUser() || 'あなた', isCPU: false };
                }),
                options: {},
                level: settings.level
            }),
            lobby: {
                minPlayers: 2,
                maxPlayers: 4,
                // 前の人の引きの動きを見せてから、次の CPU の手を出す
                cpuStepDelayMs: (next, last) => 700 + (last?.view?.last?.path.length ?? 0) / 2 * TICK_MS,
                settings: [{ key: 'cpuLevel', label: 'CPU の強さ', options: CPU_OPTIONS }]
            }
        });
        const art = [['gin', 30, 62, -30], ['kyo', 82, 58, 25], ['ou', 55, 40, 4]].map(([kind, x, y, turn], id) => pieceSvg({ id, kind, x, y, turn })).join('');
        $('#title-art').innerHTML = `<svg viewBox="0 0 110 90" width="160" height="130" aria-hidden="true">${art}</svg>`;
        renderHelpPictures($('#help'), pieceSvg);
        this.bindDrag();
    }

    began() {
        // オンラインの再戦は stopped() を通らないので、前の対局の引き・演出のタイマーをここでも止める
        this.stopDrag();
        this.stopAnimation();
        this.sentLogs = -1;
    }

    stopped() {
        this.stopDrag();
        this.stopAnimation();
    }

    canAct() {
        const view = this.view;
        return !!view && view.phase !== 'end' && !this.anim && view.you !== null && view.turn === view.you;
    }

    // ---- 指で引く ----

    point(event) {
        const svg = $('#board');
        const matrix = svg.getScreenCTM().inverse();
        return { x: matrix.a * event.clientX + matrix.c * event.clientY + matrix.e, y: matrix.b * event.clientX + matrix.d * event.clientY + matrix.f };
    }

    bindDrag() {
        const table = $('#table');
        table.addEventListener('pointerdown', (event) => {
            if (!event.target.closest('#board') || !this.canAct() || this.drag || this.controller.awaitingResponse) return;
            const at = this.point(event);
            const piece = this.view.pieces.filter(p => !p.out && distance(p.x, p.y, at.x, at.y) <= R).sort((a, b) => b.z - a.z)[0];
            if (!piece) return;
            event.preventDefault();
            table.setPointerCapture(event.pointerId);
            this.hint = null;
            this.render();
            this.drag = { pointer: event.pointerId, from: at, at, piece, sim: startDrag(this.view.pieces, piece.id), points: [] };
            this.drag.timer = setInterval(() => this.tick(), TICK_MS);
            music.play('select');
        });
        table.addEventListener('pointermove', (event) => {
            if (this.drag?.pointer === event.pointerId) this.drag.at = this.point(event);
        });
        table.addEventListener('pointerup', (event) => {
            if (this.drag?.pointer !== event.pointerId) return;
            this.drag.at = this.point(event);
            this.tick();
            this.release();
        });
        table.addEventListener('pointercancel', (event) => {
            if (this.drag?.pointer !== event.pointerId) return;
            this.stopDrag();
            this.render();
        });
    }

    tick() {
        const { drag } = this;
        if (!drag) return;
        const target = [drag.piece.x + drag.at.x - drag.from.x, drag.piece.y + drag.at.y - drag.from.y]
            .map(v => Math.round(Math.min(BOARD + 80, Math.max(-80, v))));
        // まだ指が動いていないうちは、道すじに数えない
        if (!drag.points.length && distance(target[0], target[1], drag.piece.x, drag.piece.y) < 1) return;
        drag.points.push(target);
        const status = stepDrag(drag.sim, ...target);
        this.paint(drag.sim);
        if (status !== 'moving' || drag.points.length >= MAX_PATH) this.release();
    }

    release() {
        const { drag } = this;
        if (!drag) return;
        this.stopDrag();
        const { held, status } = drag.sim;
        if (status === 'moving' && distance(held.x, held.y, drag.piece.x, drag.piece.y) < MIN_PULL) return this.render();
        this.sentLogs = this.view.logCount;
        if (this.controller.send({ type: 'drag', piece: drag.piece.id, path: encodePath(drag.points) }) === false) this.render();
        return undefined;
    }

    stopDrag() {
        clearInterval(this.drag?.timer);
        this.drag = null;
    }

    // 動いている駒と、ゆれ（ほかの駒の引き始めからのずれ）を描く
    paint(sim) {
        const svg = $('#board');
        if (!svg) return;
        const ghosts = [];
        for (const piece of sim.pieces) {
            const el = svg.querySelector(`.piece[data-id="${piece.id}"]`);
            if (!el) continue;
            el.setAttribute('transform', `translate(${piece.x} ${piece.y})`);
            if (piece === sim.held) {
                el.classList.add('held');
                continue;
            }
            const [x, y] = sim.start.get(piece.id);
            const moved = distance(piece.x, piece.y, x, y);
            el.classList.toggle('shaken', moved > LIMIT);
            if (moved > 0.5) ghosts.push(`<circle cx="${x}" cy="${y}" r="${R}" class="ghost ${moved > LIMIT ? 'over' : ''}"/>`);
        }
        svg.querySelector('#ghosts').innerHTML = ghosts.join('');
        this.meter(sim.max);
    }

    meter(max) {
        const bar = $('#meter');
        if (!bar) return;
        const rate = Math.min(1, max / LIMIT);
        bar.style.width = `${Math.round(rate * 100)}%`;
        bar.classList.toggle('over', max > LIMIT);
    }

    // ---- ほかの人・CPU の引きを見せる ----

    animate(view) {
        const { last } = view;
        this.stopAnimation();
        const before = view.pieces.map((p, i) => ({ ...p, x: last.before[i][0], y: last.before[i][1], out: last.before[i][2] }));
        const sim = startDrag(before, last.piece);
        const points = decodePath(last.path);
        this.anim = { i: 0 };
        this.drawBoard(before);
        this.anim.timer = setInterval(() => {
            const point = points[this.anim.i++];
            if (point && stepDrag(sim, ...point) === 'moving') return this.paint(sim);
            this.paint(sim);
            clearInterval(this.anim.timer);
            this.anim.timer = setTimeout(() => {
                this.anim = null;
                this.render();
                if (this.view.phase === 'end') this.showResult();
            }, 350);
            return undefined;
        }, TICK_MS);
    }

    stopAnimation() {
        clearInterval(this.anim?.timer);
        clearTimeout(this.anim?.timer);
        this.anim = null;
    }

    showResult() {
        if (!this.anim) super.showResult();
    }

    onError(message) {
        super.onError(message);
        this.render();
    }

    effects(before, view) {
        if (before === view || before.logCount === view.logCount || !view.last) return;
        const mine = this.sentLogs === before.logCount;
        this.sentLogs = -1;
        this.stopDrag();
        if (!mine) {
            this.animate(view);
            this.render();
        }
        const { status } = view.last;
        const delay = mine ? 0 : view.last.path.length / 2 * TICK_MS / 1000;
        music.play(status === 'taken' ? 'gain' : status === 'fail' ? 'error' : 'place', { delay });
        if (view.phase === 'end') music.play(view.winner === 'draw' ? 'notify' : view.hotseat || view.winner === view.you ? 'win' : 'lose', { delay: delay + 0.4 });
    }

    showHint() {
        if (!this.canAct() || this.controller.isOnline || this.drag) return;
        const command = this.controller.hint();
        if (!command) return;
        music.play('select');
        this.hint = { at: this.view.logCount, command };
        this.render();
    }

    // ---- 描く ----

    nameOf(seat) {
        return seat === this.view.you && !this.view.hotseat ? 'あなた' : this.view.players[seat].name;
    }

    lastText() {
        const { last, pieces } = this.view;
        if (!last) return '崩さずに、盤の外へ引き出します';
        const name = this.nameOf(last.seat);
        if (last.status === 'taken') return `${name}が${KINDS[pieces[last.piece].kind].name}を取りました`;
        return last.status === 'fail' ? `${name}の番で、山が崩れました` : `${name}が指を離しました`;
    }

    guide() {
        const view = this.view;
        if (view.phase === 'end') return this.resultText(view).title;
        if (!this.canAct()) return view.you === null ? `${this.nameOf(view.turn)}の番` : '相手の番です';
        if (this.hint) return 'おすすめ：矢印の向きへ、ゆっくり引く';
        const who = view.hotseat ? `${this.nameOf(view.turn)}の番：` : 'あなたの番：';
        return `${who}指でそっと引きます`;
    }

    drawBoard(pieces) {
        const list = pieces.filter(p => !p.out).sort((a, b) => a.z - b.z).map((p) => pieceSvg(p, this.hint?.command.piece === p.id ? 'recommended' : '')).join('');
        let arrow = '';
        if (this.hint) {
            const piece = pieces[this.hint.command.piece];
            const [x, y] = decodePath(this.hint.command.path).at(-1);
            arrow = `<line class="arrow" x1="${piece.x}" y1="${piece.y}" x2="${x}" y2="${y}"/><circle class="arrow-end" cx="${x}" cy="${y}" r="6"/>`;
        }
        $('#board-box').innerHTML = `<svg id="board" viewBox="-20 -20 ${BOARD + 40} ${BOARD + 40}" role="img" aria-label="駒の山"><rect class="wood" x="0" y="0" width="${BOARD}" height="${BOARD}" rx="6"/><g id="ghosts"></g>${list}${arrow}</svg>`;
    }

    render() {
        const view = this.view;
        if (!view || this.drag) return;
        const left = view.pieces.filter(p => !p.out).length;
        $('#mode-info').textContent = view.phase === 'end' ? '終了' : `残り${left}枚`;
        const scores = view.players.map(p => `<li class="${p.id === view.turn && view.phase !== 'end' ? 'now' : ''}"><span class="ellipsis">${escapeHtml(this.nameOf(p.id))}</span><b>${view.scores[p.id]}点</b></li>`).join('');
        if (!$('#board-box')) $('#table').innerHTML = '<ul class="scores"></ul><div id="board-box" class="board-box"></div>';
        $('#table .scores').innerHTML = scores;
        $('#message').innerHTML = `<div class="last">${escapeHtml(this.lastText())}</div><div>${escapeHtml(this.guide())}</div>`;
        $('#actions').innerHTML = view.phase === 'end' && !this.anim ? this.endActions()
            : '<span class="act-label">ゆれ</span><span class="meter"><i id="meter"></i></span><span class="act-label">崩れ</span>';
        $('#hint').hidden = Boolean(this.controller.isOnline);
        $('#hint').disabled = !this.canAct();
        if (this.anim) return;
        this.drawBoard(view.pieces);
        // 直前に崩れた駒は、元の位置の点線と赤い縁で示す
        if (view.last?.status === 'fail') {
            const svg = $('#board');
            const ids = view.last.shaken;
            ids.forEach(id => svg.querySelector(`.piece[data-id="${id}"]`)?.classList.add('shaken'));
            svg.querySelector('#ghosts').innerHTML = ids.map(id => `<circle cx="${view.last.before[id][0]}" cy="${view.last.before[id][1]}" r="${R}" class="ghost over"/>`).join('');
            this.meter(LIMIT + 1);
        }
    }

    outcome(view) {
        if (view.winner === 'draw') return 'draw';
        return view.winner === view.you ? 'win' : 'loss';
    }

    resultText(view) {
        const points = view.players.map(p => `${p.name} ${view.scores[p.id]}点`).join('・');
        const limited = view.turns >= MAX_TURNS && view.pieces.some(p => !p.out);
        const note = limited ? `${MAX_TURNS}番で終了。${points}` : points;
        if (view.winner === 'draw') return { title: '引き分け', note };
        const mine = !view.hotseat && view.you !== null;
        return { title: mine && view.winner === view.you ? 'あなたの勝ち！' : `${view.players[view.winner].name}の勝ち`, note };
    }
}
