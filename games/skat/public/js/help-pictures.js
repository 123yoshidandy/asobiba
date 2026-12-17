/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：deal / points / bid / skat / trump / trick / value / result
 * 点や値は、ルールの判定（game.js）から計算する（文章の数字とずれないように）
 */

import { cardHtml, backHtml, suitIcon } from './art.js';
import { BASE, WIN_POINTS, trickWinner, scoreDeal, gameValueOf, minGameValue } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (c, text = '', cls = '') => `<div class="pic-card">${cardHtml(c, { cls })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ngNote = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const row = (cards, cls = '') => `<span class="pic-row">${cards.map(c => cardHtml(c, { cls })).join('')}</span>`;
const backs = (n) => `<span class="pic-row pic-backs">${Array.from({ length: n }, () => backHtml()).join('')}</span>`;
const say = (who, text, cls = '') => `<span class="pic-say ${cls}"><b>${who}</b>${text}</span>`;
const sign = (n) => (n > 0 ? `+${n}` : `${n}`);

const SCENES = {
    // 配る：3人に10枚ずつ、2枚は伏せる（スカート）
    deal: () => pic(`<div class="pic-card">${backs(5)}${note('あなた 10枚')}</div><div class="pic-card">${backs(5)}${note('左の人 10枚')}</div><div class="pic-card">${backs(5)}${note('右の人 10枚')}</div><div class="pic-card">${backs(2)}${note('伏せた2枚＝スカート')}</div>${caption(['32枚（7〜A）を、3人に10枚ずつ配り、<b>2枚を伏せて置く</b>'])}`),

    // 札の点
    points: () => {
        const list = [['AS', 11], ['TS', 10], ['KS', 4], ['QS', 3], ['JS', 2], ['9S', 0]];
        return pic(`${list.map(([c, p]) => card(c, `${p}点`)).join('')}${caption([`全部で<b>120点</b>（4スート合計）`, `宣言者が<b>${WIN_POINTS}点以上</b>取れば勝ち`])}`);
    },

    // ビッド：言う人が値を言い、相手が「はい」か「パス」
    bid: () => pic(`${say('中手', '18')}${say('先手', 'はい', 'ok')}${say('中手', '20')}${say('先手', 'パス', 'pass')}<div class="pic-cap-wide">${caption(['値を言って上げ合い、降りなかった人が勝ち。次に、残る1人（配った人）と同じことをする', '最後に残った人が<b>宣言者</b>（ビッドした値が約束になる）'])}</div>`),

    // スカート：拾って12枚にして、2枚を捨てる
    skat: () => pic(`<div class="pic-card">${row(['JC', 'AH', 'TH', '9H', 'KD', '7D'])}${note('手札の一部')}</div><span class="pic-arrow" aria-hidden="true">＋</span>${card('AS', '拾う', 'pic-new')}${card('8C', '拾う', 'pic-new')}${arrow}<div class="pic-card">${row(['KD', '7D'], 'pic-ng')}${note('捨てる2枚')}</div>${caption(['スカートを拾って<b>12枚</b>にし、いらない<b>2枚を捨てる</b>', '捨てた札の点は宣言者のもの', '拾わないで遊ぶと「ハンド」（倍率＋1）'])}`),

    // 切り札の強さ（ハートが切り札のとき）
    trump: () => pic(`<div class="pic-card">${row(['JC', 'JS', 'JH', 'JD'])}${note('ジャック（強い順）')}</div><span class="pic-arrow" aria-hidden="true">→</span><div class="pic-card">${row(['AH', 'TH', 'KH', 'QH', '9H', '8H', '7H'], 'pic-small')}${note('そのスートの札')}</div>${caption(['例：<b>ハート</b>のゲーム。左ほど強い', 'ジャックは、スートに関係なく<b>いつも切り札</b>', 'グランドはジャックだけ、ヌルは切り札なし'])}`),

    // トリック：ついていく・切り札で取る・ジャックが強い
    trick: () => {
        const a = [{ seat: 0, card: 'TC' }, { seat: 1, card: 'KC' }, { seat: 2, card: '7C' }];
        const b = [{ seat: 0, card: 'TC' }, { seat: 1, card: 'KC' }, { seat: 2, card: '7H' }];
        const c = [{ seat: 0, card: 'AH' }, { seat: 1, card: 'JD' }, { seat: 2, card: 'KH' }];
        const sceneOf = (trick, label) => {
            const win = trickWinner(trick, 'H');
            return `<div class="pic-card">${trick.map(t => `<span class="pic-play ${t.seat === win ? 'win' : ''}">${cardHtml(t.card)}</span>`).join('')}${note(label)}</div>`;
        };
        return pic(`${sceneOf(a, '同じスートの高い札')}${sceneOf(b, '切り札で取る')}${sceneOf(c, 'ジャックが強い')}${caption(['ハートが切り札のゲーム（上から出した順）', '出されたスートを持っていれば、それを出す', '持っていなければ何でもよい。切り札を出せば取れる', '一番強い人がトリックを取り、次を始める'])}`);
    },

    // ゲームの値：基本の点 × 倍率
    value: () => {
        const bases = [['D', 'ダイヤ'], ['H', 'ハート'], ['S', 'スペード'], ['C', 'クラブ']].map(([s, name]) => `<div class="pic-card"><span class="pic-base">${suitIcon(s)}${BASE[s]}</span>${note(name)}</div>`).join('');
        const mit = minGameValue('H', ['JC', 'JS', 'AH', 'TH', '9H', 'KD', '7D', '8C', 'QS', 'KS'], false);
        return pic(`${bases}<div class="pic-card"><span class="pic-base">${BASE.G}</span>${note('グランド')}</div><div class="pic-card"><span class="pic-base">${BASE.N}</span>${note('ヌル')}</div>${caption([`値 ＝ 基本の点 × 倍率`])}<div class="pic-break"></div><div class="pic-card">${row(['JC', 'JS'])}${note('ミット2')}</div>${arrow}<div class="pic-card"><span class="pic-formula">${BASE.H} × (2＋1) ＝ <b>${mit}</b></span>${note('ハートのゲーム')}</div>${caption(['倍率は「ミット／オーネ 何枚」に1を足す', '上のジャックが<b>クラブから続けて何枚あるか</b>（持っていなければ、続けて何枚ないか）', 'ハンド・シュナイダー・シュヴァルツは、それぞれ＋1'])}`);
    },

    // 勝ち・負け・ビッドの超過
    result: () => {
        const win = scoreDeal({ game: 'H', hand: false, bid: 24, spitzenCount: 2, points: 72, tricks: 6 });
        const lose = scoreDeal({ game: 'H', hand: false, bid: 24, spitzenCount: 2, points: 52, tricks: 4 });
        const over = scoreDeal({ game: 'H', hand: false, bid: 36, spitzenCount: 2, points: 75, tricks: 7 });
        const item = (label, r, text) => `<div class="pic-card"><span class="pic-score ${r.delta > 0 ? 'best' : ''}">${sign(r.delta)}</span>${note(label)}<span class="pic-sub">${text}</span></div>`;
        return pic(`${item('勝ち', win, `${win.points}点 → 値 ${win.value}`)}${item('負け', lose, `${lose.points}点 → 値の2倍を引く`)}${item('ビッド超過', over, `値 ${over.value} ＜ ビッド 36`)}${caption([`ハートのゲーム（ミット2・値 ${gameValueOf('H', { spitzenCount: 2 })}）`, `<b>${WIN_POINTS}点以上</b>で勝ち。勝てば値がもらえ、負ければ<b>値の2倍</b>を引かれる`, 'ビッドより値が小さいと、点数が足りていても負け'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic]?.() ?? ''; });
}
