export const WORD = ['П','р','и','в','і','т'] as const
export type Letter = typeof WORD[number]
export const AUDIO: Record<Letter, number> = { П:3, р:4, и:5, в:6, і:7, т:8 }
export const STORAGE = 'yuzu.work096.replacement.v1'
export type Kind = 'arrival'|'greeting'|'teach'|'compare'|'guided'|'retrieve'|'supported'|'reduced'|'context'|'closure'|'end'
export type Move = { id:string; step:number; kind:Kind; target?:Letter; choices?:Letter[] }
const pair = (step:number, a:Letter,b:Letter):Move[] => [
 {id:'teach-'+a,step,kind:'teach',target:a},
 {id:'teach-'+b,step,kind:'teach',target:b},
 ...(step===3?[{id:'compare',step,kind:'compare'} as Move]:[]),
 {id:'guided-'+a,step,kind:'guided',target:a,choices:[b,a]},
 {id:'guided-'+b,step,kind:'guided',target:b,choices:[b,a]},
 {id:'retrieve-'+a,step,kind:'retrieve',target:a,choices:step===4?['р','т','и','в','П','і']:[a,b]},
 {id:'retrieve-'+b,step,kind:'retrieve',target:b,choices:step===4?['в','і','П','т','р','и']:[a,b]},
]
export const MOVES:Move[] = [
 {id:'arrival',step:1,kind:'arrival'}, {id:'greeting',step:1,kind:'greeting'},
 ...pair(2,'П','р'), ...pair(3,'и','і'), ...pair(4,'в','т'),
 {id:'supported',step:5,kind:'supported'}, {id:'reduced',step:6,kind:'reduced'},
 {id:'context',step:7,kind:'context'}, {id:'closure',step:8,kind:'closure'},
 {id:'end',step:8,kind:'end'},
]
export type Phase='initial'|'required'|'assisted'|'practice-required'|'post-practice'|'terminal'|'complete'
export type Classification='guided'|'model-based'|'independent-first'|'independent-retry'|'assisted'|'post-supported'
export type Attempt={id:string;episode:string;response:string;correct:boolean;classification:Classification}
export type ChildKind='help'|'practice'|'terminal'
export type Item = {
 phase:Phase; feedback:'idle'|'correct'|'incorrect'|'neutral'; attempts:Attempt[]; independentErrors:number;
 requested:boolean; helpClosed:boolean; exposures:string[]; practiceEntered:boolean; practiceCompleted:boolean;
 returnUsed:boolean; outcome:'none'|'correct'|'supported-completion'; draft:Letter[]; bank:Letter[];
 heard:string[]; childDraft:Letter[]; childErrors:number; practiceResponses:{response:string;correct:boolean;kind:ChildKind}[]; childDone:boolean; childBeat:number;
 childHeard:string[]; response:string; episode:string;
}
export type Session={version:1;cursor:number;items:Record<string,Item>;completed:string[];child:{id:string;kind:ChildKind}|null}
export function shuffled(seed:Letter[]= [...WORD]):Letter[]{
 const a=[...seed]; for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j]!,a[i]!]}
 return a.join('')===WORD.join('')?[a[1]!,a[0]!,...a.slice(2)]:a
}
export function blank(id:string):Item{return {phase:'initial',feedback:'idle',attempts:[],independentErrors:0,requested:false,helpClosed:false,exposures:[],practiceEntered:false,practiceCompleted:false,returnUsed:false,outcome:'none',draft:[],bank:shuffled(),heard:[],childDraft:[],childErrors:0,practiceResponses:[],childDone:false,childBeat:0,childHeard:[],response:'',episode:id+'-1'}}
export function fresh():Session{
 const items=Object.fromEntries(MOVES.map(m=>[m.id,blank(m.id)]))
 if(items.supported!.bank.join('')===items.reduced!.bank.join('')){const a=items.reduced!.bank;[a[0],a[1]]=[a[1]!,a[0]!];if(a.join('')===WORD.join(''))[a[2],a[3]]=[a[3]!,a[2]!]}
 return {version:1,cursor:0,items,completed:[],child:null}
}
export function load(raw:string|null):Session{
 try{const s=JSON.parse(raw??'null') as Session;if(s?.version===1&&Number.isInteger(s.cursor)&&MOVES[s.cursor]&&MOVES.every(m=>s.items?.[m.id])&&Array.isArray(s.completed))return s}catch{/* fresh */}
 return fresh()
}
export function eligible(m:Move){return ['retrieve','reduced','context'].includes(m.kind)}
export function canAnswer(i:Item){return i.outcome==='none'&&['initial','assisted','post-practice'].includes(i.phase)}
export function submit(i:Item,m:Move,response:string,correct:boolean):Item{
 if(!canAnswer(i))return i
 const classification:Classification=m.kind==='guided'?'guided':m.kind==='supported'?'model-based':i.phase==='post-practice'?'post-supported':i.phase==='assisted'?'assisted':i.attempts.length?'independent-retry':'independent-first'
 const attempt:Attempt={id:m.id+'-'+(i.attempts.length+1),episode:i.episode,response,correct,classification}
 let n:Item={...i,response,attempts:[...i.attempts,attempt],feedback:correct?'correct':'incorrect'}
 if(correct)return {...n,phase:'complete',outcome:'correct'}
 if(!eligible(m)){
  if(n.attempts.length>=2)return {...n,phase:'terminal'}
  return n
 }
 if(i.phase==='post-practice')return {...n,phase:'terminal',returnUsed:true}
 if(i.phase==='assisted')return {...n,phase:'practice-required'}
 const independentErrors=i.independentErrors+1
 return {...n,independentErrors,phase:independentErrors>=2?'required':'initial'}
}
export function openChild(i:Item,m:Move,kind:ChildKind):Item{
 const reset=(kind==='practice'&&!i.practiceEntered)||(kind==='terminal'&&!i.exposures.includes('guided-completion'))
 const source=kind==='help'?(m.kind==='context'?'original-greeting':m.step===3?'vowel-pair':'letter-in-word'):kind==='practice'?(m.kind==='reduced'?'supported-build':m.kind==='context'?'social-timing':'guided-match'):'guided-completion'
 return {...i,requested:i.requested||kind==='help'||(kind==='practice'&&m.kind==='reduced'),
 exposures:kind==='help'&&m.kind==='context'?i.exposures:i.exposures.includes(source)?i.exposures:[...i.exposures,source],
 practiceEntered:i.practiceEntered||kind==='practice',
 helpClosed:kind==='help'?false:i.helpClosed,phase:kind==='help'?(m.kind==='context'?i.phase:'assisted'):kind==='practice'?'practice-required':'terminal',
 childDone:reset?false:i.childDone,childErrors:reset?0:i.childErrors,
 childDraft:reset?[]:i.childDraft,
 childHeard:reset?[]:i.childHeard,
 childBeat:reset?0:i.childBeat}
}
export function exposeContextHelp(i:Item):Item{return i.exposures.includes('original-greeting')?i:{...i,phase:'assisted',exposures:[...i.exposures,'original-greeting']}}
export function finishChild(i:Item,kind:ChildKind):Item{
 if(kind==='help')return i.phase==='assisted'?{...i,helpClosed:true,feedback:'idle',draft:[],response:''}:{...i,helpClosed:true}
 if(!i.childDone)return i
 if(kind==='terminal')return {...i,phase:'complete',feedback:'neutral',outcome:'supported-completion',draft:i.childDraft.length===6?[...i.childDraft]:i.draft}
 return {...i,phase:'post-practice',feedback:'idle',practiceCompleted:true,returnUsed:true,draft:[],response:'',childDraft:[],childDone:false,childErrors:0,childBeat:0,childHeard:[]}
}
export function update(s:Session,patch:Partial<Item>):Session{
 const id=MOVES[s.cursor]!.id;return {...s,items:{...s.items,[id]:{...s.items[id]!,...patch}}}
}
export function advance(s:Session):Session{
 const id=MOVES[s.cursor]!.id;return {...s,cursor:Math.min(s.cursor+1,MOVES.length-1),child:null,completed:s.completed.includes(id)?s.completed:[...s.completed,id]}
}
