// 文から作る特性（abilities-extra.js）。書き方ごとに、文のとおりに働くことを確かめる
import { describe, expect, it } from 'vitest';
import { arrange, makeCard, startedGame } from './helpers.js';
import { CARDS } from '../public/js/card-data.js';
import { CATALOG, LEGACY_IDS as C } from '../public/js/cards/catalog.js';
import { runCpuStep } from '../public/js/cpu-player.js';

const find=f=>CATALOG.find(c=>c.kind==='pokemon'&&CARDS[c.id].supported&&f(CARDS[c.id])).id;
const dragon=find(c=>c.type==='dragon'&&c.stage===0&&!c.rule), fire=find(c=>c.type==='fire'&&c.stage===0&&!c.rule), grass=find(c=>c.type==='grass'&&c.stage===0&&!c.rule&&c.name!=='コロトック'), V=find(c=>c.rule==='v'), VSTAR=find(c=>c.rule==='vstar'), VMAX=find(c=>c.rule==='vmax'), single=find(c=>c.strike==='single'&&c.name!=='ユキノオー'), rapid=find(c=>c.strike==='rapid'&&c.ability), rapidV=find(c=>c.strike==='rapid'&&c.rule==='v'), basicV=find(c=>c.rule==='v'&&c.stage===0), plainBasic=find(c=>c.stage===0&&!c.rule&&c.type==='colorless'&&!c.ability), basicAb=find(c=>c.stage===0&&c.ability&&c.ability.type!=='unknown'&&c.rule==='v'), stad=CATALOG.find(c=>c.trainerType==='stadium').id, metal='basic-metal-energy', water='basic-water-energy';


const t = (label, id, fn) => it(label, () => {
    const g = startedGame(1);
    g.turn = 4;
    g.players.forEach(p => { p.turnsTaken = 2; });
    const me = g.current, opp = 1 - me;
    const set = (active, bench = [], o = { active: plainBasic }, ob = []) => {
        const P = arrange(g, me, { active, bench, hand: [], deck: Array(10).fill(water), prizes: Array(6).fill(water) });
        const O = arrange(g, opp, { active: o.active, bench: ob, hand: [], deck: Array(10).fill(water), prizes: Array(6).fill(water) });
        P.discard = []; O.discard = []; P.lostZone = [];
        return { P, O };
    };
    const [got, want] = fn(g, id, set);
    expect(got).toEqual(want);
});
const taken=(g,att,tg)=>g.hookSum('damageTaken',{attacker:att},tg), prev=(g,att,tg)=>Boolean(g.hookAny('preventDamage',{attacker:att},tg)), dealt=(g,att,tg)=>g.hookSum('damageDealt',{attacker:att},tg);
// 番に使う
const use=(g,id,P,pk)=>{const ab=CARDS[id].ability; if(ab.canUse&&!ab.canUse(g,P,pk))return false; g.run(null,()=>g.withSource({player:P,kind:'ability',card:CARDS[id],pokemon:pk},()=>ab.use(g,P,pk))); g.players.forEach(p=>p.isCPU=true); let i=0; while(g.pendingPrompt&&i++<40)runCpuStep(g); return true};
const ids=(g,l)=>l.map(i=>i.id);

describe('文から作る特性', () => {
    t('ドラゴン軽減', 'S10a-020', (g, id, set) => {const {P,O}=set(id,[],{active:dragon});const a=taken(g,O.active,P.active);set(id,[],{active:fire});return [[a,taken(g,g.players[1-g.current].active,g.players[g.current].active)],[-30,0]]});
    t('はがねのおやど', 'S10a-055', (g, id, set) => {const {P,O}=set(id,[{id:grass,energies:[metal]},{id:grass}],{active:V});return [[prev(g,O.active,P.bench[0]),prev(g,O.active,P.bench[1])],[true,false]]});
    t('G最大HP', 'S10P-005', (g, id, set) => {const {P}=set(id,[grass,fire,id]);return [[g.maxHp(P.bench[0])-CARDS[grass].hp,g.maxHp(P.bench[1])-CARDS[fire].hp,g.maxHp(P.active)-CARDS[id].hp],[40,0,0]]});
    t('ベンチでにげる-2', 'S10P-043', (g, id, set) => {const {P}=set('SV2a-202',[id]);return [g.retreatCost(P.active),CARDS['SV2a-202'].retreat-2]});
    t('V軽減', 'S10P-047', (g, id, set) => {const {P,O}=set(id,[grass],{active:V});const a=taken(g,O.active,P.bench[0]);O.active=g.players[g.current].bench[0];return [[a,taken(g,O.active,P.active)],[-30,0]]});
    t('炎を受けない', 'S10P-049', (g, id, set) => {const {P,O}=set(id,[],{active:fire});const a=prev(g,O.active,P.active);const x=set(id,[],{active:dragon});return [[a,prev(g,x.O.active,x.P.active)],[true,false]]});
    t('ロスト4枚', 'S11-033', (g, id, set) => {const {P}=set(id);const c={cost:['water','colorless']};const a=g.attackCost(P.active,c).length;P.lostZone=Array(4).fill(makeCard(g,water));return [[a,g.attackCost(P.active,c).length],[2,0]]});
    t('VSTARコスト+1', 'S12-007', (g, id, set) => {const {O}=set(id,[id],{active:VSTAR});const a=g.attackCost(O.active,{cost:['water']}).length;const x=set(id,[],{active:V});return [[a,g.attackCost(x.O.active,{cost:['water']}).length],[2,1]]});
    t('ベンチは受けない', 'S12-037', (g, id, set) => {const {P,O}=set(id,[id]);return [[prev(g,O.active,P.active),prev(g,O.active,P.bench[0])],[false,true]]});
    t('草に+60', 'S5R-059', (g, id, set) => {const {P,O}=set(id,[],{active:grass});const a=dealt(g,P.active,O.active);const x=set(id,[],{active:fire});return [[a,dealt(g,x.P.active,x.O.active)],[60,0]]});
    t('いちげきHP+50', 'S6H-002', (g, id, set) => {const {P}=set(id,[single,grass]);return [[g.maxHp(P.bench[0])-CARDS[single].hp,g.maxHp(P.bench[1])-CARDS[grass].hp],[CARDS[single].strike==='single'?50:0,0]]});
    t('スタジアム8枚', 'S6H-019', (g, id, set) => {const {P}=set(id);const c={cost:['water']};const a=g.attackCost(P.active,c).length;P.discard=Array.from({length:8},()=>makeCard(g,stad));return [[a,g.attackCost(P.active,c).length],[1,0]]});
    t('どくにげる+1', 'S9-061', (g, id, set) => {const {O}=set(id,[],{active:'SV2a-202'});const a=g.retreatCost(O.active);O.active.poisoned=true;return [g.retreatCost(O.active)-a,1]});
    t('いちげき+【無】', 'S8-024', (g, id, set) => {const {O}=set(id,[],{active:single});return [g.attackCost(O.active,{cost:['water']}),['water','colorless']]});
    t('れんげき特性なし', 'S8-025', (g, id, set) => {const {P,O}=set(id,[],{active:rapid});return [g.abilitySuppressed(O.active),true]});
    t('れんげきベンチV+30', 'S8b-203', (g, id, set) => {const {P,O}=set(id,[rapidV,id],{active:plainBasic},[basicV]);return [[dealt(g,P.bench[0],O.bench[0]),dealt(g,P.bench[0],O.active)],[30,0]]});
    t('VMAX-30', 'S8-037', (g, id, set) => {const fusion=find(c=>c.strike==='fusion'&&c.stage===0);const {P,O}=set(id,[],{active:VMAX});const a=g.maxHp(O.active)-CARDS[VMAX].hp;return [a,CARDS[id].strike==='fusion'?-30:0]});
    t('VMAXいればコスト-3', 'S9a-050', (g, id, set) => {const {P}=set(id,[],{active:VMAX});return [g.attackCost(P.active,{cost:['water','colorless','colorless','colorless','colorless']}),['water','colorless']]});
    t('V受けない', 'S9a-058', (g, id, set) => {const {P,O}=set(id,[],{active:V});const a=prev(g,O.active,P.active);const x=set(id);return [[a,prev(g,x.O.active,x.P.active)],[true,false]]});
    t('ベンチから+30(たね)', 'SV1S-058', (g, id, set) => {const {P,O}=set(grass,[id]);return [dealt(g,P.active,O.active),30]});
    t('ガラガラ+30', 'SV2a-104', (g, id, set) => {const gara=find(c=>c.name==='ガラガラ');const {P,O}=set(gara,[id]);return [dealt(g,P.active,O.active),30]});
    t('たね軽減-20', 'S9-071', (g, id, set) => {const {P,O}=set(id,[grass,'M1S-022']);return [[taken(g,O.active,P.bench[0]),taken(g,O.active,P.bench[1])],[-20,0]]});
    t('同数なら受けない', 'SV2a-179', (g, id, set) => {const {P,O}=set({id,energies:[water]},[],{active:{id:plainBasic,energies:[water]}});const a=prev(g,O.active,P.active);O.active.energies=[];return [[a,prev(g,O.active,P.active)],[true,false]]});
    t('まんたん-80', 'SV4K-079', (g, id, set) => {const {P,O}=set(id);const a=taken(g,O.active,P.active);P.active.damage=10;return [[a,taken(g,O.active,P.active)],[-80,0]]});
    t('残りHP40使えない', 'SV4M-019', (g, id, set) => {const {O}=set(id);const a=Boolean(g.hookAny('blockAttack',O,O.active,{}));O.active.damage=g.maxHp(O.active)-40;return [[a,Boolean(g.hookAny('blockAttack',O,O.active,{}))],[false,true]]});
    t('スタジアムでワザ不可', 'S7D-052', (g, id, set) => {const {P}=set(id);const a=Boolean(g.hookAny('blockAttack',P,P.active,{}));g.stadium={inst:makeCard(g,stad),owner:0};return [[a,Boolean(g.hookAny('blockAttack',P,P.active,{}))],[false,true]]});
    t('後攻最初の進化', 'SV2a-021', (g, id, set) => {const {P}=set(id);const a=Boolean(g.hookAny('allowEarlyEvolve',P,P.active,{}));g.turn=2;return [[a,Boolean(g.hookAny('allowEarlyEvolve',P,P.active,{}))],[false,true]]});
    t('たねVの特性なし', 'SV2D-028', (g, id, set) => {const {O}=set(id,[],{active:basicAb});return [g.abilitySuppressed(O.active),true]});
    t('コインで受けない', 'M4-117', (g, id, set) => {const {P,O}=set(id);let k=0;for(let i=0;i<40;i++)if(prev(g,O.active,P.active))k++;return [k>5&&k<35,true]});
    t('6枚まで引く', 'S10a-006', (g, id, set) => {const {P}=set(id);P.hand=[makeCard(g,water)];use(g,id,P,P.active);return [P.hand.length,6]});
    t('5枚まで引く', 'S9-082', (g, id, set) => {const {P}=set(id);use(g,id,P,P.active);return [P.hand.length,5]});
    t('りゅうのひほう', 'S10P-051', (g, id, set) => {const {P}=set(id);use(g,id,P,P.active);return [P.hand.length,4]});
    t('山札6枚のM', 'S10D-046', (g, id, set) => {const {P}=set(id);P.deck=[metal,metal,water,water,water,water,metal].map(x=>makeCard(g,x));use(g,id,P,P.active);return [[P.active.energies.length,P.deck.length],[2,5]]});
    t('基本3枚見てつける', 'SV2a-044', (g, id, set) => {const {P}=set(id);use(g,id,P,P.active);return [[P.active.energies.length,P.deck.length],[3,7]]});
    t('こだいのえいち', 'S10D-054', (g, id, set) => {const names=['レジロック','レジアイス','レジスチル','レジエレキ','レジドラゴ'].map(n=>CATALOG.find(c=>c.name===n&&CARDS[c.id].supported)?.id);if(names.some(x=>!x))return ['missing','ok'];const {P}=set(names[0],[id,...names.slice(1)].slice(0,5));P.discard=[water,water,water,water].map(x=>makeCard(g,x));const ok=use(g,id,P,P.bench[0]);return [[ok,P.discard.length],[true,1]]});
    t('うみのばんそう', 'S11-027', (g, id, set) => {const sw=find(c=>c.attacks.some(a=>a.name==='きままにおよぐ'));const {P}=set(id,[sw]);P.hand=[makeCard(g,water)];use(g,id,P,P.active);return [P.bench[0].energies.length,1]});
    t('ピッピ全員', 'S10a-019', (g, id, set) => {const p=CATALOG.find(c=>c.name==='ピッピ'&&CARDS[c.id].supported).id;const {P}=set(id,[p,p]);P.deck=Array(5).fill('basic-psychic-energy').map(x=>makeCard(g,x));use(g,id,P,P.active);return [P.bench.map(b=>b.energies.length),[1,1]]});
    t('特殊エネルギー2', 'S12-083', (g, id, set) => {const sp=CATALOG.find(c=>c.kind==='energy'&&!CARDS[c.id].basic).id;const {P}=set(id);P.deck=[sp,sp,water].map(x=>makeCard(g,x));use(g,id,P,P.active);return [P.active.energies.length>=1,true]});
    t('グッズ', 'S12a-183', (g, id, set) => {const {P}=set(id);P.deck=[C.potion,water,water].map(x=>makeCard(g,x));use(g,id,P,P.active);return [[P.hand.length,P.deck.length],[1,2]]});
    t('れんげきサーチ', 'S5R-089', (g, id, set) => {const {P}=set(id);P.deck=[rapid,water].map(x=>makeCard(g,x));use(g,id,P,P.active);return [P.hand.map(i=>i.id),[rapid]]});
    t('草ポケモン', 'S9-007', (g, id, set) => {const {P}=set(id);P.deck=[fire,grass].map(x=>makeCard(g,x));use(g,id,P,P.active);return [P.hand.map(i=>i.id),[grass]]});
    t('タンデムL', 'SV4a-358', (g, id, set) => {const l=find(c=>c.type==='lightning'&&c.stage===0);const {P}=set(id);P.deck=[l,l,fire].map(x=>makeCard(g,x));use(g,id,P,P.active);return [P.bench.length,2]});
    t('手札にあるなら', 'S8-027', (g, id, set) => {const {P}=set(grass);P.hand=[makeCard(g,id)];const ab=CARDS[id].ability;g.run(null,()=>ab.use(g,P,P.hand[0]));return [[P.hand.map(i=>i.id),P.deck.at(-1).id===id],[[water],true]]});
    t('どくぬま', 'SV1a-054', (g, id, set) => {const {P,O}=set(id);g.stadium={inst:makeCard(g,stad),owner:0};use(g,id,P,P.active);return [O.active.poisoned,true]});
    t('ブーストエナジー', 'SV4K-077', (g, id, set) => {const tool=CATALOG.find(c=>c.name==='ブーストエナジー 古代')?.id;const {P,O}=set({id,tool});use(g,id,P,P.active);return [[O.active.poisoned,P.active.poisoned],[true,false]]});
    t('進化HP20', 'SV1a-016', (g, id, set) => {const {P}=set({id:'M1S-022',damage:50},[id]);use(g,id,P,P.bench[0]);return [P.active.damage,30]});
    t('特殊状態回復', 'SV1V-060', (g, id, set) => {const {P}=set(id);P.active.poisoned=true;use(g,id,P,P.active);return [P.active.poisoned,false]});
    t('スタジアムトラッシュ', 'S7D-016', (g, id, set) => {const {P}=set(id);g.stadium={inst:makeCard(g,stad),owner:1-g.current};use(g,id,P,P.active);return [g.stadium,null]});
    t('+100たね', 'S7D-004', (g, id, set) => {const {P,O}=set(id,[grass]);use(g,id,P,P.active);return [[dealt(g,P.bench[0],O.active),dealt(g,O.active,P.active)],[100,0]]});
    t('コインでマヒ', 'S11-040', (g, id, set) => {const {P,O}=set(id);let hit=0;for(let i=0;i<20;i++){use(g,id,P,P.active);if(O.active.rotation==='paralyzed')hit++;O.active.rotation=null}return [hit>2&&hit<18,true]});
    t('手札にエネ(このポケモン交代)', 'SV3a-070', (g, id, set) => {const {P}=set(plainBasic,[id]);const e=makeCard(g,water);P.bench[0].energies.push(e);const bench=P.bench[0];g.players.forEach(p=>p.isCPU=true);g.run(null,()=>g.hookAll('onAttachEnergy',P,bench,e));let i=0;while(g.pendingPrompt&&i++<10)runCpuStep(g);return [P.active===bench,true]});
    t('エネ集め', 'SV4M-069', (g, id, set) => {const {P}=set(id,[{id:grass,energies:[water,water]}]);use(g,id,P,P.active);return [[P.active.energies.length,P.bench[0].energies.length],[2,0]]});
    t('ポケモンVにたおされてもサイドなし', 'S11-012', (g, id, set) => {
        const hitter = find(c => c.rule === 'v' && c.stage === 0 && c.attacks[0].damage > 0 && !c.attacks[0].text);
        const normal = find(c => !c.rule && c.stage === 0 && !c.ability && c.attacks[0].damage > 0 && !c.attacks[0].text);
        const takenPrizes = attackerId => {
            const game = startedGame(1);
            const me = game.current;
            game.turn = 4;
            const P = arrange(game, me, { active: { id: attackerId, energies: Array(5).fill(water) }, bench: [], prizes: Array(6).fill(water) });
            const O = arrange(game, 1 - me, { active: { id, damage: CARDS[id].hp - 10 }, bench: [plainBasic], prizes: Array(6).fill(water) });
            P.active.energies = CARDS[attackerId].attacks[0].cost.map(type => makeCard(game, `basic-${type === 'colorless' ? 'water' : type}-energy`));
            game.applyCommand(me, { type: 'attack', index: 0 });
            return [O.active === null || game.topCard(O.active).id !== id, 6 - P.prizes.length];
        };
        return [[takenPrizes(hitter), takenPrizes(normal)[1]], [[true, 0], 1]];
    });
    t('こんらん中だけコインで受けない', 'SV4K-058', (g, id, set) => {const {P,O}=set(id);const count=()=>{let k=0;for(let i=0;i<40;i++)if(prev(g,O.active,P.active))k++;return k};const a=count();P.active.rotation='confused';const b=count();return [[a,b>5&&b<35],[0,true]]});
});
