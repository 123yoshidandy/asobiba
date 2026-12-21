/**
 * レギュレーション
 * カードは名前と効果で1種類として持ち、regulation には、その効果のカードのうち一番新しい版のマークを入れる
 * （同じ名前・同じ効果の再録がスタンダードにあれば、古いマークの版も使える、という公式の扱いに合わせる）
 * 基本エネルギーはマークがなく、どのレギュレーションでも使える
 *
 * デッキのフォーマット：standard（今のスタンダード。H・I・J）と extra（エクストラ。E・F・G も入れられる）
 */

// 今のスタンダードで使えるマーク。レギュレーションが変わったら、ここを直す
export const STANDARD_MARKS = ['H', 'I', 'J'];
// スタンダードから外れた、エクストラでだけ使えるマーク
export const EXTRA_MARKS = ['E', 'F', 'G'];

export const FORMATS = ['standard', 'extra'];
export const FORMAT_NAMES = { standard: 'スタンダード', extra: 'エクストラ' };

// フォーマットごとに使えるマーク（エクストラは、スタンダードのマークも使える）
export const FORMAT_MARKS = { standard: STANDARD_MARKS, extra: [...EXTRA_MARKS, ...STANDARD_MARKS] };

// 知らない値や、指定のないものは standard（前の版で保存したデッキ・操作の記録は、フォーマットを持たない）
export const normalizeFormat = format => (format === 'extra' ? 'extra' : 'standard');

export function isLegalIn(card, format = 'standard') {
    if (card.kind === 'energy' && card.basic) return true;
    return FORMAT_MARKS[normalizeFormat(format)].includes(card.regulation);
}

export const isStandardLegal = card => isLegalIn(card, 'standard');
