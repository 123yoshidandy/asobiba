/**
 * デッキを組む画面（一覧と編集）。表示の部品は自分で作り、body に足す。見た目は css/deck.css
 * 使い方：const editor = createDeckEditor({ store, onClose }); editor.open();
 * 変えるたびに保存する（組みかけでも残る。違反のあるデッキは、対戦では選べない）
 */

import { AREAS, AREA_NAMES, CARDS, DECKS, DECK_KEYS, skillTextOf } from './cards.js';
import { cardHtml } from './art.js';
import { artHtml } from './card-art.js';
import { createRandom, createSeed } from './random.js';
import { DECK_SIZE, MAX_NAME_LENGTH, breakdown, deckProblems, eventsOf, fillDeck, presetCards, teamName, totalOf } from './deck-rules.js';
import { DECKS_KEY, MAX_DECKS } from './deck-store.js';

const LONG_PRESS_MS = 450;
const MOVE_LIMIT = 8;   // これより指が動いたら、長押しではなくスクロール

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const btn = (label, act, cls = 'secondary', extra = '') => `<button type="button" class="btn ${cls} dk-btn" data-act="${act}" ${extra}>${label}</button>`;
const option = (value, label, chosen) => `<option value="${escapeHtml(value)}" ${value === chosen ? 'selected' : ''}>${escapeHtml(label)}</option>`;
const unique = (list) => [...new Set(list)];

const SORTS = [['no', '番号順'], ['name', '名前順'], ...AREAS.map(area => [area, `${AREA_NAMES[area]}が高い順`])];

// 絞り込みと並べ替え（札の番号の列を返す）
export function listCards({ team = '', type = '', position = '', sort = 'no', only = null } = {}) {
    const list = CARDS.filter(c => (!team || c.team === team)
        && (!type || (type === 'event') === Boolean(c.event))
        && (!position || c.position === position)
        && (!only || only[c.no] > 0));
    const at = AREAS.indexOf(sort);
    if (at >= 0) {
        const value = (c) => (c.event ? -2 : c.points[at] ?? -1);
        list.sort((a, b) => value(b) - value(a) || a.code - b.code);
    } else if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name, 'ja') || a.code - b.code);
    return list.map(c => c.code);
}

export function createDeckEditor({ store, onClose = () => {} }) {
    let dialog = null;
    let deckId = null;          // 編集中のデッキ（null は一覧）
    let confirmId = null;       // 消すかを確かめているデッキ
    let note = '';
    const filter = { team: '', type: '', position: '', sort: 'no', only: false };
    let press = null;           // 長押しを待っている指
    let pressed = false;        // 長押しのあとの click を捨てる

    const deck = () => store.get(deckId);
    const $ = (selector) => dialog.querySelector(selector);

    function build() {
        dialog = document.createElement('dialog');
        dialog.className = 'deck-screen';
        dialog.setAttribute('aria-label', 'デッキを組む');
        dialog.innerHTML = '<div class="dk-main" tabindex="-1" autofocus></div><div class="dk-over" hidden></div>';
        document.body.append(dialog);
        dialog.addEventListener('click', onClick);
        dialog.addEventListener('change', onChange);
        dialog.addEventListener('close', () => {
            hideOver();
            onClose();
        });
        dialog.addEventListener('pointerdown', onPointerDown);
        dialog.addEventListener('pointermove', (event) => {
            if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > MOVE_LIMIT) endPress();
        });
        ['pointerup', 'pointercancel'].forEach(type => dialog.addEventListener(type, endPress));
    }

    function onPointerDown(event) {
        if (event.isPrimary === false) return; // 2本目の指で、長押しのあとの click を捨てる印を消さない
        pressed = false;
        const tile = event.target.closest('[data-act="add"]');
        if (!tile) return;
        endPress();
        press = {
            x: event.clientX, y: event.clientY,
            timer: setTimeout(() => {
                pressed = true;
                press = null;
                showCard(Number(tile.dataset.code));
            }, LONG_PRESS_MS)
        };
    }

    function endPress() {
        if (press) clearTimeout(press.timer);
        press = null;
    }

    // ---- 一覧 ----

    function renderList() {
        const rows = store.list().map(d => {
            const problem = deckProblems(d.cards)[0];
            const lost = d.lost ? `<span class="dk-bad">なくなったカードを${d.lost}種類はずしました</span>` : '';
            return `<li><div class="dk-row-head"><b class="ellipsis">${escapeHtml(d.name)}</b><span>${totalOf(d.cards)}/${DECK_SIZE}枚</span></div>
                <span class="${problem ? 'dk-bad' : 'dk-ok'}">${problem ? escapeHtml(problem) : '対戦に使えます'}</span>${lost}
                <div class="dk-row-actions" data-id="${d.id}">${btn('編集', 'edit', 'primary')}${btn('写す', 'copy', 'secondary', store.isFull() ? 'disabled' : '')}${btn(confirmId === d.id ? '本当に消す' : '消す', 'remove', confirmId === d.id ? 'danger' : 'secondary')}</div></li>`;
        }).join('');
        const full = store.isFull() ? 'disabled' : '';
        $('.dk-main').innerHTML = `<header class="dk-head"><h2>デッキ</h2>${btn('閉じる', 'close')}</header>
            <div class="dk-scroll">
                <ul class="dk-list">${rows || '<li class="dk-empty">組んだデッキはまだありません</li>'}</ul>
                <p class="dk-sub">新しく組む（${store.list().length}/${MAX_DECKS}）</p>
                <div class="dk-new">${btn('空から', 'new', 'primary', full)}${DECK_KEYS.map(key => btn(`${escapeHtml(DECKS[key].short)}を写す`, 'preset', 'secondary', `data-key="${key}" ${full}`)).join('')}</div>
                ${store.saved() ? '' : '<p class="dk-bad">この端末には保存できません。画面を閉じると消えます</p>'}
            </div>`;
    }

    // ---- 編集 ----

    function renderEdit() {
        const teams = unique(CARDS.map(c => c.team));
        const positions = unique(CARDS.filter(c => !c.event).map(c => c.position));
        $('.dk-main').innerHTML = `<header class="dk-head">${btn('一覧', 'back')}
                <input class="dk-name" type="text" maxlength="${MAX_NAME_LENGTH}" value="${escapeHtml(deck().name)}" aria-label="デッキの名前">
                <b class="dk-count"></b></header>
            <p class="dk-status" aria-live="polite"></p>
            <div class="dk-filters">
                <select data-filter="team" aria-label="学校">${option('', '全学校', filter.team)}${teams.map(t => option(t, teamName(t), filter.team)).join('')}</select>
                <select data-filter="type" aria-label="種類">${option('', '全種類', filter.type)}${option('chara', 'キャラ', filter.type)}${option('event', 'イベント', filter.type)}</select>
                <select data-filter="position" aria-label="ポジション">${option('', '全位置', filter.position)}${positions.map(p => option(p, p, filter.position)).join('')}</select>
                <select data-filter="sort" aria-label="並べ替え">${SORTS.map(([value, label]) => option(value, label, filter.sort)).join('')}</select>
            </div>
            <p class="dk-guide">札を押すと1枚足す。長押しか「説明」で中身を見る</p>
            <div class="dk-scroll"><div class="dk-grid"></div></div>
            <footer class="dk-foot">${btn('内訳', 'breakdown')}${btn('入れた札', 'only', 'secondary', `aria-pressed="${filter.only}"`)}${btn('おまかせ', 'fill')}${btn('完了', 'back', 'primary')}</footer>`;
        renderGrid();
    }

    function renderGrid() {
        const cards = deck().cards;
        const codes = listCards({ ...filter, only: filter.only ? cards : null });
        $('.dk-grid').innerHTML = codes.map(code => {
            const { no, short } = CARDS[code];
            return `<div class="dk-tile" data-no="${no}">
                ${cardHtml(code, { tag: 'button', attrs: `data-act="add" data-code="${code}"` })}
                <span class="dk-num"></span>
                <div class="dk-tools"><button type="button" data-act="sub" data-code="${code}" aria-label="${escapeHtml(short)}を1枚減らす">−</button><button type="button" data-act="info" data-code="${code}">説明</button></div></div>`;
        }).join('') || '<p class="dk-empty">当てはまる札はありません</p>';
        paintCounts();
    }

    // 枚数と違反の表示だけを直す（一覧の位置を保つ）
    function paintCounts() {
        const cards = deck().cards;
        const problems = deckProblems(cards);
        $('.dk-count').textContent = `${totalOf(cards)}/${DECK_SIZE}`;
        $('.dk-count').className = `dk-count ${problems.length ? 'dk-bad' : 'dk-ok'}`;
        const events = `イベント${eventsOf(cards)}`;
        $('.dk-status').innerHTML = `<span class="${problems.length ? 'dk-bad' : 'dk-ok'}">${escapeHtml(note || problems[0] || '対戦に使えます')}</span><span>${events}</span>`;
        dialog.querySelectorAll('.dk-tile').forEach(tile => {
            const count = cards[tile.dataset.no] ?? 0;
            tile.classList.toggle('in', count > 0);
            tile.querySelector('.dk-num').textContent = count ? `×${count}` : '';
            tile.querySelector('[data-act="sub"]').disabled = !count;
        });
    }

    function change(code, delta) {
        const cards = { ...deck().cards };
        const { no } = CARDS[code];
        const next = Math.min(DECK_SIZE, Math.max(0, (cards[no] ?? 0) + delta));
        if (next) cards[no] = next;
        else delete cards[no];
        store.update(deckId, { cards });
        note = saveNote();
        paintCounts();
    }

    const saveNote = () => {
        if (store.gone(deckId)) return '別のタブで消されたデッキです';
        return store.saved() ? '' : 'この端末には保存できません';
    };

    // ---- 重ねて出す（札の説明・内訳） ----

    function showOver(html) {
        $('.dk-over').innerHTML = `<div class="dk-panel">${html}</div>`;
        $('.dk-over').hidden = false;
    }

    function hideOver() {
        if (!dialog) return;
        $('.dk-over').hidden = true;
        $('.dk-over').innerHTML = '';
    }

    function showCard(code) {
        const c = CARDS[code];
        const count = deck()?.cards[c.no] ?? 0;
        const stats = c.event ? `<p>${c.timing.map(t => AREA_NAMES[t]).join('・')}で使うイベント</p>`
            : `<p>${escapeHtml(teamName(c.team))}・${c.year}年・${c.position}</p><ul class="dk-points">${AREAS.map((area, i) => `<li><span>${AREA_NAMES[area]}</span><b>${c.points[i] ?? '－'}</b></li>`).join('')}</ul>`;
        showOver(`<h3>${escapeHtml(c.name)}</h3>
            <div class="dk-big">${cardHtml(code)}${artHtml(code)}</div>
            ${stats}<p class="dk-text">${escapeHtml(skillTextOf(code) || 'スキルなし')}</p>
            <p class="dk-have">デッキに <b>${count}</b> 枚</p>
            <div class="dk-new">${btn('−1', 'over-sub', 'secondary', `data-code="${code}" ${count ? '' : 'disabled'}`)}${btn('+1', 'over-add', 'primary', `data-code="${code}"`)}${btn('閉じる', 'over-close')}</div>`);
    }

    function showBreakdown() {
        const groups = breakdown(deck().cards).map(([title, rows]) => `<h3>${title}</h3><ul class="dk-points">${rows.map(([name, n]) => `<li><span>${escapeHtml(name)}</span><b>${n}</b></li>`).join('') || '<li>なし</li>'}</ul>`).join('');
        const problems = deckProblems(deck().cards).map(p => `<p class="dk-bad">${escapeHtml(p)}</p>`).join('');
        showOver(`<h3>内訳（${totalOf(deck().cards)}枚）</h3>${problems}${groups}<div class="dk-new">${btn('閉じる', 'over-close')}</div>`);
    }

    // ---- 操作 ----

    function show(id = null) {
        store.reload();
        deckId = store.get(id) ? id : null;
        confirmId = null;
        note = '';
        hideOver();
        if (deckId) renderEdit();
        else renderList();
    }

    function onClick(event) {
        if (pressed) {
            pressed = false;
            return;
        }
        if (event.target.classList.contains('dk-over')) return hideOver();
        const el = event.target.closest('[data-act]');
        if (!el || el.disabled) return;
        const { act } = el.dataset;
        const code = Number(el.dataset.code);
        const id = el.closest('[data-id]')?.dataset.id;
        if (act !== 'remove') confirmId = null;
        switch (act) {
        case 'close': return dialog.close();
        case 'back': return show();
        case 'edit': return show(id);
        case 'new': return show(store.add()?.id);
        case 'preset': return show(store.add({ name: DECKS[el.dataset.key].short, cards: presetCards(el.dataset.key) })?.id);
        case 'copy': {
            const from = store.get(id);
            if (from) store.add({ name: from.name, cards: from.cards });
            return renderList();
        }
        case 'remove':
            if (confirmId === id) {
                store.remove(id);
                confirmId = null;
            } else confirmId = id;
            return renderList();
        case 'add': return change(code, 1);
        case 'sub': return change(code, -1);
        case 'info': return showCard(code);
        case 'over-add':
        case 'over-sub':
            change(code, act === 'over-add' ? 1 : -1);
            return showCard(code);
        case 'over-close': return hideOver();
        case 'breakdown': return showBreakdown();
        case 'only':
            filter.only = !filter.only;
            el.setAttribute('aria-pressed', String(filter.only));
            return renderGrid();
        case 'fill': {
            const before = totalOf(deck().cards);
            store.update(deckId, { cards: fillDeck(deck().cards, createRandom(createSeed())) });
            const added = totalOf(deck().cards) - before;
            note = added ? `おまかせで${added}枚足しました` : '足りない分はありません';
            renderGrid();
            note = '';
            return undefined;
        }
        default: return undefined;
        }
    }

    function onChange(event) {
        const { filter: key } = event.target.dataset;
        if (key) {
            filter[key] = event.target.value;
            renderGrid();
            $('.dk-scroll').scrollTop = 0;
        } else if (event.target.classList.contains('dk-name')) {
            event.target.value = store.update(deckId, { name: event.target.value }).name;
        }
    }

    return {
        // ほかのタブでデッキが保存された。編集中の画面は変えない
        sync(event) {
            if (event.key !== null && event.key !== DECKS_KEY) return;
            const editing = dialog?.open ? deckId : null;
            store.reload(editing);
            if (dialog?.open && !editing) renderList();
        },
        open() {
            if (!dialog) build();
            show();
            if (!dialog.open) dialog.showModal();
        },
        close: () => dialog?.close()
    };
}
