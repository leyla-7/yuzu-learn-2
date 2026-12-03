import { useEffect, useRef, useState } from 'react'
import { AUDIO, WORD, MOVES, STORAGE, load, fresh, update, advance, eligible, canAnswer, submit, openChild, finishChild, exposeContextHelp, type Letter, type Move, type Item, type Session, type ChildKind } from './replacement-model'

const ANCHOR='/media/lesson1/L1-01_anchor_greeting.webp'
const SPRITE='/media/lesson1/L1-07_context_sprite.webp'
const labels=['One person is reading as another approaches.','The two people face one another; one raises a hand.','The two people are sitting together looking at a phone.']
const word=WORD.join('')
function read(){try{return typeof window==='undefined'?fresh():load(localStorage.getItem(STORAGE))}catch{return fresh()}}
function save(s:Session){localStorage.setItem(STORAGE,JSON.stringify(s))}
function Audio({n,id,heard,onHeard,onFault,initialReplay=false,label}:{n:number;id:string;heard:boolean;onHeard:()=>void;onFault:(failed:boolean)=>void;initialReplay?:boolean;label?:string}){
 const ref=useRef<HTMLAudioElement>(null), button=useRef<HTMLButtonElement>(null)
 const [status,setStatus]=useState<'idle'|'playing'|'error'>('idle')
 const alive=useRef(true), restoreFocus=useRef(false)
 useEffect(()=>{if(status==='idle'&&restoreFocus.current){restoreFocus.current=false;button.current?.focus()}},[status])
 useEffect(()=>{alive.current=true;const el=ref.current;return()=>{alive.current=false;el?.pause();onFault(false)}},[])
 async function play(retry=false){
  const el=ref.current;if(!el||status==='playing')return
  restoreFocus.current=retry;setStatus('playing');onFault(true)
  try{
   el.src='/audio/lesson1/'+n+'.m4a';el.load()
   await new Promise<void>((resolve,reject)=>{
    const done=()=>{clean();resolve()},fail=()=>{clean();reject(new Error('audio'))}
    const clean=()=>{el.removeEventListener('ended',done);el.removeEventListener('error',fail)}
    el.addEventListener('ended',done);el.addEventListener('error',fail);void el.play().catch(fail)
   })
   if(!alive.current)return
   onHeard();setStatus('idle');onFault(false)
  }catch{if(alive.current){setStatus('error');onFault(true)}}
 }
 const action=heard||initialReplay?'Replay':'Listen'
 return <div className="audio-wrap">
  <button type="button" ref={button} className="audio-button" data-audio={id} disabled={status==='playing'} aria-label={label?action+' '+label:undefined} onClick={()=>void play()}><span className="audio-symbol" aria-hidden="true">▶</span>{action}</button>
  <audio ref={ref} data-media={id} preload="none" hidden/>
  {status==='error'&&<div className="technical-error" role="alert"><button className="text-button" onClick={()=>void play(true)}>Retry audio</button><button className="text-button" onClick={()=>location.reload()}>Reload step</button></div>}
 </div>
}
function FocusWord({target}:{target:Letter}){return <div className="word-focus" lang="uk">{WORD.map(l=><span key={l} className={l===target?'highlight':''}>{l}</span>)}</div>}
function LetterForm({l}:{l:Letter}){return <span lang="uk">{l==='П'?'П / п':l}</span>}
function Scene({arrival=false,onFault,onDecoded}:{arrival?:boolean;onFault:(bad:boolean)=>void;onDecoded?:()=>void}){
 const [failed,setFailed]=useState(false), ref=useRef<HTMLImageElement>(null)
 useEffect(()=>{
  let active=true;onFault(true)
  void ref.current?.decode().then(()=>{if(active){setFailed(false);onFault(false);onDecoded?.()}},()=>{if(active){setFailed(true);onFault(true)}})
  return()=>{active=false;onFault(false)}
 },[arrival])
 return <div className={'scene '+(arrival?'arrival':'greeting')}><img ref={ref} src={ANCHOR} alt={arrival?'A woman walking along the path toward a doorway.':'Two people face one another outside a doorway; one raises a hand.'}/>{failed&&<button className="secondary-button" onClick={()=>location.reload()}>Reload step</button>}</div>
}
function Park({onSelect,disabled=false,selected=-1,guide=-1,onFault}:{onSelect?:(n:number)=>void;disabled?:boolean;selected?:number;guide?:number;onFault:(bad:boolean)=>void}){
 const [failed,setFailed]=useState(false)
 useEffect(()=>{let active=true;onFault(true);const im=new Image();im.src=SPRITE;void im.decode().then(()=>{if(active){setFailed(false);onFault(false)}},()=>{if(active){setFailed(true);onFault(true)}});return()=>{active=false;onFault(false)}},[])
 return <div className="park-wrap">{failed?<button className="secondary-button" onClick={()=>location.reload()}>Reload step</button>:<div className="park-grid">{labels.map((label,j)=><button type="button" className={'park-card '+(selected===j?'selected ':'')+(guide===j?'highlight':'')} key={j} aria-label={label} data-scene={j} disabled={disabled||!onSelect} onClick={()=>onSelect?.(j)}><span className="park-image" style={{backgroundPosition:(j*100/3)+'%'}} aria-hidden="true"/></button>)}</div>}</div>
}
function Build({draft,bank,model,guide,disabled,canCheck,onEdit,onCheck,audio,tileAudio}:{draft:Letter[];bank:Letter[];model:boolean;guide:boolean;disabled:boolean;canCheck:boolean;onEdit:(a:Letter[])=>void;onCheck:()=>void;audio:React.ReactNode;tileAudio:(l:Letter)=>React.ReactNode}){
 return <><h1 tabIndex={-1}>Build the word.</h1>{model&&<div className="model-word" lang="uk">{word}</div>}{audio}
 <div className="slots" aria-label="Word positions">{WORD.map((_,j)=><div className="slot" key={j} lang="uk">{draft[j]??''}</div>)}</div>
 <div className="tiles">{bank.map(l=><div className="tile" key={l}><button type="button" className={'letter '+(guide&&WORD[draft.length]===l?'highlight':'')} lang="uk" data-tile={l} disabled={disabled||draft.includes(l)||(guide&&WORD[draft.length]!==l)} onClick={()=>onEdit([...draft,l])}>{l}</button>{tileAudio(l)}</div>)}</div>
 <div className="actions"><button className="secondary-button" disabled={disabled||!draft.length} onClick={()=>onEdit(draft.slice(0,-1))}>Undo</button><button className="primary-button" disabled={disabled||draft.length!==6||!canCheck} onClick={onCheck}>Check</button></div></>
}
export function Lesson1(){
 const [s,setS]=useState(read), current=useRef(s)
 const [announce,setAnnounce]=useState('')
 const [faults,setFaults]=useState<Record<string,boolean>>({})
 const mounted=useRef(false), focus=useRef<HTMLElement>(null), advanceAfterTerminal=useRef(false)
 const m=MOVES[s.cursor]!,i=s.items[m.id]!,child=s.child?.id===m.id?s.child.kind:null
 const blocked=Object.values(faults).some(Boolean)
 function commit(next:Session){current.current=next;setS(next);save(next)}
 function patch(p:Partial<Item>){commit(update(current.current,p))}
 function change(fn:(x:Item)=>Item){const a=current.current, id=MOVES[a.cursor]!.id;commit({...a,items:{...a.items,[id]:fn(a.items[id]!)}})}
 function stateForHistory(a:Session){return {yuzuReplacement:true,cursor:a.cursor,child:a.child}}
 function go(next:Session,replace=false){commit(next);setFaults({});if(replace)history.replaceState(stateForHistory(next),'');else history.pushState(stateForHistory(next),'')}
 useEffect(()=>{
  if(!mounted.current){mounted.current=true;const a=current.current;if(!history.state?.yuzuReplacement){history.replaceState(stateForHistory({...a,cursor:0,child:null}),'');for(let c=1;c<=a.cursor;c++)history.pushState(stateForHistory({...a,cursor:c,child:null}),'');if(a.child)history.pushState(stateForHistory(a),'')}else history.replaceState(stateForHistory(a),'')}
  function pop(e:PopStateEvent){
   const a=current.current,h=e.state
   if(!h?.yuzuReplacement||!MOVES[h.cursor])return
   if(advanceAfterTerminal.current){advanceAfterTerminal.current=false;const next=advance({...a,cursor:h.cursor,child:null});go(next);setAnnounce('Practice complete.');return}
   if(a.child&&!h.child){
    const it=a.items[a.child.id]!
    let next=a
    if(a.child.kind==='help')next={...a,items:{...a.items,[a.child.id]:finishChild(it,'help')}}
    else if(it.childDone)next={...a,items:{...a.items,[a.child.id]:finishChild(it,a.child.kind)}}
    next={...next,cursor:h.cursor,child:null};commit(next);setAnnounce('Returned to task.')
   }else{
    const old=h.child, item=old&&a.items[old.id]
    const valid=old&&item&&item.outcome==='none'&&((old.kind==='help'&&['initial','required','assisted'].includes(item.phase)&&!item.helpClosed&&!item.practiceEntered)||(old.kind==='practice'&&item.phase==='practice-required')||(old.kind==='terminal'&&item.phase==='terminal'))
    commit({...a,cursor:h.cursor,child:valid?old:null})
   }
   setFaults({})
  }
  window.addEventListener('popstate',pop);return()=>window.removeEventListener('popstate',pop)
 },[])
 useEffect(()=>{const first=focus.current?.querySelector<HTMLElement>('h1')??focus.current?.querySelector<HTMLElement>('[data-audio]');(first??focus.current)?.focus({preventScroll:true});window.scrollTo(0,0)},[s.cursor,child])
 function fault(id:string,bad:boolean){setFaults(prev=>prev[id]===bad?prev:{...prev,[id]:bad})}
 function audio(n:number,id:string,initialReplay=false,label?:string){
  const key=(child?child+':':'')+id, field=child?'childHeard':'heard'
  return <Audio key={m.id+key} n={n} id={id} heard={i[field].includes(key)} initialReplay={initialReplay} label={label}
    onFault={bad=>fault(key,bad)} onHeard={()=>{change(x=>x[field].includes(key)?x:{...x,[field]:[...x[field],key]})}}/>
 }
 function next(){go(advance(current.current));setAnnounce('')}
 function open(kind:ChildKind){
  const a=current.current,it=a.items[m.id]!;const n=openChild(it,m,kind)
  go({...a,items:{...a.items,[m.id]:n},child:{id:m.id,kind}})
  setAnnounce(kind==='help'?'Help opened.':'Practice started.')
 }
 function close(){
  if(!child)return
  const a=current.current,n=finishChild(a.items[m.id]!,child)
  if(child==='terminal'&&n.outcome==='supported-completion')advanceAfterTerminal.current=true
  commit({...a,items:{...a.items,[m.id]:n},child:null})
  history.back()
  setFaults({})
  setAnnounce(child==='help'?'Returned to task.':child==='terminal'?'Practice complete.':'Practice complete. Returning to task.')
 }
 function back(){
  if(child){history.back();return}
  if(s.cursor>0){history.back();setAnnounce('')}
 }
 function answer(response:string,correct:boolean){
  if(blocked)return
  const n=submit(current.current.items[m.id]!,m,response,correct);change(()=>n)
  setAnnounce(n.phase==='required'?(m.kind==='reduced'?'Practice required.':'Help required.'):'')
 }
 function childMatch(l:Letter){
  if(blocked||i.childDone)return
  const practiceResponses=[...i.practiceResponses,{response:l,correct:l===m.target,kind:child!}];if(l===m.target)patch({childDone:true,practiceResponses})
  else patch({childErrors:i.childErrors+1,practiceResponses})
 }
 const continueButton=(action:()=>void,disabled=false,label='Continue')=><button type="button" className="primary-button" data-action={label} disabled={disabled} onClick={action}>{label}</button>
 const childSuccess=child!=='terminal'&&i.childDone?<div className="feedback correct" role="status"><span aria-hidden="true">✓</span><span className="sr-only">Correct.</span></div>:null
 const feedback=<div className={'feedback '+i.feedback} role="status" aria-live="polite">{i.feedback==='correct'?<><span aria-hidden="true">✓</span><span className="sr-only">Correct.</span></>:i.feedback==='incorrect'?'Try again.':null}</div>
 const wordTeach=(target:Letter,aid='reference')=><><FocusWord target={target}/>{target==='П'&&<div className="case-pair" lang="uk">П / п</div>}{audio(AUDIO[target],aid,false,target)}</>
 const pairAudio=(prefix='pair')=><div className="compare-pair">{(['и','і'] as Letter[]).map(l=><div key={l}><div className="large-letter" lang="uk">{l}</div>{audio(AUDIO[l],prefix+l,false,l)}</div>)}</div>
 const choices=(values:Letter[],onSelect:(l:Letter)=>void,disabled:boolean,guide?:Letter)=><div className="letter-bank">{values.map(l=>{const selected=!child&&(i.outcome==='supported-completion'?m.target===l:i.response===l&&i.feedback!=='idle');return <button key={l} className={'letter '+(guide===l?'highlight ':'')+(selected?'selected':'')} data-letter={l} aria-pressed={selected} disabled={disabled||(guide!==undefined&&guide!==l)} onClick={()=>onSelect(l)}><LetterForm l={l}/></button>})}</div>
 function build(isChild=false){
  const model=isChild||m.kind==='supported',terminal=child==='terminal'
  const draft=isChild?i.childDraft:i.draft, field=isChild?'childDraft':'draft'
  return <Build draft={draft} bank={i.bank} model={model} guide={terminal||(isChild&&i.childErrors>=2)} canCheck={isChild?i.childHeard.includes(child+':word'):i.heard.includes('word')} disabled={blocked||(isChild?i.childDone:!canAnswer(i))} onEdit={d=>patch({[field]:d})} onCheck={()=>{if(isChild){const correct=draft.join('')===word, practiceResponses=[...i.practiceResponses,{response:draft.join(''),correct,kind:child!}];if(correct)patch({childDone:true,practiceResponses});else patch({childErrors:i.childErrors+1,childDraft:i.childErrors>=1?[]:draft,practiceResponses})}else if(i.heard.includes('word'))answer(draft.join(''),draft.join('')===word)}} audio={audio(2,'word',model)} tileAudio={l=>audio(AUDIO[l],'tile-'+l,false,l)}/>
 }
 function childContent(){
  if(child==='help'){
   return <>{m.kind==='context'?<><Scene arrival onFault={bad=>fault('arrival',bad)}/><Scene onFault={bad=>fault('anchor',bad)} onDecoded={()=>change(exposeContextHelp)}/><div className="model-word" lang="uk">{word}</div>{audio(1,'original',true)}</>:m.step===3?pairAudio():wordTeach(m.target!)}{continueButton(close,blocked,'Back to task')}</>
  }
  if(m.kind==='reduced'||m.kind==='supported')return <>{build(true)}{i.childErrors>0&&!i.childDone&&<div className="feedback incorrect">Try again.</div>}{childSuccess}{i.childDone&&continueButton(close,false,child==='terminal'?'Continue':'Back to task')}</>
  if(m.kind==='context'){
   return <><div className="model-word" lang="uk">{i.childBeat===1?word:''}</div><Park guide={i.childBeat} disabled onFault={bad=>fault('park',bad)}/>{i.childBeat===1&&audio(1,'social',true)}
    {i.childBeat<2?continueButton(()=>patch({childBeat:i.childBeat+1}),blocked||(i.childBeat===1&&!i.childHeard.includes(child+':social'))):continueButton(()=>{if(i.childDone)close();else patch({childDone:true})},blocked,i.childDone?(child==='terminal'?'Continue':'Back to task'):'Continue')}</>
  }
  return <>{m.step===3?pairAudio():wordTeach(m.target!)}<h1 tabIndex={-1}>Tap the letter you hear.</h1>{audio(AUDIO[m.target!],'prompt')}
    {choices(m.choices??[m.target!],childMatch,blocked||i.childDone||!i.childHeard.includes(child+':prompt'),child==='terminal'||i.childErrors>=2?m.target:undefined)}
    {i.childErrors>0&&!i.childDone&&<div className="feedback incorrect">Try again.</div>}{childSuccess}{i.childDone&&continueButton(close,false,child==='terminal'?'Continue':'Back to task')}</>
 }
 function content(){
  if(child)return childContent()
  if(m.kind==='arrival')return <><Scene arrival onFault={bad=>fault('anchor',bad)}/>{continueButton(next,blocked)}</>
  if(m.kind==='greeting')return <><Scene onFault={bad=>fault('anchor',bad)}/><div className="hero" lang="uk">{word}</div>{audio(1,'greeting')}{continueButton(next,blocked||!i.heard.includes('greeting'))}</>
  if(m.kind==='teach')return <>{wordTeach(m.target!)}{continueButton(next,blocked||!i.heard.includes('reference'))}</>
  if(m.kind==='compare')return <><h1 tabIndex={-1}>Listen and compare.</h1>{pairAudio()}{continueButton(next,blocked||!['pairи','pairі'].every(x=>i.heard.includes(x)))}</>
  if(m.kind==='closure'||m.kind==='end')return <><Scene onFault={bad=>fault('anchor',bad)}/><div className="hero" lang="uk">{word}</div><h1 tabIndex={-1}>Lesson complete.</h1>{m.kind==='closure'&&continueButton(()=>{window.dispatchEvent(new CustomEvent('yuzu:work096-replacement-complete'));next()},blocked)}</>
  const locked=blocked||!canAnswer(i)
  return <>
   {(m.kind==='guided'||m.kind==='retrieve')&&<>{m.kind==='guided'&&(m.step===3?pairAudio():wordTeach(m.target!))}<h1 tabIndex={-1}>Tap the letter you hear.</h1>{audio(AUDIO[m.target!],'prompt')}{choices(m.choices!,l=>answer(l,l===m.target),locked||!i.heard.includes('prompt'))}</>}
   {(m.kind==='supported'||m.kind==='reduced')&&build()}
   {m.kind==='context'&&<><div className="hero" lang="uk">{word}</div><h1 tabIndex={-1}>Choose the moment.</h1><Park onSelect={j=>answer(String(j),j===1)} selected={i.outcome==='supported-completion'?1:i.response===''?-1:Number(i.response)} disabled={locked} onFault={bad=>fault('park',bad)}/></>}
   {feedback}
   {i.phase==='complete'&&continueButton(next,blocked)}
   {i.phase==='terminal'&&continueButton(()=>open('terminal'),blocked)}
   {i.phase==='practice-required'&&(m.kind==='reduced'?<button className="text-button" onClick={()=>open('practice')}>Practice again</button>:continueButton(()=>open('practice'),blocked))}
   {eligible(m)&&['initial','required'].includes(i.phase)&&<button type="button" className="text-button local-help" onClick={()=>open(m.kind==='reduced'?'practice':'help')}>{m.kind==='reduced'?'Practice again':'Help'}</button>}
   {i.phase==='assisted'&&i.requested&&!i.practiceEntered&&i.feedback==='incorrect'&&null}
  </>
 }
 return <main className="lesson-shell replacement"><header className="lesson-topbar"><div className="topbar-row">{(s.cursor>0||child)&&<button className="back-button" onClick={back}>Back</button>}<div className="progress-track" role="progressbar" aria-label="Lesson progress" aria-valuemin={1} aria-valuemax={8} aria-valuenow={m.step}><span style={{width:m.step/8*100+'%'}}/></div></div></header>
 <section className="lesson-stage"><article className="lesson-card" data-view={m.id} data-step={m.step} data-child={child??''} data-phase={i.phase} ref={focus} tabIndex={-1} aria-label={child?'Practice material':'Lesson activity'}>{content()}</article></section><div className="sr-only" role="status" aria-live="polite">{announce}</div></main>
}
