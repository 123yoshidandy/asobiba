/**
 * 盤の描き方と、押したときの操作（画面の流れは ui.js）
 * お題・自分の数・（言葉の表 か 並べる列）の順に描く
 */

import { MAX_TEXT, cleanText } from './game.js';

export const resultNote = '';

const esc = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const json = (command) => `data-cmd='${JSON.stringify(command).replace(/'/g, '&#39;')}'`;

export const titleArt = () => [['あり', 6], ['ねこ', 37], ['ぞう', 88]].map(([word, n]) => `<span class="title-card"><b>${n}</b>${word}</span>`).join('');

// 上の帯は幅が狭い（360px で文字は約80px）ので、短く書く
export const info = (view) => `${view.round}/${view.rounds}題 ♥${view.lives}`;

// 1台を回して遊ぶときの、渡す相手を示す覆い。見終わるまで数を出さない
export const coverKey = (view) => `${view.round}:${view.phase}:${view.turn}:${view.you}`;
export const needsCover = (view, seen) => Boolean(view.hotseat && (view.phase === 'clue' || view.phase === 'place')
    && view.actors.includes(view.you) && !view.players[view.you].isCPU && seen !== coverKey(view));

// 数を見せてよい（1台を回すときは、自分の番だけ）
const showNumbers = (view, covered) => !covered && (!view.hotseat || view.actors.includes(view.you));

const themeCard = (view) => `<div class="theme"><p>${esc(view.theme.name)}</p>
    <div class="scale"><span>1 ${esc(view.theme.low)}</span><span aria-hidden="true">→</span><span>${esc(view.theme.high)} 100</span></div></div>`;

function myNumbers(view, covered) {
    if (view.you === null || !showNumbers(view, covered)) return '';
    const mine = view.cards.filter(c => c.seat === view.you);
    return `<div class="mine-numbers"><span>あなたの数</span>${mine.map(c => `<span class="my-card ${view.turn === c.id && view.phase !== 'reveal' ? 'now' : ''}"><b>${c.number}</b>${c.text ? `<small>${esc(c.text)}</small>` : ''}</span>`).join('')}</div>`;
}

function clueHtml(ctx) {
    const { view, can, sel, hint, covered } = ctx;
    const said = view.cards.filter(c => c.text !== null);
    const list = `<ul class="said">${said.map(c => `<li><span>${ctx.who(c.seat)}</span><b>${esc(c.text)}</b></li>`).join('')}</ul>`;
    if (!can || covered) return list;
    const used = new Set(said.map(c => c.text));
    const words = view.words.map(w => `<button type="button" class="word ${sel.word === w.id ? 'picked' : ''} ${hint?.word === w.id ? 'recommended' : ''}" data-tap="word" data-id="${w.id}" aria-pressed="${sel.word === w.id}" ${used.has(w.text) ? 'disabled' : ''}>${esc(w.text)}</button>`).join('');
    const free = view.freeText ? `<input id="free-word" class="free" type="text" maxlength="${MAX_TEXT}" placeholder="自分で書く（数字は使えません）" aria-label="言葉を自分で書く" value="${esc(sel.text ?? '')}" autocomplete="off">` : '';
    return `${list}<div class="words">${words}</div>${free}`;
}

// 列の上の端が小さい側、下の端が大きい側
const gapLabel = (pos, length) => (!length ? 'ここ' : pos === 0 ? 'ここ（▲いちばん小さい）' : pos === length ? 'ここ（▼いちばん大きい）' : 'ここ');

function rowHtml(ctx) {
    const { view, can, sel, hint, covered } = ctx;
    const open = view.phase === 'reveal' || view.phase === 'end';
    const placing = view.phase === 'place' && can && !covered;
    const now = view.cards[view.turn];
    const gap = (pos) => (placing
        ? `<li class="gap"><button type="button" class="${sel.pos === pos ? 'picked' : ''} ${hint?.pos === pos ? 'recommended' : ''}" data-tap="gap" data-pos="${pos}" aria-pressed="${sel.pos === pos}" aria-label="${pos + 1}番目に入れる">${sel.pos === pos ? `▶ ${esc(now.text)}` : gapLabel(pos, view.row.length)}</button></li>`
        : '');
    const items = view.row.map((id, i) => {
        const card = view.cards[id];
        const miss = open && view.result.missed.includes(id);
        const number = open ? `<b class="num">${card.number}</b>` : card.seat === view.you && showNumbers(view, covered) ? `<b class="num own">${card.number}</b>` : '<b class="num">?</b>';
        return `${gap(i)}<li class="card ${miss ? 'miss' : ''}">${number}<span class="word-text">${esc(card.text)}</span><span class="owner">${ctx.who(card.seat)}</span>${open ? `<span class="judge">${miss ? '✕外れ' : '○'}</span>` : ''}</li>`;
    }).join('');
    const waiting = view.phase === 'place' && !placing
        ? `<p class="waiting">まだ並べていない言葉：${view.cards.filter(c => !view.row.includes(c.id)).map(c => `<b class="${c.id === view.turn ? 'now' : ''}">${esc(c.text)}</b>`).join('・')}</p>` : '';
    const end = (text) => (placing && view.row.length ? '' : `<p class="end-label">${text}</p>`);
    return `${waiting}${end('小さい ▲')}<ol class="row-list">${items}${gap(view.row.length)}</ol>${end('大きい ▼')}`;
}

export function renderTable(ctx) {
    const { view, covered } = ctx;
    const cover = covered
        ? `<div class="cover"><p><b>${esc(view.players[view.you].name)}</b>さんに渡してください</p><button type="button" class="btn primary" data-tap="seen">渡した・数を見る</button></div>` : '';
    return `${themeCard(view)}${cover}${myNumbers(view, covered)}${view.phase === 'clue' ? clueHtml(ctx) : rowHtml(ctx)}`;
}

export function renderActions({ view, sel, hint, covered }) {
    if (view.phase === 'reveal') return `<button type="button" class="btn primary ${hint?.type === 'next' ? 'recommended' : ''}" data-result-guard ${json({ type: 'next' })}>次のお題へ</button>`;
    if (covered) return '<span class="act-label">端末を渡してください</span>';
    if (view.phase === 'place') {
        return sel.pos === undefined ? '<span class="act-label">入れる場所を選んでください</span>'
            : `<button type="button" class="btn primary" ${json({ type: 'place', pos: sel.pos })}>ここに入れる</button>`;
    }
    const picked = view.words.find(w => w.id === sel.word);
    const typed = view.freeText ? cleanText(sel.text) : null;
    if (typed) return `<button type="button" class="btn primary" ${json({ type: 'clue', text: typed })}>「${esc(typed)}」と言う</button>`;
    // 書いたのに決められないときは、理由を出す
    if (view.freeText && sel.text?.trim()) return `<span class="act-label">数字は使えません（${MAX_TEXT}文字まで）</span>`;
    if (!picked) return '<span class="act-label">言葉を選んでください</span>';
    return `<button type="button" class="btn primary" ${json({ type: 'clue', word: picked.id })}>「${esc(picked.text)}」と言う</button>`;
}

export function onTap(el, ctx) {
    const { sel } = ctx;
    if (el.dataset.tap === 'seen') ctx.seen();
    else if (el.dataset.tap === 'word') {
        sel.word = Number(el.dataset.id);
        sel.text = '';
    } else sel.pos = Number(el.dataset.pos);
    return null;
}

export function message({ view, can, who }) {
    if (view.phase === 'end') return view.won ? '<b>成功！</b>乗り切りました' : '<b>失敗</b> ライフがなくなりました';
    if (view.phase === 'reveal') return view.result.missed.length ? `外れた札が${view.result.missed.length}枚` : '全部そろいました！';
    if (!can) return `${who(view.cards[view.turn].seat)}の番です`;
    const number = view.cards[view.turn].number;
    return view.phase === 'clue' ? `<b>${number}</b>を言葉で表してください` : `<b>${number}</b>の言葉を入れる場所は？`;
}

export function hintText(command, view) {
    if (command.type === 'next') return '次のお題へ進む';
    if (command.type === 'clue') return view.words.find(w => w.id === command.word)?.text ?? '';
    return `上から${command.pos + 1}番目に入れる`;
}

export function sound(before, view) {
    if (view.round !== before.round) return 'shuffle';
    if (view.phase !== before.phase && (view.phase === 'reveal' || view.phase === 'end')) return view.result?.missed.length ? 'notify' : 'gain';
    return view.turn === before.turn && view.phase === before.phase ? null : 'place';
}
