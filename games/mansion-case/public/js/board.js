/**
 * 盤と推理の表の描き方（画面の流れは ui.js）
 * 上から、遊ぶ人・部屋の見取り図・自分の手札・これまでの出来事、の順に描く
 */

import { CARD_NAMES, ROOMS, ROOM_BASE, KINDS, cardsOfKind, cardArt } from './cards.js';
import { knowledge, holder } from './deduce.js';
import { CPU_LEVELS, CPU_LEVEL_LABELS } from './cpu-levels.js';

const esc = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export const titleArt = () => [0, 6, 15].map(card => `<span class="title-card">${cardArt(card)}</span>`).join('') + '<span class="title-gem">？</span>';

export const coverKey = (view) => `${view.turnNo}:${view.phase}:${view.you}`;
export const needsCover = (view, seen) => Boolean(view.hotseat && view.myTurn && seen !== coverKey(view));

const nameOf = (view, seat) => (seat === view.you && !view.hotseat ? 'あなた' : view.players[seat].name);

// CPU の強さの選び方（値は id、表示は日本語）
export const levelChoices = () => CPU_LEVELS.map(value => ({ value, label: CPU_LEVEL_LABELS[value] }));

// 帯は狭いので、2行で出す（style.css の .mode-info）
export function info(view) {
    if (view.phase === 'end') return '事件終了';
    return `${view.turnNo}手目\n${nameOf(view, view.turn)}の番`;
}

export function eventText(view, e, covered = false) {
    const names = `${CARD_NAMES[e.suspect]}・${CARD_NAMES[e.tool]}`;
    if (e.t === 'accuse') return `${nameOf(view, e.seat)}の答え：${names}・${ROOMS[e.room]}　${e.ok ? '正解！' : '外れ'}`;
    const lines = [`${nameOf(view, e.seat)}が${ROOMS[e.room]}で尋ねた：${names}`];
    if (e.passed.length) lines.push(`持っていない：${e.passed.map(s => nameOf(view, s)).join('・')}`);
    if (e.shower === null) lines.push('だれも持っていない');
    else if (e.card !== null && !covered) lines.push(`${nameOf(view, e.shower)}が「${CARD_NAMES[e.card]}」を見せた`);
    else lines.push(`${nameOf(view, e.shower)}が1枚見せ${view.phase === 'show' && e === view.events.at(-1) ? 'ます' : 'た'}`);
    return lines.join('／');
}

export const history = (view, covered) => view.events.map(e => `<li>${esc(eventText(view, e, covered))}</li>`).join('') || '<li>まだ何もありません</li>';

function people({ view }) {
    return `<ul class="people">${view.players.map(p => {
        const notes = [`札${p.count}`, ROOMS[p.room]];
        if (p.out) notes.push('見せるだけ');
        const cls = [p.id === view.you && !view.hotseat ? 'mine' : '', view.phase !== 'end' && view.actors.includes(p.id) ? 'speaking' : '', p.out ? 'gone' : ''].join(' ');
        return `<li class="person ${cls}"><span class="p-name"><b class="token">${p.id + 1}</b>${esc(nameOf(view, p.id))}</span><span class="p-note">${notes.join('・')}</span></li>`;
    }).join('')}</ul>`;
}

function map({ view, can, sel, hint, covered }) {
    const moves = can && !covered && view.phase === 'turn' ? view.moves : [];
    return `<div class="map" role="group" aria-label="部屋の見取り図">${ROOMS.map((room, i) => {
        const here = view.players.filter(p => p.room === i);
        const picked = moves.includes(i) && sel.room === i;
        const cls = [moves.includes(i) ? 'open' : '', picked ? 'picked' : '', hint?.type === 'ask' && hint.room === i ? 'recommended' : ''].join(' ');
        const label = `${room}${moves.includes(i) ? '、移れます' : ''}${picked ? '、選択中' : ''}${here.length ? `、${here.map(p => `${p.id + 1}番`).join('と')}がいます` : ''}`;
        return `<button type="button" class="room ${cls}" data-tap="room" data-room="${i}" aria-label="${label}" ${moves.includes(i) ? '' : 'disabled'}>
            ${cardArt(ROOM_BASE + i)}<span class="room-name">${picked ? '✓' : ''}${room}</span><span class="tokens">${here.map(p => `<b class="token">${p.id + 1}</b>`).join('')}</span></button>`;
    }).join('')}</div>`;
}

const chip = (card, extra = '', note = '') => `<li class="chip ${extra}">${cardArt(card)}<span>${CARD_NAMES[card]}</span>${note}</li>`;

function hand({ view, covered }) {
    if (view.phase === 'end') {
        return `<div class="solution"><span>答え</span><ul class="hand">${view.solution.map(card => chip(card)).join('')}</ul></div>`;
    }
    if (view.you === null || covered) return '';
    return `<ul class="hand" aria-label="自分の手札">${view.hand.map(card => chip(card, view.showable.includes(card) ? 'showable' : '')).join('')}</ul>`;
}

export function renderTable(ctx) {
    const { view, covered } = ctx;
    if (covered) {
        return `${people(ctx)}<div class="cover"><p><b>${esc(view.players[view.you].name)}</b>さんに渡してください</p>
            <p class="muted">ほかの人に画面を見せないでください</p><button type="button" class="btn primary" data-tap="seen">渡した・見る</button></div>`;
    }
    return `${people(ctx)}${map(ctx)}${hand(ctx)}<ol class="talk" aria-label="履歴">${history(view, covered)}</ol>`;
}

export function renderActions({ view, sel, hint }) {
    if (view.phase === 'show') {
        return view.showable.map(card => `<button type="button" class="btn primary ${hint?.card === card ? 'recommended' : ''}" data-cmd='{"type":"show","card":${card}}'>${CARD_NAMES[card]}を見せる</button>`).join('');
    }
    const accuse = `<button type="button" class="btn secondary ${hint?.type === 'accuse' ? 'recommended' : ''}" data-open="accuse">答える</button>`;
    if (view.phase === 'after') return `${accuse}<button type="button" class="btn primary ${hint?.type === 'end' ? 'recommended' : ''}" data-cmd='{"type":"end"}'>番を終える</button>`;
    return `${accuse}<button type="button" class="btn primary ${hint?.type === 'ask' && sel.room !== undefined ? 'recommended' : ''}" data-open="ask" ${sel.room === undefined ? 'disabled' : ''}>尋ねる</button>`;
}

export function message({ view, can, sel, covered }) {
    if (view.phase === 'end') return view.winner === null ? 'だれも当てられませんでした' : `${nameOf(view, view.winner)}が事件を解きました`;
    if (covered) return '端末を渡してください';
    if (!can) {
        if (view.you !== null && view.players[view.you].out && view.phase !== 'show') return '答えは外れました。札を見せる役で参加します';
        return view.phase === 'show' ? `${nameOf(view, view.actors[0])}が見せる札を選んでいます` : `${nameOf(view, view.turn)}の番です`;
    }
    if (view.phase === 'show') return `${nameOf(view, view.events.at(-1).seat)}に見せる札を選んでください`;
    if (view.phase === 'after') {
        const last = view.events.at(-1);
        if (last?.card !== null && last?.card !== undefined) return `${nameOf(view, last.shower)}が「${CARD_NAMES[last.card]}」を見せました`;
        return 'だれも持っていませんでした';
    }
    return sel.room === undefined ? '移る部屋を、見取り図から選んでください' : `${ROOMS[sel.room]}へ移って尋ねます`;
}

export function hintText(command) {
    if (command.type === 'ask') return `${ROOMS[command.room]}で ${CARD_NAMES[command.suspect]}・${CARD_NAMES[command.tool]}`;
    if (command.type === 'accuse') return `答える：${CARD_NAMES[command.suspect]}・${CARD_NAMES[command.tool]}・${ROOMS[command.room]}`;
    if (command.type === 'show') return `${CARD_NAMES[command.card]}を見せる`;
    return '番を終える';
}

// 尋ねる・答えるときに選ぶ一覧
export function pickGroups(mode, draft) {
    return KINDS.filter(kind => mode === 'accuse' || kind.id !== 'room').map((kind, k) => `<fieldset class="pick-group"><legend>${kind.label}</legend>
        <div class="pick-grid" role="radiogroup" aria-label="${kind.label}">${cardsOfKind(k).map(card => {
        const value = k === 2 ? card - ROOM_BASE : card;
        const on = draft[kind.id] === value;
        return `<button type="button" role="radio" aria-checked="${on}" class="pick-card ${on ? 'on' : ''}" data-kind="${kind.id}" data-value="${value}">${cardArt(card)}<span>${on ? '✓' : ''}${CARD_NAMES[card]}</span></button>`;
    }).join('')}</div></fieldset>`).join('');
}

const MARK_LABELS = { '': '空き', x: 'ない', o: 'ある', q: 'たぶん' };
export const MARK_CYCLE = ['', 'x', 'o', 'q'];
const MARK_TEXT = { '': '', x: '×', o: '○', q: '？' };

// 推理の表。列は遊ぶ人と「答え」。分かったことは自動で印が付き（●・✕）、空きのマスには自分で印を付けられる
export function sheet(view, marks, covered) {
    const state = knowledge(covered ? { ...view, you: null, hand: [], events: [] } : view, 'facts');
    const head = `<tr><th scope="col">札</th>${view.players.map(p => `<th scope="col" title="${esc(p.name)}"><b class="token">${p.id + 1}</b><small>${esc(nameOf(view, p.id).slice(0, 3))}</small></th>`).join('')}<th scope="col">答え</th></tr>`;
    const cell = (card, loc) => {
        const who = loc === state.env ? '答え' : nameOf(view, loc);
        const nobody = loc === state.env && !state.can[card].slice(0, state.n).some(Boolean);
        let auto = null;
        if (!state.can[card][loc]) auto = ['✕', 'ない'];
        else if (holder(state, card) === loc || nobody) auto = ['●', 'ある'];
        if (auto) return `<td class="auto ${auto[0] === '●' ? 'has' : ''}" aria-label="${esc(who)}、${CARD_NAMES[card]}：${auto[1]}">${auto[0]}</td>`;
        const mark = marks[`${card}:${loc}`] ?? '';
        return `<td><button type="button" data-card="${card}" data-loc="${loc}" aria-label="${esc(who)}、${CARD_NAMES[card]}の印：${MARK_LABELS[mark]}">${MARK_TEXT[mark]}</button></td>`;
    };
    const body = KINDS.map((kind, k) => `<tr class="kind"><th colspan="${state.n + 2}">${kind.label}</th></tr>${cardsOfKind(k).map(card => `<tr><th scope="row">${CARD_NAMES[card]}</th>${Array.from({ length: state.n + 1 }, (_, loc) => cell(card, loc)).join('')}</tr>`).join('')}`).join('');
    return `<thead>${head}</thead><tbody>${body}</tbody>`;
}

export function sound(before, view) {
    const added = view.events.slice(before.events.length);
    if (added.some(e => e.t === 'accuse')) return added.some(e => e.t === 'accuse' && e.ok) ? 'gain' : 'capture';
    if (added.some(e => e.t === 'ask')) return 'place';
    if (before.phase === 'show' && view.phase !== 'show') return 'draw';
    return null;
}

export function resultRows(view) {
    const won = (p) => view.winners.includes(p.id);
    // 勝った人を先頭に。席の番号は、順位に見えるので出さない
    return [...view.players].sort((a, b) => won(b) - won(a)).map(p => `<li class="${won(p) ? 'winner' : ''} ${!view.hotseat && p.id === view.you ? 'mine' : ''}"><span class="r-place" aria-hidden="true">${won(p) ? '★' : ''}</span><span class="r-name">${esc(p.name)}</span><span class="r-card">${view.winners.includes(p.id) ? '勝ち' : p.out ? '外れ' : ''}</span></li>`).join('');
}

export const solutionText = (view) => `答え：${view.solution.map(card => CARD_NAMES[card]).join('・')}`;
