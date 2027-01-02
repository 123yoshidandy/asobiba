/**
 * 八郷合戦の画面
 * - 札を選ぶ → 地図の郷を押して駒を置く → 札の効果があれば地図で指定する → 「決定」
 * - 決めるまでは下書きで、盤の写しに当てて見せる（「やり直す」で戻せる）
 * - 決算が起きたら、郷ごとの点の表を出して、閉じるまで CPU を止める
 */
import BaseUI, { $, escapeHtml } from './base-ui.js';
import { turnText, MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { CARDS, REGIONS, cloneBoard, playCard, applyMove, centersOf, soleLeader } from './rules.js';
import { normalizeLevel } from './cpu-player.js';
import { local } from './game-controller.js';
import { mapSvg, COLORS } from './board.js';
import { titleArt, helpPicture } from './art.js';
import { music } from './music.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const regionNames = REGIONS.map(r => r.name);

const eventText = (e, names) => {
    if (e.type === 'turn') return turnText(e, names, regionNames);
    if (e.type === 'score') return `${e.period}回目の決算：${e.gains.map((g, i) => `${names[i]}＋${g}`).join('・')}`;
    return '';
};

export default class UI extends BaseUI {
    constructor() {
        super({
            title: '八郷合戦',
            local,
            keys: [['mode', 'mode'], ['count', 'count', Number], ['level', 'level']],
            normalize: (s) => ({
                mode: s?.mode === 'two' ? 'two' : 'cpu',
                count: Number.isInteger(s?.count) && s.count >= MIN_PLAYERS && s.count <= MAX_PLAYERS ? s.count : 3,
                level: normalizeLevel(s?.level)
            }),
            players: (s, me) => s.mode === 'two'
                ? [{ name: 'プレイヤー1' }, { name: 'プレイヤー2' }]
                : Array.from({ length: s.count }, (_, i) => (i === 0 ? { name: me } : { name: s.count > 2 ? `CPU${i}` : 'CPU', isCPU: true })),
            options: () => ({}),
            eventText,
            lobby: { cpuStepDelayMs: 1100, minPlayers: MIN_PLAYERS, maxPlayers: MAX_PLAYERS, settings: [cpuLevelSetting()] }
        });
        $('title-art').innerHTML = titleArt();
        $('help-pic').innerHTML = helpPicture();

        $('map').addEventListener('click', e => {
            const g = e.target.closest('[data-region]');
            if (g) this.tapRegion(Number(g.dataset.region));
        });
        $('market').addEventListener('click', e => {
            const b = e.target.closest('button[data-card]');
            if (b) this.pickCard(Number(b.dataset.card));
        });
        $('chooser').addEventListener('click', e => {
            const b = e.target.closest('button[data-seat]');
            if (b) this.pickSeat(Number(b.dataset.seat));
        });
        $('redo').addEventListener('click', () => {
            this.draft = null;
            this.renderTurn();
        });
        $('ok').addEventListener('click', () => this.confirm());
        $('score-dialog').addEventListener('close', () => this.settle());
    }

    renderSettings() {
        super.renderSettings();
        $('count').classList.toggle('off', this.settings.mode === 'two');
    }

    resetBoard() {
        this.draft = null;
        this.sent = false;
        this.changed = new Set();
    }

    get myTurn() {
        return super.myTurn && !this.sent && !$('score-dialog').open;
    }

    // ---- 下書き ----

    pickCard(index) {
        if (!this.myTurn || this.view.market[index].by !== null) return;
        this.draft = { card: index, place: [], moves: [], region: null, seat: null, from: null, who: null, placing: true };
        if (!this.view.board.reserve[this.view.seat]) this.draft.placing = false;
        music.play('select');
        this.renderTurn();
    }

    get card() {
        return this.draft ? CARDS[this.view.market[this.draft.card].id] : null;
    }

    get sendMax() {
        return Math.min(this.card.send, this.view.board.reserve[this.view.seat]);
    }

    effectOf(d) {
        const effect = this.card.effect;
        if (effect === 'move' || effect === 'push') return { moves: d.moves };
        if (d.region === null) return {};
        if (effect === 'recall') return d.seat === null ? {} : { region: d.region, seat: d.seat };
        return { region: d.region };
    }

    // 下書きを当てた盤
    preview() {
        const v = this.view;
        const board = cloneBoard(v.board);
        if (this.draft) playCard(board, v.seat, v.market[this.draft.card].id, this.draft.place, this.effectOf(this.draft));
        return board;
    }

    refuse(message) {
        music.play('error');
        this.toast(message);
    }

    tapRegion(r) {
        if (!this.myTurn) return;
        const d = this.draft;
        if (!d) return this.refuse('先に札を選んでください');
        const me = this.view.seat;
        const board = this.preview();
        if (d.placing) {
            if (!centersOf([...d.place, r]).length) return this.refuse('1つの郷とそのとなりの中に送ります');
            d.place.push(r);
            music.play('place');
            if (d.place.length >= this.sendMax) d.placing = false;
            return this.renderTurn();
        }
        const card = this.card;
        if (card.effect === 'move' || card.effect === 'push') {
            const push = card.effect === 'push';
            if (d.from === r) {
                d.from = d.who = null;
                return this.renderTurn();
            }
            if (d.from !== null && REGIONS[d.from].near.includes(r)) {
                if (push && d.who === null) return this.refuse('どの相手の駒か選んでください');
                const move = push ? [d.from, r, d.who] : [d.from, r];
                const error = applyMove(board, me, move, push);
                if (error) return this.refuse(error);
                d.moves.push(move);
                d.from = d.who = null;
                music.play('place');
                return this.renderTurn();
            }
            if (d.moves.length >= card.times) return this.refuse('移せるのはここまでです');
            const rivals = this.rivalsIn(board, r);
            if (board.counts[r][me] <= 0) return this.refuse('自分の駒がある郷を選んでください');
            if (push && !rivals.length) return this.refuse('そこに相手の駒はありません');
            d.from = r;
            d.who = push && rivals.length === 1 ? rivals[0] : null;
            return this.renderTurn();
        }
        if (card.effect === 'recall') {
            const before = this.view.board;
            const after = cloneBoard(before);
            playCard(after, me, 'recall', d.place, {});
            const rivals = this.rivalsIn(after, r);
            if (after.counts[r][me] <= 0 || !rivals.length) return this.refuse('自分と相手の駒がある郷を選んでください');
            d.region = r;
            d.seat = rivals.length === 1 ? rivals[0] : null;
            return this.renderTurn();
        }
        if (card.effect === 'tax') {
            if (!soleLeader(board, r, me)) return this.refuse('単独で首位の郷を選んでください');
        }
        if (card.effect) {
            d.region = r;
            music.play('select');
            this.renderTurn();
        }
    }

    rivalsIn(board, r) {
        return board.counts[r].flatMap((n, seat) => (n > 0 && seat !== this.view.seat ? [seat] : []));
    }

    pickSeat(seat) {
        const d = this.draft;
        if (!d || !this.myTurn) return;
        if (this.card.effect === 'push') d.who = seat;
        else d.seat = seat;
        this.renderTurn();
    }

    confirm() {
        const d = this.draft;
        if (!this.myTurn || !d) return;
        // 駒を置き終える前の「決定」は、効果の指定に進む
        if (d.placing && this.card.effect) {
            d.placing = false;
            return this.renderTurn();
        }
        const command = { type: 'turn', card: d.card, place: d.place, effect: this.effectOf(d) };
        this.sent = true;
        this.draft = null;
        this.controller.send(command);
    }

    showHint(command) {
        const effect = command.effect ?? {};
        this.draft = {
            card: command.card, place: [...command.place], moves: [...(effect.moves ?? [])],
            region: effect.region ?? null, seat: effect.seat ?? null, from: null, who: null, placing: false
        };
        this.toast('おすすめの手を地図に置きました。よければ「決定」');
        this.renderTurn();
    }

    // ---- 描く ----

    render(fresh) {
        // 返事がないまま時間切れで届き直したとき（新しい出来事がない）も解く
        if (!this.controller?.awaitingResponse) this.sent = false;
        if (fresh.length) {
            this.sent = false;
            this.draft = null;
            this.changed = new Set();
            for (const e of fresh.filter(f => f.type === 'turn')) {
                for (const r of e.place) this.changed.add(r);
                for (const [from, to] of e.effect.moves ?? []) this.changed.add(from).add(to);
                if (e.effect.region !== undefined) this.changed.add(e.effect.region);
            }
            const last = fresh.findLast(e => e.type === 'turn');
            if (last) {
                music.play('place');
                if (last.seat !== this.view.seat) this.toast(turnText(last, this.view.players.map((_, i) => this.nameOf(i)), regionNames));
            }
            const score = fresh.findLast(e => e.type === 'score');
            if (score) this.showScore(score);
        }
        this.renderTurn();
    }

    showScore(e) {
        if (!this.controller?.isOnline) this.controller?.pause?.();
        const head = this.view.players.map((_, i) => `<th scope="col"><i class="chip" style="background:${COLORS[i]}"></i><span class="nm">${escapeHtml(this.nameOf(i))}</span></th>`).join('');
        const rows = e.regions.map((points, r) => `<tr><th scope="row">${REGIONS[r].name}</th>${points.map(p => `<td>${p || '-'}</td>`).join('')}</tr>`).join('');
        $('score-title').textContent = `${e.period}回目の決算`;
        $('score-table').innerHTML = `<table class="board"><thead><tr><th scope="col">郷</th>${head}</tr></thead><tbody>${rows}<tr class="sum"><th scope="row">今回</th>${e.gains.map(g => `<td>＋${g}</td>`).join('')}</tr><tr class="sum"><th scope="row">合計</th>${e.totals.map(g => `<td>${g}</td>`).join('')}</tr></tbody></table>`;
        music.play('gain');
        if (!$('score-dialog').open) $('score-dialog').showModal();
    }

    // 決算の表を閉じたら、結果を出すか CPU を進める
    settle() {
        if (!this.view || !this.controller) return;
        this.refresh([]);
        if (!this.controller.isOnline) this.controller.resume?.();
    }

    finishGame() {
        // 決算の表を開いたまま画面を閉じても、成績は残す
        if ($('score-dialog').open) this.recordLocalResult();
        else super.finishGame();
    }

    renderTurn() {
        const v = this.view;
        const board = this.preview();
        const d = this.draft;
        const mine = this.myTurn;
        const card = this.card;
        const marks = {};
        for (const r of this.changed) marks[r] = 'changed';
        if (d && mine) {
            for (let r = 0; r < REGIONS.length; r++) {
                if (d.placing) marks[r] = centersOf([...d.place, r]).length ? '' : 'dim';
                else if (d.from !== null) marks[r] = r === d.from ? 'picked' : REGIONS[d.from].near.includes(r) ? '' : 'dim';
                else if (d.region === r) marks[r] = 'picked';
            }
        }
        $('map').innerHTML = mapSvg({ ...board, marks });

        const n = v.players.length;
        $('scoreboard').innerHTML = v.players.map((_, i) => `<div class="score${!v.over && v.current === i ? ' active' : ''}"><i style="background:${COLORS[i]}"></i><span class="nm">${v.order.indexOf(i) + 1}.${escapeHtml(this.nameOf(i))}</span><small>手元${board.reserve[i]}</small><b>${board.scores[i]}点</b></div>`).join('');
        const toScore = v.perPeriod - 1 - ((v.round - 1) % v.perPeriod);
        $('round').textContent = `${v.round}/${v.rounds}回`;
        $('period').textContent = toScore ? `決算まであと${toScore}回` : 'この回の終わりに決算';

        $('market').classList.toggle('many', n > 2);
        $('market').innerHTML = v.market.map((m, i) => {
            const c = CARDS[m.id];
            const taken = m.by !== null;
            const chosen = d?.card === i;
            return `<button type="button" class="card${chosen ? ' chosen' : ''}${taken ? ' taken' : ''}" data-card="${i}"${taken || !mine ? ' disabled' : ''}><b>${c.name}</b><span class="send">駒${c.send}</span><small>${taken ? `<i class="chip" style="background:${COLORS[m.by]}"></i>取られた` : c.text}</small></button>`;
        }).join('');

        const rivals = d && !d.placing && card.effect === 'push' && d.from !== null && d.who === null ? this.rivalsIn(board, d.from)
            : d && card.effect === 'recall' && d.region !== null && d.seat === null ? this.rivalsIn(board, d.region) : [];
        $('chooser').hidden = !rivals.length;
        $('chooser').innerHTML = rivals.map(i => `<button type="button" class="btn ghost" data-seat="${i}"><i class="chip" style="background:${COLORS[i]}"></i>${escapeHtml(this.nameOf(i))}</button>`).join('');

        $('status').textContent = this.statusText(mine);
        $('redo').style.visibility = $('ok').style.visibility = v.seat === null ? 'hidden' : ''; // 観戦者には出さない
        $('redo').disabled = !d || !mine;
        $('ok').disabled = !d || !mine;
        $('ok').textContent = d?.placing && card.effect ? '効果へ' : '決定';
        $('hint').disabled = !mine;
    }

    statusText(mine) {
        const v = this.view;
        if (v.over) return this.resultTitle();
        if (!mine) return `${this.nameOf(v.current ?? 0)}の番です`;
        const d = this.draft;
        if (!d) return `${this.nameOf(v.seat)}の番：札を選ぶ`;
        const card = this.card;
        if (d.placing) return `郷を押して駒を送る（あと${this.sendMax - d.place.length}）`;
        if ((card.effect === 'move' || card.effect === 'push') && d.from === null && d.moves.length >= card.times) return 'よければ「決定」';
        if (card.effect === 'move') return d.from === null ? `動かす自分の駒の郷（あと${card.times - d.moves.length}回）` : 'となりの移し先を押す';
        if (card.effect === 'push') return d.from === null ? `追い立てる郷（あと${card.times - d.moves.length}回）` : d.who === null ? 'どの相手の駒か選ぶ' : 'となりの移し先を押す';
        if (card.effect === 'recall') return d.region === null ? '自分と相手がいる郷を押す' : d.seat === null ? 'どの相手か選ぶ' : 'よければ「決定」';
        if (card.effect && d.region === null) return { flag: '旗を立てる郷を押す', fair: '市を開く郷を押す', tax: '単独首位の郷を押す' }[card.effect];
        return 'よければ「決定」';
    }

    resultBoard() {
        return `<table class="board"><tbody>${this.view.players.map((_, i) => `<tr><th scope="row"><i class="chip" style="background:${COLORS[i]}"></i>${escapeHtml(this.nameOf(i))}</th><td>${this.view.board.scores[i]}点</td><td>盤の駒 ${this.view.board.counts.reduce((sum, c) => sum + c[i], 0)}</td></tr>`).join('')}</tbody></table>`;
    }

    resultTitle() {
        const w = this.view.winners ?? [];
        if (w.length === this.view.players.length) return '引き分け';
        return `${w.map(i => this.nameOf(i)).join('と')}の勝ち`;
    }
}
