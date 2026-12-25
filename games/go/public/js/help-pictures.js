/**
 * 遊び方の図：盤と同じ部品（木目の #g-wood・石の #s-black / #s-white・コウの赤い四角）で、小さな盤の場面を描く
 * ui.js の renderHelp の文字列に ${pic('capture')} の形で入れる（docs/help-pictures.md）
 *   場面：capture / suicide / ko / score / pair
 */

// 小さな盤。rows の1文字が1点：X 黒・O 白・. 空き・A 黒（今打った石。金の輪）・x 打てない点（✕）・k コウで打てない点（赤い四角）・t 黒の地（小さな四角）
function mini(rows) {
    const h = rows.length;
    const w = rows[0].length;
    const lines = [];
    for (let i = 0; i < h; i++) lines.push(`M0.5 ${i + 0.5}H${w - 0.5}`);
    for (let i = 0; i < w; i++) lines.push(`M${i + 0.5} 0.5V${h - 0.5}`);
    const parts = rows.join('').split('').map((ch, i) => {
        const x = i % w, y = Math.floor(i / w);
        const cx = x + 0.5, cy = y + 0.5;
        const stone = (color) => `<use href="#s-${color}" x="${x + 0.05}" y="${y + 0.05}" width="0.9" height="0.9"/>`;
        if (ch === 'X') return stone('black');
        if (ch === 'O') return stone('white');
        if (ch === 'A') return stone('black') + `<circle cx="${cx}" cy="${cy}" r="0.2" fill="none" stroke="var(--gold-light)" stroke-width="0.08"/>`;
        if (ch === 'x') return `<path d="M${cx - 0.2} ${cy - 0.2}L${cx + 0.2} ${cy + 0.2}M${cx + 0.2} ${cy - 0.2}L${cx - 0.2} ${cy + 0.2}" stroke="var(--red)" stroke-width="0.1" stroke-linecap="round"/>`;
        if (ch === 'k') return `<rect x="${cx - 0.22}" y="${cy - 0.22}" width="0.44" height="0.44" fill="none" stroke="var(--red)" stroke-width="0.08"/>`;
        if (ch === 't') return `<rect x="${cx - 0.14}" y="${cy - 0.14}" width="0.28" height="0.28" fill="#1b1b1b"/>`;
        return '';
    }).join('');
    return `<svg viewBox="0 0 ${w} ${h}" style="width:${w * 24}px;height:${h * 24}px" aria-hidden="true"><rect width="${w}" height="${h}" rx="0.15" fill="url(#g-wood)"/><path d="${lines.join('')}" stroke="#3a2a14" stroke-width="0.04"/>${parts}</svg>`;
}

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const SCENES = {
    // 取る：まわりをすべてふさぐと取れる（金の輪が今打った石）
    capture: () => `<div class="pic">${panel(`${mini(['.X..', 'XOA.', '.X..'])}${arrow}${mini(['.X..', 'X.X.', '.X..'])}`)}${caption([
        '白のまわり（縦横）を黒でふさぐと、<b>白を取れる</b>',
        'つながった石は、まとめて取る'
    ])}</div>`,

    // 自殺手：まわりがすべてふさがれる点には打てない。ただし相手の石を取れるなら打てる
    suicide: () => `<div class="pic">${panel(mini(['.O..', 'OxO.', '.O..']))}${caption([
        '黒は✕の点に打てない（自殺手）',
        '打って相手の石を取れるなら打てる'
    ])}</div>`,

    // コウ：取り返すと同じ形に戻る点には、ほかに1手打つまで打てない
    ko: () => `<div class="pic">${panel(`${mini(['.XO.', 'XO.O', '.XO.'])}${arrow}${mini(['.XO.', 'XkAO', '.XO.'])}`)}${caption([
        '黒が白1子を取った直後、白は赤い四角に打てない',
        'ほかに1手打てば、取り返せる'
    ])}</div>`,

    // ペア碁：打つ順（黒1→白1→黒2→白2）
    pair: () => `<div class="pic">${panel(['black', 'white', 'black', 'white'].map((color, i) => `<svg viewBox="0 0 1 1" style="width:34px;height:34px" aria-hidden="true"><use href="#s-${color}" x="0.05" y="0.05" width="0.9" height="0.9"/><text x="0.5" y="0.66" text-anchor="middle" font-size="0.46" font-weight="800" fill="${color === 'black' ? '#fff' : '#222'}">${i < 2 ? 1 : 2}</text></svg>`).join(arrow))}${caption([
        '黒1 → 白1 → 黒2 → 白2 → 黒1 … の順に打つ',
        '味方と<b>相談はしない</b>'
    ])}</div>`,

    // 点の数え方：地（囲んだ空き点）＋アゲハマ
    score: () => `<div class="pic">${panel(mini(['ttX..', 'ttX..', 'XXX..', '.....']))}${caption([
        '黒が囲んだ空き点が<b>地</b>（4目）',
        '取った石（アゲハマ）が1個なら 4 + 1 = <b>5</b>',
        '白にはコミを足す'
    ])}</div>`
};

export const pic = (name) => SCENES[name]();
