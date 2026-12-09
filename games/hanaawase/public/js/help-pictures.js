/**
 * 遊び方の図：画面と同じ花札（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 点と役の札は、yaku.js の表と計算から出す（ルールが変わっても図が追いつく）
 *   場面：kinds / match / agari / yaku / yaku2 / yaku3 / double
 */

import { cardHtml } from './art.js';
import { CARDS } from './cards.js';
import { YAKU_TABLE, finalPoints, DOUBLE_FROM, COUNT_NEED, SPECIAL_POINTS } from './yaku.js';

const c = (month, i) => (month - 1) * 4 + i;
const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (id, text = '', cls = '') => `<div class="pic-card">${cardHtml(id, { cls })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const plus = '<span class="pic-arrow" aria-hidden="true">＋</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const count = (kind) => CARDS.filter(item => item.kind === kind).length;

// 役の1行：名前と点、札
const yakuRow = (row) => `<div class="pic-yaku"><span class="pic-yname"><b>${row.name}</b><i>${row.points}点${row.count ? '〜' : ''}</i></span><span class="pic-row">${row.cards.map(id => cardHtml(id, { cls: 'xs' })).join('')}</span>${row.note ? `<span class="pic-ynote">${row.note}</span>` : ''}</div>`;
const rowsOf = (ids) => ids.map(id => YAKU_TABLE.find(row => row.id === id)).filter(Boolean);

const SCENES = {
    // 札の種類：光・タネ・短冊・カス。左上の数字が月
    kinds: () => pic(`${card(c(1, 0), `光 ${count('hikari')}枚`)}${card(c(2, 0), `タネ ${count('tane')}枚`)}${card(c(1, 1), `短冊 ${count('tan')}枚`)}${card(c(1, 2), `カス ${count('kasu')}枚`)}${caption(['<b>光</b>は金の丸、<b>タネ</b>は緑の四角に「種」', '<b>短冊</b>は赤・青・無地。青は下が切れ込み', '左上の数字が月（1月 松 〜 12月 桐）'])}`),

    // 手番：手札を出して、場の同じ月と合わせて2枚取る。同じ月が2枚：選ぶ。3枚：4枚まとめて
    match: () => pic(`${card(c(3, 2), '手札')}${plus}${card(c(3, 0), '場')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml(c(3, 2), { cls: 'sm' })}${cardHtml(c(3, 0), { cls: 'sm' })}</span>${note('2枚取る')}</div>${caption(['同じ月の札を合わせて取る', '合う札がなければ、場に置く', '続けて山から1枚めくり、同じように合わせる'])}`)
        + pic(`${card(c(8, 2), '手札')}${plus}<div class="pic-card"><span class="pic-row">${cardHtml(c(8, 0), { cls: 'sm pic-win' })}${cardHtml(c(8, 3), { cls: 'sm' })}</span>${note('2枚から1枚を選ぶ')}</div>${caption(['場に同じ月が<b>2枚</b>：取る1枚を選ぶ'])}`)
        + pic(`${card(c(5, 3), '手札')}${plus}<div class="pic-card"><span class="pic-row">${[0, 1, 2].map(i => cardHtml(c(5, i), { cls: 'sm' })).join('')}</span>${note('場に3枚')}</div>${arrow}${card(c(5, 3), '4枚まとめて', 'sm')}${caption(['場に同じ月が<b>3枚</b>：4枚とも取る'])}`),

    // 上がる・続ける：役ができたら、続けるか上がるか
    agari: () => pic(`<div class="pic-card"><span class="pic-btn koi">続ける</span>${note('役を重ねる')}</div><div class="pic-card"><span class="pic-btn win">上がる</span>${note('点を得て終える')}</div>${caption(['役ができたら、どちらかを選ぶ', '<b>上がる</b>：役の点を得て、その回が終わる', '<b>続ける</b>：続けて役を増やす。ただし、ほかの人が先に上がると、その人の点が2倍'])}`),

    // 光と、札を決めた役
    yaku: () => `<div class="pic pic-list">${rowsOf(['goko', 'shiko', 'ameshiko', 'sanko']).map(yakuRow).join('')}<div class="pic-cap"><b>柳</b>が入ると、点が下がる</div></div>`,

    // 決まった札の役：猪鹿蝶・赤短・青短と、花見で一杯・月見で一杯（菊に盃と、桜に幕か芒に月）
    yaku2: () => `<div class="pic pic-list">${rowsOf(['inoshikacho', 'akatan', 'aotan', 'hanami', 'tsukimi']).map(yakuRow).join('')}<div class="pic-cap">花見・月見は、どちらも<b>菊に盃</b>が要る。盃は、タネとしても数える</div></div>`,

    // 数で決まる役
    yaku3: () => `<div class="pic pic-list">${rowsOf(['tane', 'tan', 'kasu']).map(row => yakuRow({ ...row, cards: row.cards.slice(0, 3), note: `${COUNT_NEED[row.id]}枚から` })).join('')}<div class="pic-cap">${COUNT_NEED.tane}・${COUNT_NEED.tan}・${COUNT_NEED.kasu}枚で1点。1枚増えるごとに+1点</div></div>`,

    // 点：7点以上で2倍、ほかの人が続けていたらさらに2倍
    double: () => {
        const plain = finalPoints(DOUBLE_FROM - 1, false);
        const seven = finalPoints(DOUBLE_FROM, false);
        const both = finalPoints(DOUBLE_FROM + 1, true);
        const tile = (r) => `<div class="pic-card"><span class="pic-score ${r.mult > 1 ? 'best' : ''}">${r.points}</span>${note(`${r.base}点${r.mult > 1 ? ` ×${r.mult}` : ''}`)}</div>`;
        return pic(`${tile(plain)}${tile(seven)}${tile(both)}${caption([`<b>${DOUBLE_FROM}点以上</b>で上がると2倍`, 'ほかの人が続けていたら、さらに2倍'])}`)
            + pic(`<div class="pic-card"><span class="pic-row">${[0, 1, 2, 3].map(i => cardHtml(c(9, i), { cls: 'sm' })).join('')}</span>${note('手札に同じ月が4枚＝手四')}</div>${caption([`配られたときに<b>${SPECIAL_POINTS}点</b>で、その回が終わる`])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic]?.() ?? ''; });
}

