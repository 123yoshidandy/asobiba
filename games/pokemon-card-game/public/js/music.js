// 音（BGM は sound/bgm.js、効果音はこのゲームの sound.js と共通の sound/effects.js、再生エンジンは packages/sound の写しの sound/engine.mjs）
// 最初のタップ・クリック・キー入力のあとに鳴り始める。.sound-toggle のボタン1つで BGM と効果音をまとめて ON/OFF し、localStorage に保存する
// このゲームの効果音（sound.js）も、プレイヤーの効果音の設定に従う
import Sound from './sound/engine.mjs';
import './sound/effects.js';
import './sound/bgm.js';
import { setSoundEnabled, unlockSound } from './sound.js';

export const music = Sound.createPlayer({ library: 'pokemon-card-game', storageKey: 'pokemon-card-game.bgm' });
music.setup();
music.playBgm('battle');

Sound.bindToggle(music);
// 切り替えはボタンを押したとき（操作の中）なので、ON にしたらそのまま効果音も使えるようにする
music.onChange(settings => {
    setSoundEnabled(settings.effects);
    if (settings.effects) unlockSound();
});
setSoundEnabled(music.getSettings().effects);
