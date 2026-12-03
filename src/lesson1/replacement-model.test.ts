import { describe,it,expect } from 'vitest'
import { MOVES, WORD, blank, submit, openChild, finishChild, exposeContextHelp, canAnswer, fresh, load } from './replacement-model'
describe('replacement learning and evidence contract',()=>{
 it('teaches and guides every relation before uncued retrieval, with only taught choices',()=>{
  const taught=new Set(),guided=new Set()
  for(const m of MOVES){if(m.kind==='teach')taught.add(m.target);if(m.kind==='guided')guided.add(m.target)
   if(m.kind==='guided'||m.kind==='retrieve')expect(m.choices?.every(l=>taught.has(l))).toBe(true)
   if(m.kind==='retrieve')expect(guided.has(m.target)).toBe(true)}
  expect([...guided].sort()).toEqual([...WORD].sort())
  expect(MOVES.filter(m=>m.kind==='retrieve')).toHaveLength(6)
 })
 for(const m of MOVES.filter(m=>['retrieve','context','reduced'].includes(m.kind))){
  it(m.id+' has bounded recovery and truthful independent/assisted classification',()=>{
   let i=blank(m.id)
   i=submit(i,m,'wrong',false);expect(i.attempts[0]!.classification).toBe('independent-first')
   i=submit(i,m,'wrong',false);expect(i.phase).toBe('required');expect(canAnswer(i)).toBe(false)
   expect(submit(i,m,'wrong',false)).toBe(i)
   if(m.kind!=='reduced'){i=openChild(i,m,'help');if(m.kind==='context'){expect(i.exposures).toEqual([]);i=exposeContextHelp(i)}i=finishChild(i,'help');expect(i.exposures.length).toBe(1)
    i=submit(i,m,'wrong',false);expect(i.phase).toBe('practice-required');expect(i.attempts.at(-1)?.classification).toBe('assisted')}
   i=openChild(i,m,'practice');expect(canAnswer(i)).toBe(false)
   i=finishChild({...i,childDone:true},'practice');expect(i.phase).toBe('post-practice')
   i=submit(i,m,'wrong',false);expect(i.phase).toBe('terminal');expect(i.attempts.at(-1)?.classification).toBe('post-supported')
   i=finishChild({...openChild(i,m,'terminal'),childDone:true},'terminal');expect(i.feedback).toBe('neutral');expect(i.outcome).toBe('supported-completion');expect(i.attempts.every(a=>!a.correct)).toBe(true)
  })
 }
 it('early help and replay do not manufacture independent success',()=>{
  const m=MOVES.find(m=>m.id==='retrieve-П')!;const i=finishChild(openChild(blank(m.id),m,'help'),'help')
  expect(i.attempts).toEqual([]);expect(submit(i,m,'П',true).attempts[0]!.classification).toBe('assisted')
 })
 it('persists exact replacement state independently of the diagnostic slice',()=>{
  const s=fresh();expect(load(JSON.stringify(s))).toEqual(s);expect(load('{"version":1,"view":{}}').cursor).toBe(0)
 })
})
