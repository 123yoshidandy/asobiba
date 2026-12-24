/**
 * 画面の五十音の盤。列は左から あ・か・さ・た・な・は・ま・や・ら・わ
 * 「゛」「゜」「小」は切り替えのキーで、次の1文字だけに効く
 */

export const MODIFIERS = ['゛', '゜', '小'];

// 盤の列（上から下へ）
export const COLUMNS = [
    ['あ', 'い', 'う', 'え', 'お'],
    ['か', 'き', 'く', 'け', 'こ'],
    ['さ', 'し', 'す', 'せ', 'そ'],
    ['た', 'ち', 'つ', 'て', 'と'],
    ['な', 'に', 'ぬ', 'ね', 'の'],
    ['は', 'ひ', 'ふ', 'へ', 'ほ'],
    ['ま', 'み', 'む', 'め', 'も'],
    ['や', '゛', 'ゆ', '゜', 'よ'],
    ['ら', 'り', 'る', 'れ', 'ろ'],
    ['わ', 'を', 'ん', 'ー', '小']
];

const table = (from, to) => new Map([...from].map((c, i) => [c, [...to][i]]));
const MAPS = {
    '゛': table('かきくけこさしすせそたちつてとはひふへほ', 'がぎぐげござじずぜぞだぢづでどばびぶべぼ'),
    '゜': table('はひふへほ', 'ぱぴぷぺぽ'),
    '小': table('あいうえおつやゆよ', 'ぁぃぅぇぉっゃゅょ')
};

// 切り替え mod を入れたときに、キー base が打つ文字（打てなければ null）
export function keyChar(base, mod = null) {
    if (MODIFIERS.includes(base)) return null;
    return mod ? MAPS[mod]?.get(base) ?? null : base;
}

// 盤で打てる文字のすべて
export const KANA = new Set(COLUMNS.flat().flatMap((base) => [null, ...MODIFIERS].map((mod) => keyChar(base, mod))).filter(Boolean));
