/**
 * 札の絵（HTML と CSS）。数そのものが印なので、色が分からなくても遊べる
 */

export const tone = (v) => (v < 0 ? 'neg' : v === 0 ? 'zero' : v <= 4 ? 'low' : v <= 8 ? 'mid' : 'high');

// card：{ v, up }・null（消えた列）。tag が button なら押せる
export function cardHtml(card, { cls = '', attrs = '', label = '', tag = 'span' } = {}) {
    const type = tag === 'button' ? 'type="button"' : 'role="img"';
    const name = (text) => `aria-label="${label}${text}"`;
    if (!card) return `<span class="card gone ${cls}" role="img" ${name('消えた場所')}></span>`;
    if (!card.up) return `<${tag} ${type} class="card back ${cls}" ${attrs} ${name('伏せた札')}>?</${tag}>`;
    return `<${tag} ${type} class="card ${tone(card.v)} ${cls}" ${attrs} ${name(`${card.v}の札`)}>${card.v}</${tag}>`;
}
