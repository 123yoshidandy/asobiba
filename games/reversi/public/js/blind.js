// packages/ui-parts 0.2.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
/**
 * 目隠し（石の見せ方だけの設定。ルール・記録・CPU は変わらない。CPU は盤面を見て打つ）
 *   off：すべて見える
 *   latest：直前の手だけ見える（置いた直後だけ）
 *   rival：自分の石は見えたまま、相手は直前の手だけ見える（CPU 戦だけ）
 * 終わったら全部見せる。オンラインでは使わない（相手の端末にも盤面がそのまま届くため）
 */

export const BLIND_MODES = ['off', 'latest', 'rival'];
export const BLIND_LABELS = { off: '目隠しなし', latest: '直前だけ見える', rival: '相手を隠す' };

export const normalizeBlind = (value) => (BLIND_MODES.includes(value) ? value : 'off');

// 選べる種類。2人で1台のときは「相手」が決まらないので、相手を隠すは選べない
export const blindChoices = (twoPlayers) => (twoPlayers ? ['off', 'latest'] : BLIND_MODES);

// 目のボタンを押したときの次の種類
export function nextBlind(mode, twoPlayers) {
    const choices = blindChoices(twoPlayers);
    return choices[(choices.indexOf(mode) + 1) % choices.length];
}

// いまの場面で実際に使う目隠し
export function activeBlind(setting, { over = false, online = false, twoPlayers = false } = {}) {
    const mode = normalizeBlind(setting);
    if (over || online) return 'off';
    return twoPlayers && mode === 'rival' ? 'latest' : mode;
}

// その石を見せるか。mine：見ている人の石。latest：直前の手の石
export const stoneVisible = (mode, { mine = false, latest = false } = {}) => mode === 'off' || latest || (mode === 'rival' && mine);
