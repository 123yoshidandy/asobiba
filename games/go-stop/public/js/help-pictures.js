/**
 * 遊び方の図：画面と同じ花札（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 点と役の札は、yaku.js の表と計算から出す（ルールが変わっても図が追いつく）
 *   場面：kinds / match / go / yaku / yaku2 / yaku3 / points / special
 */

import { cardHtml } from './art.js';
import { CARDS } from './cards.js';
import { YAKU_TABLE, COUNT_NEED, settle } from './yaku.js';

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
    // 札の種類：光・タネ・短冊・カス。左上の数字が月。双ピはカス2枚分
    kinds: () => pic(`${card(c(1, 0), `光 ${count('hikari')}枚`)}${card(c(2, 0), `タネ ${count('tane')}枚`)}${card(c(1, 1), `短冊 ${count('tan')}枚`)}${card(c(1, 2), 'カス')}${card(c(12, 2), '双ピ（2枚分）')}${caption(['<b>光</b>は金の丸、<b>タネ</b>は緑の四角に「種」', '<b>短冊</b>は赤・青・無地。青は下が切れ込み', '<b>双ピ</b>は右上に「双」。カス2枚分に数える（柳のカスと、桐の金のカス）'])}`),

    // 手番：場の同じ月と合わせて取る。2枚あれば選ぶ
    match: () => pic(`${card(c(3, 2), '手札')}${plus}${card(c(3, 0), '場')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml(c(3, 2), { cls: 'sm' })}${cardHtml(c(3, 0), { cls: 'sm' })}</span>${note('2枚取る')}</div>${caption(['同じ月の札を合わせて取る', '合う札がなければ、場に置く', '続けて山から1枚めくり、同じように合わせる'])}`)
        + pic(`${card(c(8, 2), '手札')}${plus}<div class="pic-card"><span class="pic-row">${cardHtml(c(8, 0), { cls: 'sm pic-win' })}${cardHtml(c(8, 3), { cls: 'sm' })}</span>${note('2枚から1枚を選ぶ')}</div>${caption(['場に同じ月が<b>2枚</b>：取る1枚を選ぶ。<b>3枚</b>なら、4枚とも取る'])}`),

    // ゴーかストップか
    go: () => pic(`<div class="pic-card"><span class="pic-btn koi">ゴー</span>${note('続ける')}</div><div class="pic-card"><span class="pic-btn win">ストップ</span>${note('上がる')}</div>${caption(['役の点が<b>上がり点</b>に届いたら、どちらかを選ぶ', '<b>ストップ</b>：点を得て、その局が終わる', '<b>ゴー</b>：続けて点を増やす。ただし、相手が先に上がると、相手の点が2倍（ゴーバク）'])}`),

    // 光と、札を決めた役
    yaku: () => `<div class="pic pic-list">${rowsOf(['goko', 'shiko', 'sanko', 'amesanko']).map(yakuRow).join('')}<div class="pic-cap">光の役は、一番高いもの<b>1つだけ</b>。柳が入ると、三光は2点</div></div>`,

    // 決まった3枚の役
    yaku2: () => `<div class="pic pic-list">${rowsOf(['godo', 'hongdan', 'cheongdan', 'chodan']).map(yakuRow).join('')}<div class="pic-cap"><b>ゴド</b>は鳥のタネ3枚、<b>ホンダン</b>は赤短、<b>チョンダン</b>は青短、<b>チョダン</b>は無地の短冊（4・5・7月）</div></div>`,

    // 数で決まる役
    yaku3: () => `<div class="pic pic-list">${rowsOf(['tane', 'tan', 'kasu']).map(row => yakuRow({ ...row, cards: row.cards.slice(0, 3), note: `${COUNT_NEED[row.id]}${row.id === 'kasu' ? '枚分' : '枚'}から` })).join('')}<div class="pic-cap">${COUNT_NEED.tane}・${COUNT_NEED.tan}・${COUNT_NEED.kasu}枚で1点。1枚増えるごとに+1点。<b>菊に盃</b>は、タネでも、カス2枚分でも数えられる（点が高いほう）</div></div>`,

    // 点：ゴーの加点と倍、バク
    points: () => {
        const base = [...HIKARI_SAMPLE];
        const plain = settle(base, [c(11, 0)], 0, 0);
        const goTwo = settle(base, [c(11, 0), c(2, 2)], 2, 0);
        const goThree = settle(base, [c(11, 0), c(2, 2)], 3, 0);
        const bak = settle(base, [c(11, 0)], 0, 1);
        const tile = (r, label) => `<div class="pic-card"><span class="pic-score ${r.mult > 1 ? 'best' : ''}">${r.points}</span>${note(label)}</div>`;
        return pic(`${tile(plain, '三光（ゴーなし）')}${tile(goTwo, '2ゴーで +2')}${tile(goThree, '3ゴーで ×2')}${tile(bak, 'ゴーバクで ×2')}${caption(['ゴー1回で+1点、2回で+2点。<b>3回目から倍々</b>（×2・×4…）', '<b>光バク</b>：自分が光の役で、相手の光が0枚なら ×2', '<b>ピバク</b>：自分にカスの役があり、相手のカスが1〜5枚なら ×2', '<b>ゴーバク</b>：ゴーをした側が先に上がられると、上がった側が ×2'])}`);
    },

    // 特別な出来事：ポク・タジャク・ッサル
    special: () => pic(`<div class="pic-card"><span class="pic-row">${[0, 1, 2].map(i => cardHtml(c(6, i), { cls: 'sm' })).join('')}</span>${note('ポク')}</div>${caption(['<b>ポク</b>：出した札も山の札も場の札と同じ月で、3枚が場に残る。あとでその4枚を取った人は、相手のカス1枚をもらう'])}`)
        + pic(`<div class="pic-card"><span class="pic-row">${[0, 1, 2, 3].map(i => cardHtml(c(9, i), { cls: 'sm' })).join('')}</span>${note('タジャク')}</div>${caption(['<b>タジャク</b>：場に同じ月が2枚あるとき、出した札と山の札の両方がその月で、4枚とも取る。相手のカス1枚をもらう'])}`)
        + pic(`<div class="pic-card"><span class="pic-score best">0</span>${note('場が空：ッサル')}</div>${caption(['<b>ッサル</b>：手番の終わりに、場の札が1枚もなくなった。相手のカス1枚をもらう'])}`)
};

const HIKARI_SAMPLE = [c(1, 0), c(3, 0), c(8, 0)];

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic]?.() ?? ''; });
}

