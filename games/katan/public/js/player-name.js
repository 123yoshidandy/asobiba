/**
 * 名前の初期値
 * ローカル対戦の1人目の既定名「あなた」は、オンラインでは他の人に見える名前にならないよう使わない
 */

export const LOCAL_SELF_NAME = 'あなた';

// オンラインの名前欄の初期値：前回の部屋の名前 → ログイン名 → 前回のローカル設定の名前（「あなた」は除く）
export function onlineDefaultName({ sessionName = '', user = '', savedName = '' } = {}) {
    const saved = savedName === LOCAL_SELF_NAME ? '' : savedName;
    return sessionName || user || saved || '';
}
