// 入口のページの詳しい表示：札の左上の「?」を押すと、説明・人数・時間・難しさ・分類と「遊ぶ」を出す。札を押すとゲームが開く動きは変えない
// ダイアログのマークアップと見た目は build-site.mjs。説明の文は descriptions.json（build-site.mjs が作る）を、使うときに読む
import { playersText, minutesText } from './card-info.js';
import { WEIGHT_LABELS } from './filter.js';

// cards は page.js の札の一覧（{ li, players, minutes, genres, subs, variants, weightLevel }）
export const createInfo = ({ cards, fetchImpl = globalThis.fetch?.bind(globalThis) }) => {
    let loaded = null;
    // 読めなければ、次に呼んだときに読み直す
    const load = () => {
        loaded ??= fetchImpl(new URL('./descriptions.json', import.meta.url))
            .then((response) => { if (!response.ok) throw new Error(String(response.status)); return response.json(); })
            .catch((error) => { loaded = null; throw error; });
        return loaded;
    };

    const dialog = document.getElementById('info-dialog');
    const $ = (id) => document.getElementById(id);
    let current = null;
    let opener = null;

    const row = (term, text) => {
        if (!text) return [];
        const dt = document.createElement('dt');
        dt.textContent = term;
        const dd = document.createElement('dd');
        dd.textContent = text;
        return [dt, dd];
    };

    const show = (card, button) => {
        const game = card.li.dataset.game;
        current = game;
        opener = button;
        $('info-title').textContent = card.li.querySelector('.name').textContent;
        const icon = card.li.querySelector('img')?.getAttribute('src');
        $('info-icon').hidden = !icon;
        if (icon) $('info-icon').src = icon;
        // 「ボードゲーム以外」は絞り込み用なので、出さない
        const kinds = [...card.genres.filter((genre) => genre !== 'ボードゲーム以外'), ...card.subs];
        $('info-list').replaceChildren(...[
            row('人数', playersText(card.players)),
            row('時間', minutesText(card.minutes)),
            row('難しさ', WEIGHT_LABELS[card.weightLevel] ?? ''),
            row('分類', kinds.join('・')),
            row('遊び方', card.variants.join('・')),
            row('オンライン', card.li.dataset.online ? '対戦できます' : '')
        ].flat());
        $('info-play').href = card.li.querySelector('a').getAttribute('href');
        const desc = $('info-desc');
        desc.textContent = '説明を読み込んでいます…';
        dialog.showModal();
        $('info-close').focus();
        load().then((all) => {
            if (current === game) desc.textContent = all[game] ?? '';
        }).catch(() => {
            if (current === game) desc.textContent = '説明を読み込めませんでした。つながってから、もう一度開いてください';
        });
    };

    for (const card of cards) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'info';
        button.setAttribute('aria-label', `${card.li.querySelector('.name').textContent} の説明`);
        button.setAttribute('aria-haspopup', 'dialog');
        const mark = document.createElement('span');
        mark.textContent = '?';
        mark.setAttribute('aria-hidden', 'true');
        button.append(mark);
        button.addEventListener('click', () => show(card, button));
        card.li.append(button);
    }
    $('info-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { current = null; opener?.focus(); });

    return { load };
};
