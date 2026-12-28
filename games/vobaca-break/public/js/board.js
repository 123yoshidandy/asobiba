/**
 * 盤の描き方と、押したときの操作（画面の流れは ui.js）
 * 上から、相手の欄とコート、ネット（オフェンスポイント）、自分のコートと欄、手札
 * sel：{ picks: [手札の位置…]（ブロックは先頭がセンター）, look: 見ている札の位置, giveUp: ロストの確かめ中 }
 */

import { AREAS, AREA_LETTERS, AREA_NAMES, CARDS, POINT, isEvent, nameOf, shortOf, skillTextOf } from './cards.js';
import { MAX_BLOCKERS, isSearchTarget, topOf } from './match.js';
import { cardHtml, titleArt } from './art.js';
import { artHtml } from './card-art.js';

export { titleArt };
export const resultNote = 'セットカードがないままロストすると負けです';

const attr = (command) => `data-cmd='${JSON.stringify(command)}'`;
const button = (label, attrs, cls = 'secondary') => `<button type="button" class="btn ${cls}" ${attrs}>${label}</button>`;

export const info = (view) => (['mulligan', 'deck'].includes(view.phase) ? '試合の前' : `第${view.set}セット`);

// 自分の手札を、表の順に並べる（位置は、この並びでの番号）
export const handOf = (view) => [...view.hand].sort((a, b) => a - b);
const picksOf = (sel) => sel.picks ?? [];
const pickedCards = ({ view, sel }) => picksOf(sel).map(i => handOf(view)[i]);

const blockLimit = (view) => Math.min(MAX_BLOCKERS, view.now.blockLimit);

// その札を、今の段に登場させられるか（match.js の canEnter と同じ条件を、ビューで見る）
export function canEnterView(view, code) {
    if ((POINT[view.phase]?.[code] ?? null) === null) return false;
    const { court } = view.players[view.turn];
    if (view.phase === 'toss') return nameOf(code) !== nameOf(topOf(court.receive));
    if (view.phase === 'attack') return nameOf(code) !== nameOf(topOf(court.toss));
    return true;
}
const canPlay = (view, code) => isEvent(code) && CARDS[code].timing.includes(view.phase);

function usable(view, code) {
    if (view.wait === 'mulligan') return true;
    if (view.wait === 'enter') return canEnterView(view, code);
    if (view.wait === 'free') return canPlay(view, code);
    return view.wait === 'skill' && Boolean(CARDS[view.queue[0]].skill.discard);
}

// ---- コート ----

const blockers = (p) => [topOf(p.court.block), ...p.wing].filter(code => code !== null);
const sumOf = (p, area) => (area === 'block' ? blockers(p) : [topOf(p.court[area])]).reduce((n, code) => n + POINT[area][code], 0);

function cellHtml(view, p, area) {
    const pile = p.court[area];
    const active = view.phase === area && view.turn === p.id;
    const label = AREA_NAMES[area];
    if (!pile.length && !(area === 'block' && p.wing.length)) return `<div class="cell empty ${active ? 'active' : ''}"><span class="c-label">${label}</span></div>`;
    const mod = view.turn === p.id && view.phase !== 'end' ? view.mods[area] : 0;
    const guts = pile.length - 1;
    const names = area === 'block' ? blockers(p) : [topOf(pile)];
    // 2人以上は枠に入らないので、頭の1文字を並べる（チームの中では重ならない）
    const shown = names.length > 1 ? names.map(code => shortOf(code)[0]).join('・') : shortOf(names[0]);
    return `<button type="button" class="cell ${CARDS[names[0]].team} ${active ? 'active' : ''}" data-tap="pile" data-seat="${p.id}" data-area="${area}"
        aria-label="${label}：${names.map(shortOf).join('・')}、ガッツ${guts}枚">
        ${artHtml(names[0])}<span class="c-label">${label}</span><b class="c-name ellipsis ${names.length > 1 ? 'multi' : ''}">${shown}</b>
        <span class="c-foot"><span class="c-point ${mod ? 'mod' : ''}">${sumOf(p, area) + mod}</span><span class="c-guts">${guts ? `G${guts}` : ''}</span></span></button>`;
}

function headHtml({ view, who }, p) {
    const active = view.phase !== 'end' && view.turn === p.id ? 'active' : '';
    return `<div class="head ${active}"><span class="team ${p.deckKey ?? ''} ellipsis">${p.deckLabel ?? ''}</span><span class="nm ellipsis">${who(p.id)}</span>
        <span class="stat">手札${p.handCount}</span><span class="stat">山${p.deckCount}</span>
        <button type="button" class="stat drop" data-tap="pile" data-seat="${p.id}" data-area="drop" aria-label="使い終わった札 ${p.drop.length + p.events.length}枚を見る">捨${p.drop.length + p.events.length}</button>
        <span class="sets" aria-label="残りのセットカード${p.setCount}枚">${'■'.repeat(p.setCount)}${'□'.repeat(Math.max(0, 2 - p.setCount))}</span></div>`;
}

// ネットの帯：受けるポイントと、今の合計
function netHtml(view) {
    const p = view.players[view.turn];
    const { op, phase, mods, judge } = view;
    const entered = view.wait !== 'enter';
    let main = '';
    if (op && phase !== 'end') main = `<span>${AREA_NAMES[op.from]}のオフェンス</span><b class="op">${op.value}</b>`;
    else if (judge && phase !== 'end' && ['toss', 'attack'].includes(phase)) main = `<span class="ok">${AREA_NAMES[judge.area]}成功 ${judge.dp}対${judge.op}</span>`;
    let now = '';
    if (phase === 'serve' && entered) now = `サーブ ${sumOf(p, 'serve') + mods.serve}`;
    else if (['receive', 'block'].includes(phase) && entered) now = `${AREA_NAMES[phase]} ${sumOf(p, phase) + mods[phase]}`;
    else if (phase === 'toss' && entered) now = `トス ${sumOf(p, 'toss') + mods.toss}`;
    else if (phase === 'attack') {
        const toss = sumOf(p, 'toss') + mods.toss;
        now = entered ? `攻撃 ${toss}＋${sumOf(p, 'attack') + mods.attack}＝${toss + sumOf(p, 'attack') + mods.attack}` : `トス ${toss}`;
    }
    const notes = [view.now.attackDown ? `アタック−${view.now.attackDown}` : '', phase === 'start' && view.now.blockLimit < MAX_BLOCKERS ? `ブロック${view.now.blockLimit}人まで` : '', view.shut ? `ドシャット${view.shut}` : ''].filter(Boolean);
    return `<div class="net">${main}${now ? `<span class="sum">${now}</span>` : ''}${notes.map(n => `<span class="net-note">${n}</span>`).join('')}${!main && !now && !notes.length ? '<span class="net-line">ネット</span>' : ''}</div>`;
}

export function renderTable(ctx) {
    const { view, can, sel, hint } = ctx;
    const mine = view.players[view.you ?? 0];
    const foe = view.players[1 - mine.id];
    const court = (p) => `<div class="court">${AREAS.map(area => cellHtml(view, p, area)).join('')}</div>`;
    const picks = picksOf(sel);
    let hand;
    if (can && view.wait === 'look') {
        hand = `<div class="hand look" aria-label="山札の上の札">${view.look.map((code, i) => cardHtml(code, {
            tag: 'button', cls: `${sel.look === i ? 'picked' : ''} ${isSearchTarget(code) ? '' : 'dim'}`, attrs: `data-tap="look" data-index="${i}" aria-pressed="${sel.look === i}"`
        })).join('')}</div>`;
    } else {
        const cards = handOf(view).map((code, i) => {
            const at = picks.indexOf(i);
            const order = at >= 0 && view.wait === 'enter' && view.phase === 'block' ? (at === 0 ? 'センター' : 'サイド') : '';
            return cardHtml(code, {
                tag: 'button', focus: view.phase, order,
                cls: `${at >= 0 ? 'picked' : ''} ${at >= 0 && hint ? 'recommended' : ''} ${can && !usable(view, code) ? 'dim' : ''}`,
                attrs: `data-tap="card" data-index="${i}" aria-pressed="${at >= 0}"`
            });
        }).join('');
        hand = `<div class="hand" aria-label="手札">${cards || (view.you === null ? '' : '<span class="table-note">手札はありません</span>')}</div>`;
    }
    return `${headHtml(ctx, foe)}${court(foe)}${netHtml(view)}${court(mine)}${headHtml(ctx, mine)}${hand}`;
}

// ---- 操作のボタン ----

export function renderActions(ctx) {
    const { view, sel, hint } = ctx;
    const cards = pickedCards(ctx);
    const rec = (yes) => (hint && yes ? ' recommended' : '');
    switch (view.wait) {
    case 'deck': return '<span class="act-label">使うデッキを選びます</span>';
    case 'mulligan':
        return cards.length
            ? button(`${cards.length}枚を引き直す`, attr({ type: 'mulligan', cards }), `primary${rec(true)}`)
            : button('引き直さない', attr({ type: 'mulligan', cards: [] }), `primary${rec(true)}`);
    case 'mode':
        return `${button('レシーブ', attr({ type: 'mode', mode: 'receive' }), `primary${rec(hint?.mode === 'receive')}`)}${button('ブロック', attr({ type: 'mode', mode: 'block' }), `secondary${rec(hint?.mode === 'block')}`)}`;
    case 'enter': {
        if (sel.giveUp) return `${button('ロストする', attr({ type: 'lost' }), 'danger')}${button('やめる', 'data-tap="keep"')}`;
        const ok = cards.length > 0 && cards.every(code => canEnterView(view, code));
        return `${button(`${AREA_NAMES[view.phase]}に登場`, ok ? attr({ type: 'enter', cards }) : 'disabled', `primary wide${rec(hint?.type === 'enter')}`)}${button('ロスト', 'data-tap="giveup"', `secondary${rec(hint?.type === 'lost')}`)}`;
    }
    case 'skill': {
        const { skill } = CARDS[view.queue[0]];
        const ready = !skill.discard || cards.length === 1;
        const cost = skill.discard ? '手札1枚' : `${skill.guts}ガッツ`;
        return `${button(`使う（${cost}）`, ready ? attr({ type: 'skill', use: true, card: skill.discard ? cards[0] : null }) : 'disabled', `primary${rec(hint?.use === true)}`)}${button('使わない', attr({ type: 'skill', use: false, card: null }), `secondary${rec(hint?.use === false)}`)}`;
    }
    case 'free': {
        const ok = cards.length === 1 && canPlay(view, cards[0]);
        return `${button('イベントを使う', ok ? attr({ type: 'event', card: cards[0] }) : 'disabled', `primary${rec(hint?.type === 'event')}`)}${button('次へ', attr({ type: 'next' }), `secondary${rec(hint?.type === 'next')}`)}`;
    }
    default: {
        const code = view.look[sel.look];
        const ok = code !== undefined && isSearchTarget(code);
        return `${button('手札に加える', ok ? attr({ type: 'look', card: code }) : 'disabled', `primary${rec(ok)}`)}${button('加えない', attr({ type: 'look', card: null }), `secondary${rec(hint && hint.card === null)}`)}`;
    }
    }
}

// ヒントの手を、選んだ状態にする
export function hintSelection(command, view) {
    if (command.type === 'look') return command.card === null ? {} : { look: view.look.indexOf(command.card) };
    const wanted = command.cards ?? (Number.isInteger(command.card) ? [command.card] : []);
    const hand = handOf(view);
    const picks = [];
    wanted.forEach(code => picks.push(hand.findIndex((c, i) => c === code && !picks.includes(i))));
    return { picks };
}

export function onTap(el, { view, sel, can }) {
    const kind = el.dataset.tap;
    const index = Number(el.dataset.index);
    if (kind === 'look') sel.look = sel.look === index ? undefined : index;
    else if (kind === 'giveup') sel.giveUp = true;
    else if (kind === 'keep') delete sel.giveUp;
    else if (kind === 'card') {
        const picks = picksOf(sel);
        const hand = handOf(view);
        delete sel.giveUp;
        if (picks.includes(index)) sel.picks = picks.filter(i => i !== index);
        else if (can && view.wait === 'mulligan') sel.picks = [...picks, index];
        else if (can && view.wait === 'enter' && view.phase === 'block' && canEnterView(view, hand[index])) {
            // 同じ名前は入れ替え、上限を超えたら最後の1人と入れ替える
            const kept = picks.filter(i => canEnterView(view, hand[i]) && nameOf(hand[i]) !== nameOf(hand[index]));
            sel.picks = [...kept.slice(0, blockLimit(view) - 1), index];
        } else sel.picks = [index];
    }
    return null;
}

// ---- 案内 ----

const STEP_TEXT = {
    serve: 'サーブするキャラを選びます',
    receive: 'レシーブするキャラを選びます',
    toss: 'トスするキャラを選びます（レシーブと同じ名前は不可）',
    attack: 'アタックするキャラを選びます（トスと同じ名前は不可）'
};

// 説明の左の小さい絵。押すと大きく見られる（絵が読めたときだけ出る）
const thumb = (code) => `<button type="button" class="d-art" data-tap="zoom" data-code="${code}" aria-label="${shortOf(code)}のカードを大きく見る">${artHtml(code)}</button>`;

// 選んでいる札の説明（あれば、履歴の行の代わりに出す）
export function detail(ctx) {
    const { view, can, sel } = ctx;
    if (sel.giveUp) return 'このセットを落とし、セットカード1枚を手札に加えます。両者は6枚になるまで引き、次は相手のサーブです';
    const code = view.wait === 'look' && can ? view.look[sel.look] : pickedCards(ctx).at(-1);
    if (can && view.wait === 'skill' && (code === undefined || CARDS[view.queue[0]].skill.discard)) return `${thumb(view.queue[0])}<b>${shortOf(view.queue[0])}のスキル</b>：${skillTextOf(view.queue[0])}`;
    if (code === undefined) return '';
    return `${thumb(code)}<b>${nameOf(code)}</b>${skillTextOf(code) ? `：${skillTextOf(code)}` : '：スキルなし'}`;
}

export function message(ctx) {
    const { view, can, who } = ctx;
    if (view.phase === 'end') return `<b>${view.winners.map(who).join('')}</b>の勝ち`;
    if (view.wait === 'deck') return 'デッキを選んでいます';
    if (!can) return `<b>${who(view.turn)}</b>が考えています`;
    if (view.wait === 'mulligan') return '引き直す札を選びます（1度だけ。何枚でも）';
    if (view.wait === 'mode') return 'レシーブで受けるか、ブロックで返すか';
    if (view.wait === 'free') return '使うイベントを選ぶか、次へ進みます';
    if (view.wait === 'look') return '灰羽か犬岡を1枚まで手札に加えます';
    if (view.phase === 'block') return `ブロックするキャラを${blockLimit(view)}人まで選びます（最初がセンター）`;
    return STEP_TEXT[view.phase] ?? '';
}

export function hintText(command, view) {
    const names = (command.cards ?? []).map(shortOf).join('・');
    switch (command.type) {
    case 'mulligan': return names ? `${names}を引き直す` : '引き直さない';
    case 'mode': return command.mode === 'block' ? 'ブロック' : 'レシーブ';
    case 'enter': return `${AREA_NAMES[view.phase]}に${names}`;
    case 'lost': return 'このセットはロスト';
    case 'skill': return command.use ? `スキルを使う${command.card === null ? '' : `（${shortOf(command.card)}をドロップ）`}` : 'スキルを使わない';
    case 'event': return `イベント「${shortOf(command.card)}」`;
    case 'look': return command.card === null ? '加えない' : `${shortOf(command.card)}を加える`;
    default: return '次へ';
    }
}

// 札の一覧の1行。絵が読めたときは、札の代わりにカード全体を出し、名前と数は文字で添える
export function listItem(code, note = '', options = {}, cls = '') {
    const c = CARDS[code];
    const stats = c.event ? `${c.timing.map(t => AREA_NAMES[t]).join('・')}で使うイベント`
        : AREAS.map((area, i) => `${AREA_LETTERS[area]}${c.points[i] ?? '－'}`).join(' ');
    return `<li class="${cls}"><span class="p-card">${cardHtml(code, options)}${artHtml(code)}</span><span class="p-text">${note}<span class="p-stats">${c.short} ${stats}</span>${skillTextOf(code) || 'スキルなし'}</span></li>`;
}

export const zoomDialog = (code) => ({ title: nameOf(code), html: listItem(code, '', {}, 'zoom') });

// 重なっている札の中身（だれでも見てよい）
export function pileDialog(view, seat, area, who) {
    const p = view.players[seat];
    const line = (code, note = '') => listItem(code, `${note ? `<b>${note}</b>` : ''}`, { focus: area });
    if (area === 'drop') {
        const cards = [...p.drop, ...p.events].sort((a, b) => a - b);
        return { title: `${who(seat)}の使い終わった札`, html: cards.map(code => line(code)).join('') || '<li class="muted">まだありません</li>' };
    }
    const pile = [...p.court[area]].reverse();
    const wing = area === 'block' ? p.wing : [];
    return {
        title: `${who(seat)}の${AREA_NAMES[area]}`,
        html: [...pile.slice(0, 1).map(code => line(code, area === 'block' ? 'センター ' : 'キャラ ')), ...wing.map(code => line(code, 'サイド ')), ...pile.slice(1).map(code => line(code, 'ガッツ '))].join('')
    };
}

export function sound(before, view) {
    if (view.set !== before.set || (view.phase === 'end' && before.phase !== 'end')) return 'capture';
    if (JSON.stringify(view.judge) !== JSON.stringify(before.judge)) return 'gain';
    const cards = (v) => v.players.map(p => AREAS.map(a => p.court[a].length).join()).join('/');
    if (cards(view) !== cards(before)) return 'place';
    return view.logCount !== before.logCount ? 'select' : null;
}

export function resultRows(view) {
    return [...view.players].sort((a, b) => Number(view.winners.includes(b.id)) - Number(view.winners.includes(a.id)))
        .map((p, i) => ({ seat: p.id, place: i + 1, detail: `${p.deckLabel}・残りのセットカード${p.setCount}枚` }));
}
