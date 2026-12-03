import fs from 'node:fs/promises'

const APP_URL = 'http://127.0.0.1:4173'
const DEVTOOLS_URL = 'http://127.0.0.1:9222'
const OUTPUT_DIR = 'browser-evidence'
const WORD = ['П', 'р', 'и', 'в', 'і', 'т']

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitForHttp(url, attempts = 200) {
  let lastError
  for (let index = 0; index < attempts; index += 1) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch (error) {
      lastError = error
    }
    await sleep(100)
  }
  throw new Error(`Timed out waiting for ${url}: ${String(lastError ?? '')}`)
}

await fs.mkdir(OUTPUT_DIR, { recursive: true })
await waitForHttp(APP_URL)
await waitForHttp(`${DEVTOOLS_URL}/json/version`)

const pages = await fetch(`${DEVTOOLS_URL}/json/list`).then((response) => response.json())
const page = pages.find((candidate) => candidate.type === 'page' && candidate.webSocketDebuggerUrl)
if (!page?.webSocketDebuggerUrl) throw new Error('No debuggable Chrome page found')

const socket = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true })
  socket.addEventListener('error', reject, { once: true })
})

let nextId = 0
const pending = new Map()
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
  if (!message.id) return
  const waiter = pending.get(message.id)
  if (!waiter) return
  pending.delete(message.id)
  if (message.error) waiter.reject(new Error(JSON.stringify(message.error)))
  else waiter.resolve(message.result)
})

function send(method, params = {}) {
  const id = ++nextId
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  })
  if (result.exceptionDetails) {
    const description = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text
    throw new Error(`Browser evaluation failed: ${description}`)
  }
  return result.result.value
}

async function waitForExpression(expression, message, attempts = 120) {
  for (let index = 0; index < attempts; index += 1) {
    if (await evaluate(expression)) return
    await sleep(50)
  }
  throw new Error(`Timed out: ${message}`)
}

async function clickExpression(expression, label) {
  const result = await evaluate(`(() => { const el = ${expression}; if (!el) return false; el.click(); return true })()`)
  if (!result) throw new Error(`Could not click ${label}`)
  await sleep(45)
}

function byButtonText(text, selector = 'button') {
  return `[...document.querySelectorAll(${JSON.stringify(selector)})].find((el) => el.textContent.trim() === ${JSON.stringify(text)})`
}

async function clickButton(text, selector = 'button') {
  await clickExpression(byButtonText(text, selector), `button ${text}`)
}

async function clickViewButton(view, text) {
  await clickButton(text, `[data-view="${view}"] button`)
}

async function clickGrapheme(view, grapheme) {
  await clickExpression(
    `[...document.querySelectorAll('[data-view="${view}"] .grapheme-button')].find((el) => el.textContent.trim() === ${JSON.stringify(grapheme)})`,
    `${view} grapheme ${grapheme}`,
  )
}

async function keyActivateExpression(expression, key = 'Enter') {
  const focused = await evaluate(
    "(() => { const target = " + expression +
      "; if (!target || target.disabled) return false; target.focus(); return document.activeElement === target })()",
  )
  if (!focused) throw new Error('Could not focus keyboard target')

  const code = key === ' ' ? 'Space' : key
  const virtualKeyCode = key === ' ' ? 32 : 13
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key,
    code,
    text: key === ' ' ? ' ' : undefined,
    windowsVirtualKeyCode: virtualKeyCode,
    nativeVirtualKeyCode: virtualKeyCode,
  })
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code,
    windowsVirtualKeyCode: virtualKeyCode,
    nativeVirtualKeyCode: virtualKeyCode,
  })
  await sleep(80)
}

async function assertBrowser(condition, message) {
  const passed = await evaluate(condition)
  if (!passed) throw new Error(`Browser assertion failed: ${message}`)
}

async function renderedImageStats(selector) {
  const expression = "(async () => {" +
    "const image=document.querySelector(" + JSON.stringify(selector) + ");" +
    "if(!(image instanceof HTMLImageElement)) throw new Error('Image element not found');" +
    "await image.decode();" +
    "const rect=image.getBoundingClientRect();" +
    "const width=Math.max(1,Math.round(rect.width));" +
    "const height=Math.max(1,Math.round(rect.height));" +
    "const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;" +
    "const context=canvas.getContext('2d',{willReadFrequently:true});if(!context) throw new Error('Canvas unavailable');" +
    "context.drawImage(image,0,0,width,height);" +
    "const pixels=context.getImageData(0,0,width,height).data;let min=255,max=0,sampled=0;" +
    "for(let index=0;index<pixels.length;index+=76){const luma=pixels[index]*0.2126+pixels[index+1]*0.7152+pixels[index+2]*0.0722;min=Math.min(min,luma);max=Math.max(max,luma);sampled+=1;}" +
    "return {naturalWidth:image.naturalWidth,naturalHeight:image.naturalHeight,renderedWidth:width,renderedHeight:height,sampled,lumaRange:max-min};" +
    "})()"
  return evaluate(expression)
}

async function spriteStats(url) {
  const expression = "(async () => {" +
    "const response=await fetch(" + JSON.stringify(url) + ",{cache:'no-store'});if(!response.ok) throw new Error('Sprite fetch failed');" +
    "const bitmap=await createImageBitmap(await response.blob());" +
    "const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;" +
    "const context=canvas.getContext('2d',{willReadFrequently:true});if(!context) throw new Error('Canvas unavailable');" +
    "context.drawImage(bitmap,0,0);const pixels=context.getImageData(0,0,canvas.width,canvas.height).data;" +
    "const cellWidth=Math.floor(canvas.width/4);const cells=[];" +
    "for(let cell=0;cell<4;cell+=1){let min=255,max=0,sampled=0;for(let y=0;y<canvas.height;y+=7){for(let x=cell*cellWidth;x<(cell+1)*cellWidth;x+=7){const index=(y*canvas.width+x)*4;const luma=pixels[index]*0.2126+pixels[index+1]*0.7152+pixels[index+2]*0.0722;min=Math.min(min,luma);max=Math.max(max,luma);sampled+=1;}}cells.push({sampled,lumaRange:max-min});}" +
    "bitmap.close();return {width:canvas.width,height:canvas.height,cells};" +
    "})()"
  return evaluate(expression)
}

async function screenshot(fileName) {
  const result = await send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
  })
  await fs.writeFile(`${OUTPUT_DIR}/${fileName}`, Buffer.from(result.data, 'base64'))
}

async function waitForView(view) {
  await waitForExpression(`document.querySelector('[data-view="${view}"]') !== null`, `view ${view}`)
}


const STORAGE='yuzu.work096.replacement.v1'
const traces=[], snapshots={}
const js = (value)=>JSON.stringify(value)
const check = async (condition,message)=>{await assertBrowser(condition,message);traces.push(message)}
const view = async (id)=>waitForExpression("document.querySelector('[data-view]')?.dataset.view === "+js(id),'view '+id)
const child = async (kind)=>waitForExpression("document.querySelector('[data-view]')?.dataset.child === "+js(kind),'child '+kind)
const phase = async (kind)=>waitForExpression("document.querySelector('[data-view]')?.dataset.phase === "+js(kind),'phase '+kind)
const state = ()=>evaluate("JSON.parse(localStorage.getItem("+js(STORAGE)+"))")
const current = async()=>{const a=await state();const id=await evaluate("document.querySelector('[data-view]').dataset.view");return a.items[id]}
const button = async (label)=>clickExpression("[...document.querySelectorAll('button')].find(b=>!b.disabled&&b.textContent.trim()==="+js(label)+")",label)
const select = async (selector)=>{await waitForExpression("document.querySelector("+js(selector)+")&&!document.querySelector("+js(selector)+").disabled",'enabled '+selector);await clickExpression("document.querySelector("+js(selector)+")",selector)}
const letter = async (l)=>select('[data-letter="'+l+'"]')
const tile = async (l)=>select('[data-tile="'+l+'"]')
const scene = async (n)=>select('[data-scene="'+n+'"]')
const saveShot=async(name)=>{await screenshot(name+'.png');traces.push('capture '+name)}
async function playable(id){
 const selector='[data-audio="'+id+'"]'
 await waitForExpression("document.querySelector("+js(selector)+") && !document.querySelector("+js(selector)+").disabled",'audio ready '+id)
 await select(selector)
 await waitForExpression("document.querySelector("+js('[data-media="'+id+'"]')+")?.ended === true",'real audio completed '+id,500)
 await waitForExpression("!document.querySelector("+js(selector)+").disabled",'audio control restored '+id)
}
async function next(id){await button('Continue');await view(id);await child('')}
async function correct(){
 await phase('complete')
 await check("document.querySelector('.feedback.correct [aria-hidden=true]')?.textContent==='✓' && document.querySelector('.feedback.correct .sr-only')?.textContent==='Correct.'",'visible tick and nonvisual Correct only')
}
async function snapshot(id){
 snapshots[id]=await state()
}
async function restore(id){
 // Fork an actual completed learner journey checkpoint, never invent a target response.
 await evaluate("localStorage.setItem("+js(STORAGE)+","+js(JSON.stringify(snapshots[id]))+");history.replaceState(null,'');location.reload()")
 await view(id);await child('')
}
async function assemble(seq){
 for(const l of seq)await tile(l)
 await button('Check')
}
const wrongWord=['р','П','и','в','і','т']
async function undoAll(){for(let j=0;j<6;j++){if(await evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Undo'&&!b.disabled)"))await button('Undo')}}
async function positiveHold(){
 await correct();const a=await current();await sleep(800)
 await correct();if(JSON.stringify(a)!==JSON.stringify(await current()))throw new Error('feedback or provenance changed without action')
 traces.push('persistent success, no timer advance')
}
async function imageCheck(){
 const stats=await renderedImageStats('.scene img')
 if(stats.lumaRange<40)throw new Error('blank anchor')
 traces.push({anchor:stats})
}
async function completePractice(id,target,kind){
 await child(kind)
 if(id==='context'){
  await button('Continue');await playable('social');await button('Continue');await button('Continue')
 }else if(id==='reduced'||id==='supported'){
  await playable('word');await assemble(WORD)
 }else{
  await playable('prompt');await letter(target)
 }
 if(kind==='terminal'){
  await check("!document.querySelector('.feedback.correct') && [...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Continue'&&!b.disabled)",'neutral terminal Continue '+id)
  await button('Continue');await waitForExpression("document.querySelector('[data-view]')?.dataset.view!=="+js(id),'terminal progression '+id);await child('')
  await evaluate('history.back()');await view(id);await phase('complete');await child('')
 }else{await button('Back to task');await child('')}
}
await send('Page.enable');await send('Runtime.enable');await send('Network.enable')
await send('Emulation.setDeviceMetricsOverride',{width:1180,height:860,deviceScaleFactor:1,mobile:false})
await send('Page.navigate',{url:APP_URL});await waitForExpression("document.readyState==='complete'",'document ready')
await evaluate("localStorage.removeItem("+js(STORAGE)+");history.replaceState(null,'');location.reload()")
await view('arrival')
await waitForExpression("!document.querySelector('[data-action=Continue]').disabled",'anchor decoded')
await imageCheck();await saveShot('01-arrival')
await next('greeting');await imageCheck();await saveShot('02-greeting')
await send('Network.setBlockedURLs',{urls:['*1.m4a*']})
const beforeFailure=await current()
await select('[data-audio=greeting]');await waitForExpression("document.querySelector('.technical-error')!==null",'audio failure',300)
const fail=await current();if(JSON.stringify(fail)!==JSON.stringify(beforeFailure))throw new Error('audio failure changed learner state')
await send('Network.setBlockedURLs',{urls:[]});await button('Retry audio')
await waitForExpression("document.querySelector('[data-media=greeting]')?.ended===true",'retry audio real playback',500)
await waitForExpression("document.activeElement?.dataset.audio==='greeting'",'audio recovery focus')
await playable('greeting');await check("document.querySelector('[data-view]').dataset.view==='greeting'","Replay does not navigate")
await next('teach-П')
const groups=[{step:2,letters:['П','р']},{step:3,letters:['и','і']},{step:4,letters:['в','т']}]
const taught=[]
for(let g=0;g<groups.length;g++){
 const {step,letters}=groups[g]
 for(let j=0;j<letters.length;j++){
  const l=letters[j];await view('teach-'+l)
  await check("document.querySelector('.word-focus .highlight')?.textContent==="+js(l),'in-word teaching '+l)
  if(l==='П')await check("document.querySelector('.case-pair')?.textContent==='П / п'","П and п one relation")
  await playable('reference');taught.push(l)
  if(j===0)await saveShot('step'+step+'-teach')
  await next(j===0?'teach-'+letters[1]:step===3?'compare':'guided-'+letters[0])
 }
 if(step===3){await playable('pairи');await playable('pairі');await saveShot('step3-compare');await next('guided-и')}
 for(let j=0;j<2;j++){
  const l=letters[j];await view('guided-'+l);await playable('prompt')
  await check("[...document.querySelectorAll('[data-letter]')].every(b=>"+js(taught)+".includes(b.dataset.letter))",'guided choices taught '+l)
  await letter(l);await correct()
  await next(j===0?'guided-'+letters[1]:'retrieve-'+letters[0])
 }
 for(let j=0;j<2;j++){
  const l=letters[j];await view('retrieve-'+l);await playable('prompt');await snapshot('retrieve-'+l)
  await check("!document.querySelector('.word-focus,.compare-pair,.model-word')","uncued retrieval "+l)
  await check("[...document.querySelectorAll('[data-letter]')].every(b=>"+js(taught)+".includes(b.dataset.letter))",'retrieval choices taught '+l)
  if(l==='П'){
   await letter('р');await check("document.querySelector('.feedback').innerText==='Try again.'",'first miss retry')
   await letter(l);await positiveHold();await saveShot('step2-correct')
   const saved=await current();await evaluate('location.reload()');await view('retrieve-П');await correct()
   if(JSON.stringify(saved)!==JSON.stringify(await current()))throw new Error('reload lost evaluated state')
   await keyActivateExpression("document.querySelector('[data-action=Continue]')",' ');await view('retrieve-р')
   await evaluate('history.back()');await view('retrieve-П');await correct()
   if(JSON.stringify(saved)!==JSON.stringify(await current()))throw new Error('Back changed evidence');await check("document.querySelector('[data-letter=П]').getAttribute('aria-pressed')==='true'",'Back preserves selected response indication')
   await evaluate('history.forward()');await view('retrieve-р')
  }else{
   await letter(l);await correct()
   await next(j===0?'retrieve-'+letters[1]:g===2?'supported':'teach-'+groups[g+1].letters[0])
  }
 }
}
await view('supported');await playable('word');await snapshot('supported')
await check("document.querySelector('.model-word').textContent==='Привіт' && !document.querySelector('.local-help')",'supported model and no Help')
await saveShot('step5-supported')
await tile('П');const partial=await current();await evaluate('location.reload()');await view('supported')
if(JSON.stringify(partial)!==JSON.stringify(await current()))throw new Error('partial build lost')
await button('Undo');if((await current()).attempts.length!==0)throw new Error('Undo scored')
await assemble(WORD);await correct();await next('reduced')
await playable('word');await snapshot('reduced')
await check("!document.querySelector('.model-word,.word-focus') && document.querySelector('.slots').innerText.trim()===''","reduced no spelling reference or filled slots")
const sr=await state();if(sr.items.supported.bank.join('')===sr.items.reduced.bank.join('')||sr.items.reduced.bank.join('')===WORD.join(''))throw new Error('build banks not freshly shuffled')
await saveShot('step6-reduced');await tile('П');await check("!document.querySelector('.feedback.correct,.feedback.incorrect,.tile .highlight')",'no per-placement correctness in reduced Build');await button('Undo');await assemble(WORD);await correct();await next('context');await snapshot('context')
await waitForExpression("document.querySelectorAll('[data-scene]:not(:disabled)').length===3",'three decoded context choices')
const sprite=await spriteStats('/media/lesson1/L1-07_context_sprite.webp')
if(sprite.cells.slice(0,3).some(c=>c.lumaRange<40))throw new Error('blank context')
traces.push({sprite})
await check("document.querySelectorAll('.park-card').length===3 && !document.querySelector('[data-audio]') && document.querySelector('h1').textContent==='Choose the moment.'",'chronological three choices, print only')
await check("[...document.querySelectorAll('.park-card')].every(b=>Math.abs(b.getBoundingClientRect().width-document.querySelector('.park-card').getBoundingClientRect().width)<1 && !/greeting|correct|beginning/i.test(b.getAttribute('aria-label')))",'equal-size cards, no accessible answer cue')
await saveShot('step7-context');await scene(1);await correct();await next('closure');await saveShot('step8-closure');await check("document.querySelector('h1').textContent==='Lesson complete.' && !document.querySelector('[data-audio],.local-help')",'neutral closure')
await evaluate("window.__handoff=0;window.addEventListener('yuzu:work096-replacement-complete',()=>window.__handoff++)");await next('end');await check("window.__handoff===1 && !document.querySelector('[data-action=Continue]')",'shell completion event occurs once; no dead Continue')
for(const [id,target,wrong] of [['retrieve-П','П','р'],['retrieve-и','и','і'],['retrieve-в','в','т'],['context',null,null]]){
 await restore(id)
 const answerWrong=()=>target?letter(wrong):scene(0)
 await answerWrong();await answerWrong();await phase('required')
 const before=await current()
 await check("document.querySelectorAll('[data-letter]:not(:disabled),[data-scene]:not(:disabled)').length===0 && document.querySelector('.local-help')?.textContent==='Help'","two misses gate "+id)
 await evaluate('location.reload()');await view(id);await phase('required')
 if(JSON.stringify(before)!==JSON.stringify(await current()))throw new Error('gate lost on reload '+id)
 await button('Help');await child('help')
 await check("document.activeElement?.matches('[data-audio],h1,.lesson-card')",'Help focus enters exemplar '+id)
 await check("document.querySelectorAll('[data-letter]:not(:disabled),[data-scene]:not(:disabled)').length===0",'no answers exposed in Help '+id)
 if(id==='context')await check("document.querySelectorAll('.scene img').length===2 && !document.querySelector('.park-card')",'original encounter only')
 if(id==='retrieve-и')await check("document.querySelectorAll('.compare-pair [data-audio]').length===2",'two independently operable vowels')
 await saveShot('help-'+id)
 if(id==='retrieve-П'){
  await send('Network.setBlockedURLs',{urls:['*3.m4a*']})
  const pre=await current();await select('[data-audio=reference]');await waitForExpression("document.querySelector('.technical-error')!==null",'Help audio failure',300)
  if(JSON.stringify(pre)!==JSON.stringify(await current()))throw new Error('Help technical failure altered provenance')
  await send('Network.setBlockedURLs',{urls:[]});await button('Retry audio')
  await waitForExpression("document.querySelector('[data-media=reference]')?.ended===true",'Help retry',500)
  await waitForExpression("document.activeElement?.dataset.audio==='reference'",'Help retry restores focus')
  await evaluate('location.reload()');await view(id);await child('help')
 }
 await button('Back to task');await child('');await phase('assisted');await check("document.activeElement?.matches('h1,[data-audio],.lesson-card')",'focus returned to task '+id)
 const after=await current();if(after.attempts.length!==2||after.exposures.length!==1)throw new Error('Help provenance '+id)
 await answerWrong();await phase('practice-required');await button('Continue')
 await completePractice(id,target,'practice');await phase('post-practice')
 await answerWrong();await phase('terminal');await button('Continue')
 await completePractice(id,target,'terminal');await phase('complete')
 const terminal=await current();if(terminal.outcome!=='supported-completion'||terminal.attempts.some(a=>a.correct)||terminal.attempts.map(a=>a.classification).join(',')!=='independent-first,independent-retry,assisted,post-supported')throw new Error('dishonest terminal evidence '+id)
 await check("!document.querySelector('.feedback.correct')",'neutral terminal progression '+id)
 traces.push({id,terminal})
}
await restore('retrieve-р');await button('Help');await child('help');await evaluate('history.back()');await child('')
await phase('assisted');await letter('П');await phase('practice-required');traces.push('voluntary early Help goes directly to practice after one assisted miss')
await restore('supported');await assemble(wrongWord);await undoAll();await assemble(wrongWord);await phase('terminal')
await check("!document.querySelector('.local-help')",'supported repeat errors have no Help');await button('Continue');await completePractice('supported',null,'terminal')
await restore('reduced');await assemble(wrongWord);await undoAll();await assemble(wrongWord);await phase('required')
await check("document.querySelector('.local-help')?.textContent==='Practice again' && document.querySelectorAll('[data-tile]:not(:disabled)').length===0",'reduced gate')
const prior=await state();await button('Practice again');await child('practice');await playable('word');await tile('П')
await evaluate('history.back()');await child('');await phase('practice-required')
const interrupted=await current();if(interrupted.draft.join('')!==wrongWord.join('')||interrupted.attempts.length!==2||!interrupted.practiceEntered||interrupted.exposures.length!==1)throw new Error('interrupted practice lost parent or exposure')
await evaluate('history.forward()');await child('practice');await check("document.querySelector('.slot').textContent==='П'",'child partial build preserved on Forward')
await button('Undo');await assemble(WORD);await button('Back to task');await child('');await phase('post-practice')
const practice=await state();if(JSON.stringify(practice.items.supported)!==JSON.stringify(prior.items.supported)||practice.completed.filter(x=>x==='supported').length!==1)throw new Error('duplicate/changed Step5')
await assemble(WORD);await correct();const assisted=await current();if(assisted.attempts.at(-1).classification!=='post-supported')throw new Error('assisted build mislabeled')
traces.push({assistedBuild:assisted})
await restore('reduced');await button('Practice again');await completePractice('reduced',null,'practice');await phase('post-practice')
await assemble(wrongWord);await phase('terminal');await button('Continue');await completePractice('reduced',null,'terminal');await phase('complete')
const terminalBuild=await current();if(terminalBuild.outcome!=='supported-completion'||terminalBuild.attempts.some(a=>a.correct))throw new Error('false reduced pass')
traces.push({terminalBuild})
// Media failure is checked on a normal context route and original-context Help.
await send('Network.setCacheDisabled',{cacheDisabled:true})
await send('Network.setBlockedURLs',{urls:['*L1-07_context_sprite.webp*']})
await restore('context')
await waitForExpression("[...document.querySelectorAll('button')].some(b=>b.textContent==='Reload step')",'context media error recovery')
if((await current()).attempts.length!==0)throw new Error('media error consumed attempt')
await send('Network.setBlockedURLs',{urls:[]});await button('Reload step');await view('context');await waitForExpression("document.querySelectorAll('[data-scene]:not(:disabled)').length===3",'context decode recovered')
await send('Network.setBlockedURLs',{urls:['*L1-01_anchor_greeting.webp*']})
await button('Help');await child('help');await waitForExpression("[...document.querySelectorAll('button')].some(b=>b.textContent==='Reload step')",'Help media error')
const mediaFail=await current();if(mediaFail.attempts.length!==0||mediaFail.exposures.length!==0)throw new Error('Help media failure changed response ledger')
await send('Network.setBlockedURLs',{urls:[]});await button('Reload step');await child('help');await waitForExpression("!document.querySelector('[data-action=\"Back to task\"]').disabled",'Help media decode recovered')
await button('Back to task');await child('');await phase('assisted')
traces.push('normal and Help media failure recovered separately from learner attempts')
await send('Network.setCacheDisabled',{cacheDisabled:false})
await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true})
await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1})
for(const id of ['retrieve-П','supported','reduced','context']){
 await restore(id);await sleep(150)
 await check("document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll('button:not(:disabled)')].every(b=>b.getBoundingClientRect().height>=44)",'narrow 390 viewport no horizontal overflow; touch controls '+id)
 await saveShot('mobile-'+id)
}
await fs.writeFile(OUTPUT_DIR+'/browser-evidence.json',JSON.stringify({work:'WORK-YUZU-096 replacement',traces},null,2))
console.log('WORK-YUZU-096 replacement real-Chrome PASS')
console.log(JSON.stringify({scenarios:traces.length,proof:traces.filter(x=>typeof x==='string')},null,2))
socket.close()
