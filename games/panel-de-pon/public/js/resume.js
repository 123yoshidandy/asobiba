// 対戦の途中の盤面の控え（読み込み直しても続きから遊ぶため。DOM に依存しない）
// match は { room, matchId, seed, playerId }。全部が同じ対戦の控えだけを読む

export const RESUME_KEY = 'panel-de-pon.versus';

const sameMatch = (a, b) => ['room', 'matchId', 'seed', 'playerId'].every(key => a?.[key] === b?.[key]);

// lost は、ゲームオーバーになって結果を待っている印
export function saveResume(storage, match, state, lost = false) {
    try {
        storage.setItem(RESUME_KEY, JSON.stringify({ match, state, lost }));
    } catch {
        // 書けなければ、古い控えも残さない（古い盤面から再開させない）
        clearResume(storage);
    }
}

// 同じ対戦の控え { state, lost }。なければ・壊れていれば null
export function loadResume(storage, match) {
    try {
        const saved = JSON.parse(storage.getItem(RESUME_KEY));
        return sameMatch(saved?.match, match) && saved.state ? { state: saved.state, lost: saved.lost === true } : null;
    } catch {
        return null;
    }
}

export function clearResume(storage) {
    try {
        storage.removeItem(RESUME_KEY);
    } catch {
        // 使えない端末では、控えそのものがない
    }
}
