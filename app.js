import {firebaseConfig} from './config.js';
import * as E from './engine.js';
import * as P from './plan.js';
import * as V from './visuals.js';
import * as L from './local.js';
import * as U from './updates.js';
import {$,esc,fmt,monthName,dateName,longDate,stamp,title,button,row,tile,bar,field,amountAttrs,select,form,readForm,more,seg,balanceChart,bindCharts} from './ui.js';
const {num,round,add,sum,money,shift,daysIn,addDays,dayDiff,weekdayOf,dayOf,validMonth,validDate,validateRule,calc,occurrences,active,slot,norm,allocations,same,blank,categories,dates}=E;
const VERSION='5.2.0';
const uid=()=>crypto.randomUUID(),today=()=>E.chicagoDate(),currentMonth=()=>today().slice(0,7);
let data=E.remember(blank()),mode='',tab='Home',auth,db,sdk,unsubscribe,busy=false,selectedDay=null,billFilter='all',screen='menu',toastTimer,editBase=null,connected=false,offlineAt=null,who='demo',selected=currentMonth(),budgetView='bills',goalView='savings',calKind='all',calOwner='all',search='',renderWaiting=false,lastSeenDay=today(),flowMode='check',flowId='',flowGroup='',pick=null,entering=true,pouring=true,enterTimer;
const C=(m=selected)=>calc(m,data);

// ---------- Messages and dialogs ----------
function toast(s,error=false,undo=false){
 if(error&&$('modal').open){let msg=$('modalError');if(!msg){msg=document.createElement('p');msg.id='modalError';msg.className='alert';msg.setAttribute('role','alert');$('modalBody').prepend(msg)}msg.textContent=s;msg.scrollIntoView({block:'nearest'})}
 $('toast').innerHTML='<span></span>'+(undo?'<button type="button" class="textbtn small" data-action="os-undo-now">Undo</button>':'');$('toast').firstChild.textContent=s;$('toast').className='show'+(error?' error':'');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').className='',error?6500:undo?7000:3000);
}
function status(s,error=false){$('status').textContent=s;$('status').className=error?'error':connected?'connected':''}
function openModal(name,html,bind){editBase=structuredClone(data);$('modalTitle').textContent=name;$('modalBody').innerHTML=html;if(!$('modal').open)$('modal').showModal();$('modal').scrollTop=0;bind?.($('modalBody'))}
function closeModal(){if($('modal').open)$('modal').close();else closed()}
function closed(){if($('modal').open)return;editBase=null;$('modalBody').innerHTML='';if(renderWaiting)render();banner()}
$('modal').addEventListener('close',closed);$('closeModal').onclick=()=>closeModal();
/* The save button rests while saving, so a double tap cannot record something twice. */
const formBind=(v,fn)=>v.querySelector('form').onsubmit=async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button.wide');if(b.disabled)return;b.disabled=true;try{await fn(readForm(e.currentTarget))}catch(err){toast(err.message,true)}finally{b.disabled=false}};
const editing=()=>{const a=document.activeElement;return busy||$('modal').open||!!a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.type!=='checkbox'||!!$('password').value};
function banner(){const b=$('update');b.hidden=!U.state.waiting||$('modal').open;}

// ---------- Saving ----------
/* rebase: the change is small and self-contained, so it can be re-applied on top of a spouse's newer update. */
async function change(mutator,{base=null,close=false,undoing=false,label='Budget updated',rebase=false,replace=false,quiet=false}={}){
 for(let i=0;busy&&i<200;i++)await new Promise(ok=>setTimeout(ok,50));
 if(busy){toast('Still saving the last change. Try again in a moment.',true);return false}
 if(!mode||mode==='shared'&&!connected){toast(offlineAt?'You are offline. This is a saved copy, so changes are paused.':'Please wait for the shared connection.',true);return false}
 busy=true;
 try{
  if(base&&!same(base,data))throw Error('The budget was updated on another device while this was open. Copy anything you typed, then close and reopen this form.');
  const expected=data,build=from=>{
   const next=structuredClone(from);mutator(next);
   const prior=structuredClone(from);delete prior.undo;delete prior.activity;
   if(undoing)delete next.undo;else next.undo=prior;
   next.schema=E.SCHEMA;
   next.activity=[...(from.activity||[]),{actor:mode==='local'?'Demo':(auth?.currentUser?.email||'Household member'),at:new Date().toISOString(),label}].slice(-30);
   const clean=JSON.parse(JSON.stringify(next));
   if(!replace&&!undoing&&from.bills?.length+from.income?.length>3&&!clean.bills?.length&&!clean.income?.length)throw Error('That would erase every bill and paycheck, so it was not saved.');
   if(JSON.stringify(clean).length>400000)delete clean.undo;
   if(JSON.stringify(clean).length>900000)throw Error('The household record is too large to save. Export a backup and ask for help before adding more.');
   return clean;
  };
  let next;
  if(mode==='local'){next=build(expected);localStorage.setItem('mccord-demo',JSON.stringify(next))}
  else await sdk.runTransaction(db,async t=>{
   const ref=sdk.doc(db,'households','mccord'),snap=await t.get(ref),current=snap.exists()?snap.data():blank();
   if(!snap.exists()&&(expected.bills.length||expected.income.length))throw Error('The shared record could not be found, so nothing was changed.');
   if(!same(current,expected)&&!rebase)throw Error(undoing?'Another update just arrived, so nothing was undone. Check the activity list and try again.':'Another update arrived. Please reopen the form and try again.');
   next=build(current);t.set(ref,next);
  });
  if(mode==='local'||same(data,expected))publish(next);
  if(close)closeModal();render();if(!quiet)toast(undoing?'Undone':'Saved',false,!undoing&&!!next.undo);return true;
 }catch(e){toast(/offline|unavailable|network/i.test(e.message||'')?'Not saved. Check your connection and try again.':e.message||'Unable to save',true);return false}finally{busy=false}
}
function publish(d){data=E.remember(d)}
function undo(){const last=data.undo;if(!last)return toast('There is nothing to undo.',true);const previous=structuredClone(last);return change(n=>{for(const k of Object.keys(n))if(k!=='activity')delete n[k];Object.assign(n,previous)},{base:structuredClone(data),close:true,undoing:true,label:'Undid the last change'})}

// ---------- Paying and recording ----------
const findBill=key=>{for(const m of [selected,...E.monthsBetween(shift(currentMonth(),-2),shift(currentMonth(),2))]){const r=C(m).bills.find(x=>x.key===key);if(r)return r}return null};
const record=(name,amount,date)=>({name,amount:round(amount),date,at:new Date().toISOString(),by:mode==='local'?'Demo':String(auth?.currentUser?.email||'').split('@')[0]});
function togglePaid(key){
 const r=findBill(key),on=!data.paid?.[key];if(!r)return;
 if(!on&&!confirm('Mark '+r.name+' as not paid?'))return;
 return change(n=>{n.paid??={};n.paid[key]=on;if(on)(n.payments??={})[key]=record(r.name,E.netAmount(r),today());else if(n.payments)delete n.payments[key]},{rebase:true,label:(on?'Paid ':'Unmarked ')+r.name+' '+money(r.amount)});
}
function setAmount(n,r,amount){
 if(r.flexSource){const part=n.flexPayments[r.flexSource].parts.find(x=>x.key===r.key);part.amount=round(amount)}
 else (n.overrides??={})[r.key]={...n.overrides[r.key],amount:round(amount)};
}
function payDetails(key,partial){
 const r=findBill(key);if(!r)return;
 openModal((partial?'Partial payment · ':'Record payment · ')+r.name,form('<p>Planned '+money(r.amount)+' on '+dateName(r.date)+'.</p>'+field(partial?'Amount paid now ($)':'Amount paid ($)','amount',partial?'':r.amount,'number',amountAttrs)+field('Date paid','date',today(),'date','required max="'+today()+'"')+(partial?field('Pay the rest by','rest',r.date>today()?r.date:addDays(today(),7),'date','required'):'')+select('Is this already taken out of your entered balance?','inBalance',[['no','No, subtract it'],['yes','Yes, already gone']],'no'),'Save payment'),v=>formBind(v,x=>{
  const amount=round(Number(x.amount));if(!(amount>=0)||!validDate(x.date)||x.date>today())throw Error('Check the amount and date.');
  if(partial&&(!(amount>0)||amount>=num(r.amount)||!validDate(x.rest)))throw Error('Enter less than '+money(r.amount)+' and a date for the rest.');
  return change(n=>{
   if(n.paid?.[r.key])throw Error('This was just marked paid on another device.');
   if(E.cents([...E.billRows(r.date.slice(0,7),n)].find(z=>z.key===r.key)?.amount)!==E.cents(r.amount))throw Error('This bill was just changed on another device. Reopen it to see the new amount.');
   if(partial){
    const source=r.flexSource||r.key,plan=(n.flexPayments??={})[source]??={month:r.date.slice(0,7),dueDate:r.date,parts:[]};
    plan.parts=[...plan.parts.filter(z=>z.key!==r.key),{key:r.key,date:x.date,amount},{key:'flex-'+uid(),date:x.rest,amount:add(r.amount,-amount)}];
   }else if(round(r.amount)!==amount)setAmount(n,r,amount);
   n.paid[r.key]=true;(n.payments??={})[r.key]={...record(r.name,amount,x.date),...(x.inBalance==='yes'?{inBalance:true}:{})};
  },{rebase:true,close:true,label:(partial?'Part paid ':'Paid ')+r.name+' '+money(amount)});
 }));
}
const people=()=>[...new Set(['Joint',...(data.people||[]),...[...data.bills,...data.income,...(data.debts||[])].map(r=>r.owner).filter(Boolean)])];
const ownerField=v=>select('Belongs to','owner',[['','Not assigned'],...people().map(p=>[p,p])],v||'');
const kindField=r=>select('Type','kind',[['','Automatic ('+E.kinds[E.kindOf({...r,kind:''})]+')'],...Object.entries(E.kinds)],r.kind0??r.kind??'');
const tidy=o=>{for(const k of ['owner','kind','note'])if(o[k]===''||o[k]===undefined)delete o[k];return o};
/* Suggest a category from how this household filed the same name before. */
function suggest(name){const k=norm(name);if(k.length<3)return null;const hit=[...data.bills].reverse().find(r=>norm(r.name)===k)||[...data.bills].reverse().find(r=>norm(r.name).split(' ')[0]===k.split(' ')[0]);return hit?E.category(hit):E.category({name})}
function quickExpense(){
 const env=E.envelopes(currentMonth(),data);
 openModal('Add an expense',form(field('What was it?','name','','text','required maxlength="100" autocomplete="off"')+field('Amount ($)','amount','','number','min="0.01" step="0.01" required inputmode="decimal"')+select('Category','cat',categories.map(c=>[c,c]),'Other')+select('Take it from a budget','envelope',[['','No, it is extra spending'],...env.map(x=>[x.key,x.name+' · '+money(x.left)+' left'])],'')+more('More details',field('Date','date',today(),'date','required max="'+today()+'" min="'+shift(currentMonth(),-1)+'-01"')+ownerField('')+field('Note','note','','text','maxlength="200"')+select('Is this already taken out of your entered balance?','inBalance',[['no','No, subtract it'],['yes','Yes, already gone']],'no')),'Save expense'),v=>{
  const f=v.querySelector('form');let touched=false;f.cat.onchange=()=>{touched=true;match()};
  const match=()=>{const e=env.find(x=>x.cat===f.cat.value&&x.kind==='essential')||(f.cat.value==='Lifestyle'?null:env.find(x=>x.cat===f.cat.value&&f.cat.value!=='Other'));f.envelope.value=e?.key||''};
  f.name.onchange=()=>{if(touched)return;f.cat.value=suggest(f.name.value)||'Other';match()};
  formBind(v,x=>{
   const amount=round(Number(x.amount)),name=x.name.trim();if(!name||!(amount>0)||!validDate(x.date)||x.date>today())throw Error('Check the name, amount and date.');
   const m=x.date.slice(0,7),day=+x.date.slice(8);
   const twin=C(m).bills.find(r=>r.date===x.date&&E.cents(r.amount)===E.cents(amount)&&norm(r.name)===norm(name));
   if(twin&&!confirm(name+' for '+money(amount)+' is already recorded that day. Add it again?'))return;
   const envelope=m===currentMonth()?x.envelope:'';
   return change(n=>{const id=uid(),key=id+'-'+m+'-'+day;n.bills.push(tidy({id,name,amount,cat:x.cat,freq:'once',day,start:m,end:m,expense:true,...(envelope?{envelope}:{}),owner:x.owner,note:x.note.trim()}));n.paid[key]=true;(n.payments??={})[key]={...record(name,amount,x.date),...(x.inBalance==='yes'?{inBalance:true}:{})}},{rebase:true,close:true,label:'Spent '+money(amount)+' · '+name});
  });
 });
}
function confirmPay(key){
 const rows=[...new Map([...C(shift(currentMonth(),-1)).income,...C(currentMonth()).income,...C(shift(currentMonth(),1)).income,...C().income].filter(r=>!r.confirmed).map(r=>[r.key,r])).values()].filter(r=>r.date<=addDays(today(),12)||r.date.startsWith(selected));
 if(!rows.length)return toast('No unconfirmed paydays nearby.');
 const near=rows.find(r=>r.key===key)||[...rows].sort((a,b)=>Math.abs(dayDiff(a.date,today()))-Math.abs(dayDiff(b.date,today())))[0];
 openModal('Confirm payday',form(select('Payday','key',rows.map(r=>[r.key,dateName(r.date)+' · '+r.name+' · '+money(r.amount)]),near.key)+field('Date it reached the bank','actual',today(),'date','required max="'+today()+'"')+field('Actual deposit ($)','amount','','number','min="0.01" step="0.01" required inputmode="decimal"')+select('Is it already in your entered balance?','inBalance',[['yes','Yes, already included'],['no','No, add it']],data.cashSnapshot?.date===today()?'yes':'no')+'<p class="muted">Only confirm money that has arrived. Update your widget after early deposits.</p>','Confirm received'),v=>formBind(v,x=>{
  const r=rows.find(r=>r.key===x.key),amount=Number(x.amount);
  if(!r||!validDate(x.actual)||x.actual>today()||!Number.isFinite(amount)||amount<=0)throw Error('Check the deposit details.');
  if(x.actual<r.estimated&&!confirm('Has this early deposit arrived in your account?'))return;
  return change(n=>{
   if(n.received?.[r.key])throw Error('Already confirmed.');
   (n.received??={})[r.key]=true;(n.receivedDates??={})[r.key]=x.actual;(n.overrides??={})[r.key]={...n.overrides[r.key],amount:round(amount)};
   (n.receipts??={})[r.key]={...record(r.name,amount,x.actual),...(x.inBalance==='yes'?{inBalance:true}:{})};
  },{rebase:true,close:true,label:'Received '+r.name+' '+money(amount)});
 }));
}
/* One line that says where Cash now comes from. */
const cashLine=c=>{if(!c.known)return '';const out=add(c.pending,-sum(c.parts.filter(p=>p.amount<0))),inn=sum(c.parts.filter(p=>p.amount>0));return 'Bank '+money(c.posted)+' on '+dateName(c.date)+(out>0?' − '+money(out)+' paid out':'')+(inn>0?' + '+money(inn)+' received':'')};
const cashBar=c=>'<button type="button" class="cashbar" data-action="os-cash"><span class="grow"><b>Cash now</b><small>'+(c.known?cashLine(c)+(c.stale?' · '+c.age+' days old':''):'Tap to enter what the bank shows')+'</small></span><strong class="'+(c.amount<0?'negative':'')+'">'+(c.known?money(c.amount):'Not entered')+'</strong></button>';
function updateCash(){
 const now=today(),c=E.cashNow(data,now),list=E.recentOut(data,now),shown=new Set(list.map(x=>x.ref)),
  check=x=>'<label class="check-row"><input type="checkbox" data-wait="'+esc(x.ref)+'" '+(x.fresh?'checked':'')+'><span class="grow">'+esc(x.name)+'<small>'+(x.old?'Due ':'Paid ')+dateName(x.date)+'</small></span><strong class="amt">'+money(x.amount)+'</strong></label>',
  near=list.filter(x=>x.fresh||dayDiff(x.date,now)<=10),far=list.filter(x=>!near.includes(x));
 openModal('Cash in your spending accounts',form((c.known?'<p>The app has you at <strong>'+money(c.amount)+'</strong> right now.</p>'+more('How it got there',row('Bank balance',dateName(c.date),c.posted)+(c.pending?row('Other pending charges','',-c.pending):'')+c.parts.map(p=>row(p.name,(p.waiting?'Bank had not taken it yet · ':'Recorded after · ')+dateName(p.date),p.amount)).join('')+row('Cash now','',c.amount)):'')+
  field('Balance the bank shows ($)','posted','','number','step="0.01" required inputmode="decimal"')+
  (list.length?'<div class="waiting"><h3>Has the bank taken these yet?</h3><p class="muted">Leave a check on anything the bank has <strong>not</strong> taken out. The app will subtract it for you. Payments from the last 3 days start checked.</p>'+near.map(check).join('')+(far.length?more('Older payments ('+far.length+')',far.map(check).join('')):'')+'</div>':'')+
  field('Other pending charges, not listed above ($)','pending',0,'number',amountAttrs)+field('Protected cushion ($)','cushion',data.cushion??0,'number',amountAttrs)+
  '<p class="muted">Leave out savings accounts. If you enter the bank’s “available” balance, uncheck anything the bank already lists as pending.</p><div class="reallyhave" role="status" aria-live="polite"><small>What you really have</small><strong id="reallyHave">Enter the bank balance</strong><small id="reallyHow"></small></div>','Save balance'),v=>{
  const f=v.querySelector('form'),boxes=[...v.querySelectorAll('[data-wait]')],checked=()=>new Set(boxes.filter(b=>b.checked).map(b=>b.dataset.wait));
  const show=()=>{const on=checked(),wait=sum(list.filter(x=>on.has(x.ref))),other=num(f.pending.value),has=f.posted.value!=='',left=add(num(f.posted.value),-wait,-other);v.querySelector('#reallyHave').textContent=has?money(left):'Enter the bank balance';v.querySelector('#reallyHave').className=has&&left<0?'negative':'';v.querySelector('#reallyHow').textContent=(has?money(num(f.posted.value))+' in the bank, minus ':'')+money(add(wait,other))+' still to come out'};
  f.oninput=show;show();
  formBind(v,x=>{
   const posted=Number(x.posted),pending=Number(x.pending),cushion=Number(x.cushion),on=checked();if(x.posted===''||![posted,pending,cushion].every(Number.isFinite)||pending<0||cushion<0)throw Error('Check the amounts.');
   // Anything a spouse recorded while this form was open was never shown here, so it still counts.
   return change(n=>{n.cashSnapshot=E.cashSnapshot(n,today(),new Date().toISOString(),{posted,pending},w=>on.has(w.ref)||!shown.has(w.ref));n.cushion=round(cushion)},{rebase:true,close:true,label:'Updated cash balance'});
  });
 });
}

// ---------- Rows ----------
const dot=k=>'<i class="mark '+(k==='income'?'in':k==='installment'?'inst':k==='savings'?'save':k==='discretionary'||k==='essential'?'flexi':'out')+'"></i>';
function line(r,kind='bills'){
 const paid=kind==='bills'&&!!data.paid?.[r.key],p=data.payments?.[r.key];
 if(kind==='income')return '<div class="line">'+dot('income')+'<div class="grow"><div class="name">'+esc(r.name)+'</div><small>'+dateName(r.date)+(r.confirmed?' · Received'+(r.actual?'':' (date unknown)'):r.tentative?' · Possible, not counted':' · Estimated')+(r.owner?' · '+esc(r.owner):'')+(r.official?' · official '+dateName(r.official):'')+'</small></div><strong class="amt positive">+'+money(r.amount)+'</strong>'+(r.confirmed?'':'<button type="button" class="more-btn" aria-label="Options for '+esc(r.name)+'" data-paymenu="'+esc(r.key)+'">⋯</button>')+'</div>';
 const late=!paid&&r.date<today()&&E.required(r.kind);
 return '<div class="line '+(paid?'paid':'')+'"><button type="button" class="check" aria-pressed="'+paid+'" aria-label="'+(paid?'Unmark paid':'Mark paid')+' '+esc(r.name)+'" data-paid="'+esc(r.key)+'">'+(paid?'✓':'')+'</button><div class="grow"><div class="name">'+esc(r.name)+'</div><small><i class="cat" style="background:'+V.hue[E.groupOf(r)]+'"></i>'+(paid&&p?'Paid '+dateName(p.date):dateName(r.date))+' · '+esc(r.cat)+(r.owner?' · '+esc(r.owner):'')+(late?' · <b class="late">Past due</b>':'')+(r.spent?' · '+money(r.spent)+' used':'')+(r.dueDate&&r.dueDate!==r.date?' · originally due '+dateName(r.dueDate):'')+(r.note?' · '+esc(r.note):'')+'</small></div><strong class="amt">'+money(r.amount)+'</strong><button type="button" class="more-btn" aria-label="Options for '+esc(r.name)+'" data-billmenu="'+esc(r.key)+'">⋯</button></div>';
}
function noPlan(c){return c.bills.length||c.income.length?'':'<div class="empty"><h3>No entries for '+monthName(selected)+'</h3><p>Add bills and paydays one at a time, or import a one-time plan. Other months stay as they are.</p>'+button('Add month plan','import-month','primary')+' '+button('Add bill','new-bill')+' '+button('Add payday','new-income')+'</div>'}
const noteCard=x=>'<button type="button" class="note '+x.level+'" data-action="'+esc(x.go||'alerts')+'"><strong><span class="sr">'+({urgent:'Urgent: ',watch:'Watch: ',good:'Good: ',info:'Note: '}[x.level])+'</span>'+esc(x.title)+'</strong><p>'+esc(x.detail)+'</p></button>';

// ---------- Home ----------
const setAside=scale=>scale.everyday>0?'This is extra, on top of '+money(scale.everyday)+' already set aside for everyday spending.':'There is no everyday budget in the plan before '+dateName(scale.cutoff)+', so gas, eating out and personal spending come out of this amount.';
function everyday(now,m){
 const f=E.forecast(data,now,addDays(now,6),{opening:0}),week={};for(const x of f.rows.flatMap(r=>r.items))if(x.envelope)week[x.key]=add(week[x.key]||0,x.amount);
 const envs=[...E.envelopes(m,data),...(addDays(now,6).slice(0,7)>m?E.envelopes(shift(m,1),data).filter(e=>week[e.key]):[])].filter(e=>e.amount>0),many=envs.some(e=>!e.key.includes('-'+m+'-'));
 return envs.length?'<section>'+title('Everyday money',button('Weekly','budget-week'))+'<p class="muted">What the plan gives you for the next 7 days. Log what you spend and the bar goes down.</p>'+envs.map(e=>{const r=C(e.key.match(/-(\d{4}-\d{2})-\d+$/)?.[1]||m).bills.find(x=>x.key===e.key),left=Math.max(0,e.left),k=E.groupOf(r||e);return '<div class="meter"><span class="gicon" style="color:'+V.hue[k]+'">'+V.icon(k)+'</span><div class="grow"><div class="row spread"><b>'+esc(e.name)+(many&&r?' <small>'+fmt(r.date,{month:'short'})+'</small>':'')+'</b><strong>'+money(week[e.key]||0)+'</strong></div><div class="bar" role="img" aria-label="'+esc(money(left)+' of '+money(e.amount)+' left')+'"><i style="width:'+Math.min(100,left/e.amount*100)+'%;background:'+V.hue[k]+'"></i></div><small>'+(e.left<0?money(-e.left)+' over for the month':money(left)+' of '+money(e.amount)+' left for the month')+'</small></div></div>'}).join('')+'</section>':'';
}
let homeView=null;
function renderHome(){
 const now=today(),m=currentMonth(),s=E.safeToSpend(data,now),scale=E.spendingScale(data,now,s),rooms=E.roomAhead(data,now),notes=E.insights(data,now),f=E.forecast(data,now,addDays(now,29),{opening:s.cash.amount,savings:'end'}),goals=(data.buckets||[]).filter(b=>!b.paused&&num(b.target)>num(b.amount)),next=s.nextPay,due=C(m).bills.concat(C(shift(m,1)).bills).filter(r=>!data.paid?.[r.key]&&r.date>=now&&E.required(r.kind)).slice(0,5),ok=scale.ready,flows=E.checkFlows(data,now),c=C(m);
 scale.note=setAside(scale);homeView={scale,rooms};
 const how=more('How this is calculated',row('Cash now',cashLine(s.cash),s.cash.amount)+row('Reserved before payday',s.items.length?'Unpaid bills, debts and daily budgets':'Nothing due',-s.reserve)+row('Protected cushion','',-s.cushion)+row('Left before payday','',s.untilPay)+row('Lowest point in 30 days','After the cushion · '+dateName(s.forecast.lowest.date),s.lookAhead)+'<p><strong>Comfortable</strong> is the smaller of the last two. It counts each day’s bills before that day’s check, so it still works if a check is late in the day.</p>'+row('Lowest end of day','After deposits · '+dateName(scale.end.date),scale.end.close)+'<p><strong>Careful</strong> goes up to there: no day ends below zero, but you may use the cushion or need a check to land on time. Past that is <strong>too much</strong>. Savings targets are not subtracted, and nothing here changes your records.</p>'+s.items.map(x=>row(x.name,dateName(x.date),x.amount)).join(''));
 return '<div class="hero dialcard">'+(ok?V.dial(scale,pick)+V.thinking(pick)+(s.safe<0?'<p class="aside">Planned bills and your cushion need '+money(-s.safe)+' more over the next 30 days. The forecast shows when.</p>':'')+how:'<small>Spending scale</small><div class="big">Update cash</div><p>Enter today’s balance and the scale will show what is comfortable to spend.</p><div class="row">'+button('Update balance','os-cash','primary')+'</div>')+'</div>'+
 '<div class="row wrap home-actions">'+button('+ Expense','os-expense','primary')+button('Confirm payday','os-pay')+button('Weekly review','os-week')+'</div>'+
 '<div class="trio">'+tile('Cash now'+(s.cash.known&&s.cash.age?' · '+s.cash.age+'d old':''),s.cash.known?s.cash.amount:'Not entered','','os-cash')+tile('Set aside for bills',s.reserve,'','budget-week')+tile('Next pay'+(next?' · '+dateName(next.date):''),next?next.amount:'None','','os-paydays')+'</div>'+noPlan(C())+
 (ok?'<section>'+title('When there is more room')+'<p class="muted">What is comfortable to spend on each payday, before savings and if nothing else extra is spent first.</p>'+V.roomChart(rooms)+'</section>':'')+
 (flows.length&&(flows[0].in||flows[0].out)?'<section class="split-card">'+title('Where it goes',button('See it flow','flow','primary'))+'<h3>'+(flows[0].pay?'This check':'Now to '+dateName(flows[0].end))+'</h3>'+V.splitBar(flows[0])+(!flows[0].pay&&flows[1]?'<h3>'+dateName(flows[1].start)+' check, to '+dateName(flows[1].end)+'</h3>'+V.splitBar(flows[1]):'')+'</section>':'')+
 everyday(now,m)+
 '<section>'+title('Coming up',button('Calendar','calendar'))+(due.map(r=>line(r)).join('')||'<p class="muted">No unpaid bills ahead.</p>')+'</section>'+
 '<section>'+title('What needs attention',button('All','alerts'))+notes.slice(0,3).map(noteCard).join('')+'</section>'+
 '<section>'+title('Next 30 days',button('Forecast','forecast'))+(s.cash.known?'':'<p class="muted">No balance entered, so this starts from zero.</p>')+balanceChart(f)+'<p class="muted">The dots are paydays. Includes the savings target on the last day of the month.</p></section>'+
 '<section>'+title('Savings',button('Goals','goals'))+row('This month’s target',money(c.saved)+' recorded',c.goal)+bar(c.saved,c.goal)+goals.slice(0,3).map(b=>'<div class="chart-row"><div class="row spread"><span>'+esc(b.name)+'</span><small>'+money(b.amount)+' of '+money(b.target)+'</small></div>'+bar(b.amount,b.target)+'</div>').join('')+'</section>';
}

// ---------- Flow: where everything goes ----------
let flowView=null;
function flowItems(f){
 const g=f.groups.find(x=>x.id===flowGroup);if(!g)return '';
 return '<div class="opened"><div class="row spread"><h3>'+esc(g.name)+'</h3><strong>'+money(g.amount)+'</strong></div>'+g.items.slice().sort((a,b)=>a.date.localeCompare(b.date)).map(x=>row(x.name,(x.paid?'Paid · ':'')+dateName(x.date)+(x.until&&x.until!==x.date?' to '+dateName(x.until)+' · a little each day':''),x.amount)).join('')+'</div>';
}
function renderFlow(){
 const now=today(),m=currentMonth(),cash=E.cashNow(data,now),month=flowMode==='month',list=month?E.monthFlows(data,m,8):E.checkFlows(data,now,8),f=list.find(x=>x.id===flowId)||(month?list[0]:list.find(x=>x.pay)||list[0]),load=E.loadAhead(data,m,9);
 flowId=f?.id||'';if(!f?.groups.some(g=>g.id===flowGroup))flowGroup='';flowView=f;
 const peak=load.length?Math.max(...load.map(r=>r.total)):0,last=load.at(-1),c=month&&f?C(f.month):null;
 return '<div class="page-head"><h2>Where it goes</h2></div>'+seg([['check','Check by check'],['month','Month by month']],flowMode,'flowmode')+
 (!month&&!cash.known?'<p class="alert"><strong>No cash balance entered.</strong> This starts from zero. '+button('Enter balance','os-cash')+'</p>':'')+
 '<section>'+V.glasses(list,flowId)+'</section>'+
 (f?'<section class="river-card">'+title(month?monthName(f.month):f.first&&!f.pay?'Now to '+dateName(f.end):dateName(f.start)+' to '+dateName(f.end))+(f.groups.length||f.in?V.river(f,flowGroup):'<p class="muted">Nothing planned here yet.</p>')+'<div id="flowItems">'+flowItems(f)+'</div>'+(month?'<p class="muted">Every bill, budget and payment planned for the month, paid or not.'+(f.goal?' The '+money(f.goal)+' savings target is not taken out yet.':'')+'</p>':'<p class="muted">Pay is estimated until you confirm it. '+(f.low<0?'Before the check lands, that day would dip to '+money(f.low)+'.':'The lowest point in this stretch is '+money(f.low)+'.')+'</p>')+'</section>':'')+
 (c?'<section>'+title('How '+fmt(f.month+'-01',{month:'long'})+' is going',button('Reports','reports'))+row('Income',money(c.confirmed)+' received',c.inc)+row('Bills and spending',money(c.paid)+' paid',c.out)+bar(c.paid,c.out)+row('Left after savings target','',c.leftover)+'</section>':'')+
 (peak?'<section>'+title('What gets lighter',button('Installments','installments'))+'<p class="muted">Loans, advances and payment plans each month'+(last&&last.total<peak?'. By '+fmt(last.month+'-01',{month:'long'})+' it is '+money(add(peak,-last.total))+' a month less than the heaviest month.':'.')+'</p>'+V.loadChart(load)+'</section>':'');
}

// ---------- Calendar ----------
function calItems(c){
 const pass=r=>(calOwner==='all'||(r.owner||'')===calOwner),a=c.bills.filter(r=>pass(r)&&(calKind==='all'||calKind===r.kind||calKind==='unpaid'&&!data.paid?.[r.key]||calKind==='bill'&&r.kind==='debt')),b=calKind==='all'||calKind==='income'?c.income.filter(pass):[];
 return [...a.map(r=>[r,'bills']),...b.map(r=>[r,'income'])];
}
const milestones=m=>[...(data.exit?.startsWith(m)?[[data.exit,'Final teaching paycheck']]:[]),...(data.buckets||[]).filter(b=>b.date?.startsWith(m)&&!b.paused).map(b=>[b.date,b.name+' goal date']),...data.bills.filter(r=>r.freq!=='once'&&r.end===m&&!data.bills.some(x=>x!==r&&norm(x.name)===norm(r.name)&&x.start>m)).map(r=>[occurrences([r],m,data).at(-1)?.date||E.monthEnd(m),r.name+' last planned payment'])];
function renderCalendar(){
 const c=C(),now=today(),items=calItems(c),marks=milestones(selected),last=E.monthEnd(selected),cash=E.cashNow(data,now),f=cash.known&&last>=now&&dayDiff(now,last)<800?E.forecast(data,now,last,{opening:cash.amount}):null,close=new Map((f?.rows||[]).map(r=>[r.date,r])),date=dayOf(selected,selectedDay||1),shown=(selectedDay?items.filter(([r])=>r.date===date):items).sort((a,b)=>a[0].date.localeCompare(b[0].date)||b[1].localeCompare(a[1])),r=selectedDay&&close.get(date);
 const cells=Array.from({length:daysIn(selected)},(_,i)=>i+1).map(d=>{
  const dt=dayOf(selected,d),day=items.filter(([r])=>r.date===dt),ks=[...new Set(day.map(([r,k])=>k==='income'?'income':r.kind==='debt'?'bill':r.kind==='essential'?'discretionary':r.kind))],unpaid=day.some(([r,k])=>k==='bills'&&!data.paid?.[r.key]),late=dt<now&&day.some(([r,k])=>k==='bills'&&!data.paid?.[r.key]&&E.required(r.kind)),done=day.some(([,k])=>k==='bills')&&!unpaid,b=close.get(dt),ms=marks.filter(x=>x[0]===dt);
  return '<button type="button" data-day="'+d+'" class="'+(selectedDay===d?'selected ':'')+(dt===now?'today ':'')+(late?'late ':'')+(b&&b.low<0?'short':'')+'" aria-pressed="'+(selectedDay===d)+'" aria-label="'+esc(longDate(dt)+(ks.length?', '+ks.map(k=>k==='income'?'payday':E.kinds[k].toLowerCase()).join(', '):'')+(done?', all paid':'')+(late?', past due':'')+(ms.length?', '+ms.map(x=>x[1]).join(', '):'')+(b?', projected '+money(b.close):''))+'"><b>'+d+'</b><span class="dots">'+(done?'<i class="ok">✓</i>':'')+ks.filter(k=>k==='income'||!done).map(dot).join('')+(ms.length?'<i class="star">★</i>':'')+'</span>'+(b?'<small>'+(b.close<0?'−':'')+(Math.abs(b.close)>=1000?(Math.abs(b.close)/1000).toFixed(1)+'k':Math.round(Math.abs(b.close)))+'</small>':'')+'</button>'}).join('');
 return '<section>'+title('Calendar',button('+ Add','new-entry','primary'))+'<div class="grid">'+select('Show','calKind',[['all','Everything'],['income','Income'],['unpaid','Unpaid'],['bill','Bills and debts'],['installment','Installments'],['essential','Adjustable budgets'],['discretionary','Optional spending'],['savings','Savings']],calKind,'data-cal="kind"')+select('For','calOwner',[['all','Everyone'],['','Not assigned'],...people().map(p=>[p,p])],calOwner,'data-cal="owner"')+'</div><div class="cal-grid">'+['S','M','T','W','T','F','S'].map(d=>'<div class="weekday" aria-hidden="true">'+d+'</div>').join('')+'<span></span>'.repeat(weekdayOf(selected+'-01'))+cells+'</div><div class="legend"><span>'+dot('income')+'Payday</span><span>'+dot('bill')+'Bill</span><span>'+dot('installment')+'Installment</span><span>'+dot('discretionary')+'Budget</span><span>'+dot('savings')+'Savings</span><span>★ Milestone</span></div>'+(f?'<p class="muted">Small numbers are the projected balance at the end of each day.</p>':'')+'</section>'+
 '<section>'+title(selectedDay?longDate(date):monthName(selected),selectedDay?button('Whole month','clear-day'):'')+(r?row('Starts with','',r.opening)+row('Lowest before deposits','',r.low)+row('Ends with','Projected',r.close):selectedDay?'':row('In','',c.inc)+row('Out','',c.out)+row('Left','Before savings',c.net))+marks.filter(x=>!selectedDay||x[0]===date).map(x=>row('★ '+x[1],dateName(x[0]))).join('')+(shown.map(([r,k])=>line(r,k)).join('')||'<p class="muted">Nothing scheduled.</p>')+'</section>'+(selectedDay?'':noPlan(c));
}

// ---------- Budget ----------
const budgetTabs=()=>seg([['bills','Bills'],['pay','Paydays'],['week','Weekly'],['find','Find']],budgetView,'budget');
function renderBudget(){const c=C();return budgetTabs()+(budgetView==='pay'?renderPay(c):budgetView==='week'?P.weekly(data,today()):budgetView==='find'?renderFind():renderBills(c))}
function renderBills(c){
 const list=c.bills.filter(r=>billFilter==='all'||(billFilter==='paid'?data.paid?.[r.key]:!data.paid?.[r.key]));
 return cashBar(E.cashNow(data,today()))+'<div class="grid">'+tile('Planned',c.out)+tile('Unpaid',c.unpaid,'clay')+'</div><section>'+title('Bills and spending',button('+ New bill','new-bill','primary'))+seg([['all','All'],['unpaid','Unpaid'],['paid','Paid']],billFilter,'filter')+(list.map(r=>line(r)).join('')||'<p class="muted">Nothing here.</p>')+'</section><section>'+title('Repeating schedule',button('Manage','manage-bills'))+'<p class="muted">Future months fill in from these. Changing one never rewrites payments you already made.</p></section>'+noPlan(c);
}
function renderPay(c){
 const {groups,prior,conflicts}=allocations(c,data);
 return '<div class="grid">'+tile('Received',c.confirmed,'sage')+tile('Still expected',c.pending)+tile('Left after bills',c.net)+(c.tentative?tile('Possible, not counted',c.tentative):'')+'</div><section>'+title('Paydays',button('+ Add pay','new-income','primary'))+(c.income.map(r=>line(r,'income')).join('')||'<p class="muted">No paydays entered.</p>')+'<div class="row wrap">'+button('Confirm payday','os-pay')+button('Manage schedules','manage-income')+(data.payCalendar?button('Export widget dates','export-widget-dates'):button('Link teaching schedule','link-pay'))+'</div></section><section>'+title('Which check pays what')+'<p class="muted">Each bill uses the latest payday on or before its date. Open a bill’s options to choose an earlier check. This is a plan, not an account balance.</p>'+conflicts.map(b=>'<div class="alert">'+esc(b.name)+': the assigned payday is no longer available, so the automatic plan is shown. <button type="button" class="alt small" data-assign="'+esc(b.key)+'">Review</button></div>').join('')+(prior.length?'<div class="alert">'+money(sum(prior,E.netAmount))+' is due before the first payday. Keep it from earlier cash.</div>'+prior.map(r=>row(r.name,dateName(r.date),r.amount)).join(''):'')+groups.map(g=>{const left=add(sum(g.checks),-sum(g.bills,E.netAmount));return '<div class="week"><div class="row spread"><h3>'+dateName(g.date)+' · '+esc(g.checks.map(r=>r.name).join(' + '))+'</h3><strong class="positive">'+money(sum(g.checks))+'</strong></div>'+g.bills.map(r=>row(r.name,'Due '+dateName(r.date),r.amount,'<button type="button" class="textbtn small" data-assign="'+esc(r.key)+'">Assign</button>')).join('')+row('Left from this check','',left)+'</div>'}).join('')+'</section>'+noPlan(c);
}
function findResults(){
 const q=norm(search);if(q.length<2&&!/^\d/.test(search.trim()))return '<p class="muted">Type a name, category, person, note or amount.</p>';
 const amount=/^[\d.,$ ]+$/.test(search)?E.cents(search.replace(/[^\d.]/g,'')):null,ms=E.monthsBetween(shift(currentMonth(),-14),shift(currentMonth(),14)),hits=[];
 for(const m of ms){const c=C(m);for(const [rows,k] of [[c.bills,'bills'],[c.income,'income']])for(const r of rows)if(amount!==null?E.cents(r.amount)===amount:norm([r.name,r.cat,r.owner,r.note,r.provider].join(' ')).includes(q))hits.push([r,k])}
 hits.sort((a,b)=>Math.abs(dayDiff(today(),a[0].date))-Math.abs(dayDiff(today(),b[0].date)));const top=hits.slice(0,60).sort((a,b)=>b[0].date.localeCompare(a[0].date));
 return '<p class="muted">'+hits.length+' found within 14 months'+(hits.length>60?'. Showing the 60 closest to today.':'.')+'</p>'+top.map(([r,k])=>'<small class="muted">'+monthName(r.date.slice(0,7))+'</small>'+line(r,k)).join('');
}
const renderFind=()=>'<section>'+title('Find a payment')+field('Search','find',search,'search','id="find" autocomplete="off"')+'<div id="findResults">'+findResults()+'</div></section><section>'+title('Compare with the bank',button('Check a bank file','bank'))+'<p class="muted">Open a CSV file downloaded from your bank. It is read on this device only and is never uploaded or stored.</p></section>';

// ---------- Goals ----------
function renderGoals(){
 const c=C(currentMonth()),now=today(),debts=sum(data.debts||[],x=>E.debtNow(x,now)),assets=sum(data.assets||[]),inst=E.installments(data,now);
 let body='';
 if(goalView==='savings')body='<section>'+title('This month',button('Edit target','goal'))+row('Target',money(c.saved)+' recorded so far',c.goal)+bar(c.saved,c.goal)+'<p class="muted">Targets are plans. Only money you record as moved counts as saved.</p></section><section>'+title('Savings goals',button('+ Add','add-buckets','primary'))+((data.buckets||[]).map((b,i)=>[b,i]).sort((a,b)=>(a[0].paused?1:0)-(b[0].paused?1:0)||(num(a[0].priority)||9)-(num(b[0].priority)||9)).map(([b,i])=>{const p=E.goalPace(b,now);return '<div class="goal"><div class="row spread"><div><div class="name">'+esc(b.name)+'</div><small>'+money(b.amount)+' of '+money(b.target)+(b.date?' · by '+dateName(b.date)+' '+b.date.slice(0,4):'')+'</small></div>'+(p.done?'<span class="badge">Done</span>':b.paused?'<span class="badge clay">Paused</span>':'<button type="button" class="alt small" data-contribute="'+i+'">Add money</button>')+'<button type="button" class="more-btn" aria-label="Edit '+esc(b.name)+'" data-wealth="buckets|'+i+'">⋯</button></div>'+bar(b.amount,b.target)+(!p.done&&!b.paused?'<small>'+money(p.left)+' to go'+(p.weekly?' · '+money(p.weekly)+' a week or '+money(p.monthly)+' a month':p.late?' · the date has passed':' · add a date to see the pace')+'</small>':'')+'</div>'}).join('')||'<p class="muted">Add your first goal.</p>')+'</section>';
 if(goalView==='debts')body='<div class="grid">'+tile('Total owed',debts,'clay')+tile('Installments',inst.remaining)+'</div><section>'+title('Debts',button('+ Add','add-debts','primary'))+((data.debts||[]).map((x,i)=>{const bal=E.debtNow(x,now),start=num(x.target);return '<div class="goal"><div class="row spread"><div><div class="name">'+esc(x.name)+'</div><small>'+[x.owner,x.status,x.rate!=null&&x.rate!==''?x.rate+'% APR':'rate not entered',x.payment?money(x.payment)+' a month':'',x.daily?money(x.daily)+' a day interest (estimate)':'',x.advance?({repeat:'repeats every '+(x.advance.every||7)+' days, '+money(x.advance.fee||0)+' each time',stop:'pay off once',paused:'no withdrawals planned, still owed'}[x.advance.mode]):''].filter(Boolean).map(esc).join(' · ')+'</small></div><strong>'+money(bal)+'</strong><button type="button" class="more-btn" aria-label="Edit '+esc(x.name)+'" data-wealth="debts|'+i+'">⋯</button></div>'+(start>0?bar(Math.max(0,start-bal),start)+'<small>'+money(Math.max(0,add(start,-bal)))+' of '+money(start)+' paid down</small>':'')+(x.about?'<p class="muted">'+esc(x.about)+'</p>':'')+(bal===0?'<span class="badge">Paid off</span>':'')+'</div>'}).join('')||'<p class="muted">No debts entered.</p>')+'</section><section>'+title('Payoff order')+field('Extra toward debt each month ($)','extra',data.extraDebt||0,'number','min="0" step="1" inputmode="decimal" id="extraDebt"')+'<div id="payoffResult">'+P.debtsPlan(data,now,num(data.extraDebt))+'</div></section>';
 if(goalView==='inst')body='<div class="grid">'+tile('Left to pay',inst.remaining,'clay')+tile('Next 30 days',inst.next30)+'</div><section>'+title('Installment plans',button('+ Add plan','new-installment','primary'))+'<p class="muted">The purchase itself is not added as spending. Only its payments count.</p>'+(inst.plans.map(p=>'<div class="goal"><div class="row spread"><div><div class="name">'+esc(p.name)+'</div><small>'+[p.purchase?'Purchase '+money(p.purchase):'',p.fees?'fees '+money(p.fees):'',p.done.length+' paid, '+p.left.length+' left',p.finish?'done '+dateName(p.finish):'finished'].filter(Boolean).join(' · ')+'</small></div><strong>'+money(p.remaining)+'</strong></div>'+bar(p.paid,add(p.paid,p.remaining))+(p.left.length?more('Payments',p.left.map(r=>line(r)).join('')):'')+'</div>').join('')||'<p class="muted">No installment payments found.</p>')+'</section>'+(Object.keys(inst.months).length?'<section>'+title('Due each month')+Object.entries(inst.months).sort().map(([m,v])=>row(monthName(m),'',v)).join('')+'</section>':'');
 if(goalView==='worth')body='<div class="hero"><small>Household net worth · entered balances</small><div class="big">'+money(add(assets,-debts,-inst.remaining))+'</div></div><section>'+title('Assets',button('+ Add','add-assets','primary'))+((data.assets||[]).map((r,i)=>row(r.name,'',num(r.amount),'<button type="button" class="more-btn" aria-label="Edit '+esc(r.name)+'" data-wealth="assets|'+i+'">⋯</button>')).join('')||'<p class="muted">Add your first item.</p>')+row('Debts','',-debts)+row('Installments still owed','',-inst.remaining)+'<p class="muted">Savings goals are not added again. Include those balances as assets once.</p></section>';
 return seg([['savings','Savings'],['debts','Debts'],['inst','Installments'],['worth','Net worth']],goalView,'goal')+body;
}

// ---------- More ----------
const menu=(items)=>'<div class="menu">'+items.map(([a,l])=>'<button type="button" data-action="'+a+'">'+l+' <span aria-hidden="true">›</span></button>').join('')+'</div>';
function renderMore(){
 const now=today(),back='<button type="button" class="textbtn" data-action="more">‹ More</button>';
 const views={forecast:()=>P.forecastView(data,now),lab:()=>P.labView(data,now),career:()=>{P.careerResult(data,now);return P.careerView(data,now)},grocery:()=>P.groceryView(data,now),reports:()=>P.reportsView(data,now,selected),checks:()=>P.checksView(data,now),freedom:()=>P.freedomView(data,now,selected,projectionStart()),scenario:()=>back+scenarioPanel(),alerts:()=>back+'<section>'+title('Everything to know')+E.insights(data,now).map(noteCard).join('')+'</section>',settings:()=>back+settingsView()};
 if(views[screen])return views[screen]();
 return '<section>'+title('Plan ahead')+menu([['forecast','Cash forecast'],['lab','What-if lab'],['career','Leaving teaching'],['grocery','Groceries: cash or installments'],['freedom','Freedom fund'],['scenario-open','2027 freedom planner']])+'</section><section>'+title('Understand')+menu([['reports','Reports'],['checks','Check our numbers'],['alerts','All alerts'],...(data.review?[['review-file','December budget review']]:[])])+'</section><section>'+title('Household')+menu([['os-week','Weekly review'],['os-history','Activity and undo'],['manage-bills','Repeating bills'],['manage-income','Pay schedules'],['corrections','Private corrections'],['settings','Settings, backups and updates']])+'</section>';
}
const projectionStart=()=>data.openingMonth||[...data.bills,...data.income].filter(r=>r.freq!=='once'&&validMonth(r.start)).map(r=>r.start).sort()[0]||currentMonth();
function settingsView(){
 const u=U.lastUpdate();
 return '<section>'+title('App version')+row('McCord Money '+VERSION,u.at?'Last updated '+stamp(u.at):'')+(U.state.waiting?'<p>A new version is ready.</p>'+button('Update now','update-now','primary'):button('Check for updates','update-check','primary'))+'<p class="muted" id="updateNote" role="status">'+esc(U.state.error||'New versions download when you open the app. Your records are never part of an update.')+'</p></section><section>'+title('Settings')+menu([['edit-settings','Financial assumptions'],['people','Household members'],['import-month','Import a month plan'],...(data.review?[]:[['review-file','Import a budget review file']])])+'</section><section>'+title('Backups')+menu([['export','Save a private backup'],['restore','Restore a backup file'],['copies','Recovery copies on this device']])+'<p class="muted">Last backup saved from this device: '+esc(stamp(readPref('backup')))+'. Backups are not encrypted, so keep them somewhere private.</p></section><section>'+menu([['signout',mode==='shared'?'Sign out':'Leave demo']])+'<p class="muted">'+(mode==='shared'?'Shared household account. Signing out also removes this device’s saved copies.':'Local demo')+'. No bank connection or paid services.</p></section>';
}
const readPref=k=>{try{return localStorage.getItem('mccord-'+k)}catch{return null}},writePref=(k,v)=>{try{localStorage.setItem('mccord-'+k,v)}catch{}};

// ---------- Rendering ----------
const icons={Home:'<path d="M3 11 12 3l9 8v10h-6v-6H9v6H3z"/>',Flow:'<path d="M5 3v9a4 4 0 0 0 4 4h11M9 3v5a3 3 0 0 0 3 3h8M5 12v9"/>',Calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v5M17 3v5M3 10h18"/>',Budget:'<path d="M5 3h14v18l-4-2-3 2-3-2-4 2zM8 8h8M8 12h8M8 16h4"/>',Goals:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',More:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'};
function render(){
 if(!mode)return;renderWaiting=false;
 $('month').value=selected;$('monthTitle').textContent=monthName(selected);
 const useMonth=tab==='Calendar'||tab==='Budget'&&(budgetView==='bills'||budgetView==='pay')||tab==='More'&&['reports','freedom','scenario'].includes(screen);$('monthbar').hidden=!useMonth;
 const open=[...$('view').querySelectorAll('details[open]>summary')].map(x=>x.textContent),slid=$('view').querySelector('.glasses')?.scrollLeft;V.leaveRiver();
 try{$('view').innerHTML=(offlineAt?'<div class="alert">Offline. Showing the copy saved '+esc(stamp(offlineAt))+'. Changes are paused until you reconnect.</div>':'')+({Home:renderHome,Flow:renderFlow,Calendar:renderCalendar,Budget:renderBudget,Goals:renderGoals,More:renderMore}[tab]||renderHome)()}
 catch(e){console.error(e);$('view').innerHTML='<section>'+title('This screen could not be shown')+'<p>Your records are safe. Try another tab, or save a backup from here.</p>'+button('Save a private backup','export','primary')+'</section>'}
 for(const x of $('view').querySelectorAll('details>summary'))if(open.includes(x.textContent))x.parentElement.open=true;
 $('view').classList.toggle('enter',entering);if(entering){clearTimeout(enterTimer);enterTimer=setTimeout(()=>$('view').classList.remove('enter'),2600)}
 try{mount(slid)}catch(e){console.error(e)}entering=pouring=false;
 $('nav').innerHTML=Object.keys(icons).map(t=>'<button type="button" data-tab="'+t+'" class="'+(tab===t?'active':'')+'" '+(tab===t?'aria-current="page"':'')+'><svg viewBox="0 0 24 24" aria-hidden="true">'+icons[t]+'</svg>'+t+'</button>').join('');
}
/* Pictures come to life after the page is in place. They animate when a screen opens or a new check is chosen, not on every save. */
function mount(slid){
 const card=$('view').querySelector('.dialcard');
 if(tab==='Home'&&card&&homeView)V.mountDial(card,homeView.scale,homeView.rooms,E.weigh,{picked:pick,animate:entering,onPick:v=>{pick=v}});
 if(tab==='Flow'&&flowView){
  const g=$('view').querySelector('.glasses'),on=g?.querySelector('.on');if(g&&on)g.scrollLeft=slid??Math.max(0,on.offsetLeft-g.clientWidth/2+on.offsetWidth/2);
  V.mountRiver($('view'),flowView,{animate:entering||pouring});
 }
}
/* A spouse's update must not pull the keyboard away or replace a half-filled field. */
const softRender=()=>{const a=document.activeElement;if($('modal').open||a&&$('view').contains(a)&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))renderWaiting=true;else render()};
$('view').addEventListener('focusout',()=>setTimeout(()=>{if(renderWaiting)softRender()},50));
const toTop=()=>window.scrollTo({top:0,behavior:'instant'});
function setTab(t){tab=t;entering=true;if(t==='More')screen='menu';render();toTop()}
function setMonth(m){if(!validMonth(m)||m<'1900-01'||m>'2199-12')return;selected=m;selectedDay=null;render()}
$('prev').onclick=()=>setMonth(shift(selected,-1));$('next').onclick=()=>setMonth(shift(selected,1));$('today').onclick=()=>setMonth(currentMonth());$('month').onchange=e=>setMonth(e.target.value);
function start(){$('login').hidden=true;$('app').hidden=false;softRender()}

// ---------- Schedules and single payments ----------
const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
function ruleEditor(kind,r=null){
 if(kind==='income'&&r&&(data.payCalendar?.ids.includes(r.id)||data.payCalendar?.items.some(p=>p.id===r.id)))return toast('This follows your linked calendar. Edit single checks in Budget › Paydays.',true);
 const isBill=kind==='bills',existing=!!r;let eff=existing?(currentMonth()>r.start?currentMonth():r.start):selected;if(existing&&r.end&&eff>r.end)eff=r.end;
 const item=r||{name:'',amount:'',freq:'monthly',day:selectedDay||1,start:selected,end:'',cat:'Other'},f0=item.freq==='monthly'&&item.every===2?'every2':item.freq;
 openModal(existing?'Edit schedule':'Add '+(isBill?'bill':'payday'),form(field('Name','name',item.name,'text','required maxlength="100"')+field('Amount ($)','amount',item.amount,'number',amountAttrs)+(isBill?select('Category','cat',categories.map(c=>[c,c]),E.category(item)):'')+select('How often','freq',[['monthly','Monthly'],['every2','Every other month'],['weekly','Weekly'],['twice','Twice monthly (1st and 15th)'],['once','One time']],f0)+field('Day of the month','day',item.freq==='weekly'?1:item.day,'number','min="1" max="31" required step="1"')+select('Weekday','weekday',weekdays.map((d,i)=>[i,d]),item.freq==='weekly'?item.day:weekdayOf(today()))+field(existing?'Change it starting':'First month','start',eff,'month','required')+field('Last month (optional)','end',item.end||'','month')+ownerField(item.owner)+(isBill?kindField(item):'<label class="check-row"><input type="checkbox" name="tentative" '+(item.tentative?'checked':'')+'><span>Not guaranteed. Do not count it until it arrives</span></label><label class="check-row"><input type="checkbox" name="stopsAtExit" '+(item.stopsAtExit?'checked':'')+'><span>Stops when teaching ends (for planning)</span></label>')+(existing?'<p class="muted">Earlier months and anything already '+(isBill?'paid':'received')+' stay exactly as they are.</p>':''),'Save schedule')+(existing?'<button type="button" class="danger wide" id="endRule">End this schedule</button>':''),v=>{
  const q=v.querySelector('form'),show=()=>{const w=q.freq.value;q.day.closest('label').hidden=w==='weekly'||w==='twice';q.weekday.closest('label').hidden=w!=='weekly';q.end.closest('label').hidden=w==='once'};q.freq.onchange=show;show();
  formBind(v,x=>{
   const nr=tidy({...item,name:x.name.trim(),amount:Number(x.amount),freq:x.freq==='every2'?'monthly':x.freq,day:x.freq==='weekly'?Number(x.weekday):x.freq==='twice'?1:Number(x.day),start:x.start,end:x.freq==='once'?x.start:x.end,owner:x.owner,...(isBill?{cat:x.cat,kind:x.kind}:{}),id:existing?r.id:uid()});
   if(x.freq==='every2')nr.every=2;else{delete nr.every;delete nr.anchor}
   if(!isBill)for(const k of ['tentative','stopsAtExit'])if(x[k])nr[k]=true;else delete nr[k];
   validateRule(nr);
   if(existing&&nr.start<(r.start||'1900-01'))throw Error('Choose a month on or after the original start.');
   if(existing&&r.end&&nr.start>r.end)throw Error('This schedule already ended. Add a new one to restart it.');
   return change(n=>{if(existing)E.editRule(n,kind,r.id,nr,uid);else n[kind].push(nr)},{base:editBase,close:true,label:(existing?'Changed ':'Added ')+nr.name});
  });
  if(existing)v.querySelector('#endRule').onclick=()=>openModal('End '+r.name,form(field('Last month to keep','after',eff,'month','required min="'+esc(r.start||'')+'"')+'<p class="muted">Payments already made stay in your history.</p>','End schedule'),v=>formBind(v,x=>{if(!validMonth(x.after)||x.after<(r.start||''))throw Error('Choose a month in this schedule.');return change(n=>E.endRule(n,kind,r.id,x.after),{base:editBase,close:true,label:'Ended '+r.name+' after '+x.after})}));
 });
}
function occurrenceEditor(kind,key){
 const r=kind==='bills'?findBill(key):[selected,currentMonth(),shift(currentMonth(),1),shift(currentMonth(),-1)].flatMap(m=>C(m).income).find(x=>x.key===key);if(!r)return;
 const rule=data[kind].find(x=>x.id===r.id),m=r.date.slice(0,7),ref=(key.match(/-(\d{4}-\d{2})-\d+$/)?.[1])||m,linked=!!r.official;
 openModal('Edit this '+(kind==='bills'?'payment':'payday'),form(field('Name','name',r.name,'text','required maxlength="100"')+field('Amount ($)','amount',r.amount,'number',amountAttrs)+field('Date','date',r.date,'date','required min="'+(linked?m:ref)+'-01" max="'+E.monthEnd(linked?m:ref)+'"')+(kind==='bills'?select('Category','cat',categories.map(c=>[c,c]),r.cat)+kindField({...r,kind0:data.overrides?.[key]?.kind??rule?.kind??''}):'')+ownerField(r.owner)+field('Note','note',r.note||'','text','maxlength="200"')+'<p class="muted">Only this one changes. The schedule stays the same.</p>')+'<div class="row wrap"><button type="button" class="alt" id="editSeries">Edit the schedule</button><button type="button" class="danger" id="skip">Remove this one</button></div>',v=>{
  formBind(v,x=>{
   const within=linked?m:ref;if(!validDate(x.date)||x.date.slice(0,7)!==within||!x.name.trim()||!Number.isFinite(Number(x.amount))||Number(x.amount)<0)throw Error('Check the payment details. The date must stay in '+monthName(within)+'.');
   return change(n=>{if(linked)n.payCalendar.items.find(p=>p.key===key).estimate=x.date;n.overrides??={};const o={...n.overrides[key],...x,amount:round(Number(x.amount)),name:x.name.trim()};for(const k of ['owner','note','kind'])if(!o[k]&&!rule?.[k])delete o[k];n.overrides[key]=o;if(n.payments?.[key])n.payments[key]={...n.payments[key],amount:o.amount}},{base:editBase,close:true,label:'Edited '+x.name.trim()});
  });
  v.querySelector('#editSeries').onclick=()=>rule?ruleEditor(kind,rule):toast('No schedule found.',true);
  v.querySelector('#skip').onclick=()=>{if(!confirm(data.paid?.[key]?'This is marked paid. Remove it anyway?':'Remove this one only?'))return;change(n=>{n.overrides??={};n.overrides[key]={...(n.overrides[key]||{}),skipped:true};if(n.payments)delete n.payments[key]},{base:editBase,close:true,label:'Removed '+r.name+' '+r.date})};
 });
}
const often=r=>r.every>1?'every '+r.every+' months':{weekly:'weekly, '+weekdays[r.day],monthly:'monthly on day '+r.day,twice:'1st and 15th',once:'one time'}[r.freq]||r.freq;
function manage(kind){
 const rows=(data[kind]||[]).filter(r=>r.freq!=='once'),now=currentMonth(),show=r=>row(r.name,often(r)+' · '+(data.payCalendar?.ids.includes(r.id)?'linked calendar':(r.start||'any')+' to '+(r.end||'ongoing')),num(r.amount),'<button type="button" class="textbtn small" data-rule="'+kind+'|'+esc(r.id)+'">Edit</button>'),live=rows.filter(r=>!r.end||r.end>=now),past=rows.filter(r=>r.end&&r.end<now);
 openModal(kind==='bills'?'Repeating bills':'Pay schedules',button('+ Add',kind==='bills'?'new-bill':'new-income','primary')+live.map(show).join('')+(past.length?more('Ended ('+past.length+')',past.map(show).join('')):'')+(rows.length?'':'<p>No schedules.</p>'));
}
function assignment(key){const r=findBill(key);if(!r)return;const c=C(r.date.slice(0,7)),choices=[['','Automatic'],...[...new Set(c.income.filter(p=>p.date<=r.date).map(p=>p.date))].map(d=>[d,dateName(d)+' · '+money(sum(c.income.filter(p=>p.date===d)))])];openModal('Pay '+r.name+' from',form(select('Payday','payday',choices,data.assignments?.[key]||'')),v=>formBind(v,x=>change(n=>{n.assignments??={};if(x.payday)n.assignments[key]=x.payday;else delete n.assignments[key]},{base:editBase,close:true,label:'Assigned '+r.name})))}
function billMenu(key){
 const r=findBill(key);if(!r)return;const paid=data.paid?.[key];
 openModal(r.name,'<p>'+money(r.amount)+' · '+longDate(r.date)+' · '+E.kinds[r.kind]+'</p><div class="menu">'+(!paid?'<button type="button" data-paythis="'+esc(key)+'">Paid a different amount or date <span>›</span></button><button type="button" data-partial="'+esc(key)+'">Record a partial payment <span>›</span></button><button type="button" data-flex="'+esc(key)+'">Push back or split <span>›</span></button><button type="button" data-assign="'+esc(key)+'">Choose which paycheck <span>›</span></button>':'')+(!r.flexSource?'<button type="button" data-occ="bills|'+esc(key)+'">Edit details <span>›</span></button>':'')+'</div>');
}
function flexEditor(key){
 const r=findBill(key);if(!r)return;if(data.paid?.[key])return toast('Unmark paid before rescheduling.',true);
 const m=r.date.slice(0,7),sourceKey=r.flexSource||r.key,existing=data.flexPayments?.[sourceKey],due=existing?.dueDate||r.date,nextPay=[...C(m).income,...C(shift(m,1)).income].find(x=>x.date>r.date&&!x.tentative);
 openModal('Reschedule · '+r.name,form('<p>Original due date <strong>'+dateName(due)+'</strong> · '+money(r.amount)+'</p><p class="muted">This changes your plan, not the deadline. Late fees may apply.</p>'+select('What would you like to do?','option',[['custom','Choose a date'],['3','Push back 3 days'],['7','Push back 7 days'],['pay','Next payday'],['split','Split into two payments']],'custom')+field('Payment date','date',r.date,'date','required')+field('First payment ($)','first','','number','min="0.01" step="0.01" inputmode="decimal"')+field('Second payment date','second',r.date,'date'),'Save payment plan'),v=>{
  const q=v.querySelector('form'),show=()=>{const s=q.option.value==='split';q.first.closest('label').hidden=q.second.closest('label').hidden=!s;q.date.closest('label').hidden=!['custom','split'].includes(q.option.value)};q.option.onchange=show;show();
  formBind(v,x=>{
   let date=x.date;if(['3','7'].includes(x.option))date=addDays(r.date,Number(x.option));if(x.option==='pay'){if(!nextPay)throw Error('No later payday found. Choose a date.');date=nextPay.date}
   if(!validDate(date))throw Error('Choose a valid date.');
   let parts=[{key:r.key,date,amount:num(r.amount)}];
   if(x.option==='split'){const a=round(Number(x.first));if(!Number.isFinite(a)||a<=0||a>=num(r.amount)||!validDate(x.second)||x.second<date)throw Error('Enter a smaller first amount and a later second date.');parts=[{key:r.key,date,amount:a},{key:'flex-'+uid(),date:x.second,amount:add(r.amount,-a)}]}
   if(parts.some(p=>p.date>due)&&!confirm('This is after the original due date. Check for late fees. Continue?'))return;
   return change(n=>{n.flexPayments??={};const p=n.flexPayments[sourceKey]||{month:m,dueDate:due,parts:[]};p.parts=[...p.parts.filter(z=>z.key!==r.key),...parts];n.flexPayments[sourceKey]=p},{base:editBase,close:true,label:'Rescheduled '+r.name});
  });
 });
}
function newInstallment(){
 openModal('Add installment plan',form(field('What did you buy?','name','','text','required maxlength="80"')+field('Purchase amount ($)','amount','','number','min="0.01" step="0.01" required inputmode="decimal"')+field('Fees or interest ($)','fees',0,'number',amountAttrs)+field('Provider','provider','','text','required maxlength="40" list="providers"')+'<datalist id="providers"><option>Zip<option>Klarna<option>Affirm<option>Afterpay</datalist>'+field('Number of payments','count',4,'number','min="1" max="60" step="1" required')+field('First payment date','first',today(),'date','required')+select('Payments repeat every','gap',[['14','2 weeks'],['7','Week'],['30','Month']],'14')+ownerField(''),'Preview plan'),v=>formBind(v,x=>{
  const total=add(x.amount,x.fees),count=Number(x.count);if(!x.name.trim()||!x.provider.trim()||!(total>0)||!Number.isInteger(count)||count<1||count>60||!validDate(x.first))throw Error('Check the plan details.');
  const c=E.cents(total),rows=Array.from({length:count},(_,i)=>{const m=shift(x.first.slice(0,7),i);return {date:x.gap==='30'?dayOf(m,Math.min(+x.first.slice(8),daysIn(m))):addDays(x.first,i*Number(x.gap)),amount:(Math.floor(c*(i+1)/count)-Math.floor(c*i/count))/100}});
  openModal('Review plan',rows.map(r=>row(longDate(r.date),'',r.amount)).join('')+row('Total','Purchase plus fees',total)+'<button type="button" class="primary wide" id="saveplan">Add these payments</button>',v=>v.querySelector('#saveplan').onclick=()=>change(n=>{const planId=uid();for(const r of rows)n.bills.push(tidy({id:uid(),name:x.provider.trim()+' · '+x.name.trim(),amount:r.amount,cat:'Debt',kind:'installment',provider:x.provider.trim(),planId,planName:x.name.trim()+' · '+x.provider.trim(),purchase:Number(x.amount),fees:Number(x.fees),owner:x.owner,freq:'once',day:+r.date.slice(8),start:r.date.slice(0,7),end:r.date.slice(0,7)}))},{base:editBase,close:true,label:'Added installment plan '+x.name.trim()}));
 }));
}

// ---------- Goals, debts, assets ----------
function wealthEditor(key,index=null){
 const r=index===null?{name:'',amount:'',target:''}:data[key][index],b=key==='buckets',d=key==='debts',a=r.advance;
 openModal((index===null?'Add ':'Edit ')+({buckets:'savings goal',debts:'debt',assets:'asset'}[key]),form(field('Name','name',r.name,'text','required maxlength="100"')+field(b?'Saved so far ($)':d?'Balance owed ($)':'Current value ($)','amount',r.amount,'number',amountAttrs)+(b||d?field(d?'Original balance ($)':'Goal amount ($)','target',r.target,'number',amountAttrs):'')+(b?field('Goal date (optional)','date',r.date||'','date')+select('Priority','priority',[['','Not set'],[1,'1 · First'],[2,'2'],[3,'3 · Later']],r.priority||'')+'<label class="check-row"><input type="checkbox" name="paused" '+(r.paused?'checked':'')+'><span>Paused</span></label>':'')+(d?field('Monthly payment ($, optional)','payment',r.payment??'','number','min="0" step="0.01" inputmode="decimal"')+field('Interest rate (APR %, leave blank if unknown)','rate',r.rate??'','number','min="0" max="400" step="0.01" inputmode="decimal"')+field('Interest per day ($, optional)','daily',r.daily??'','number','min="0" step="0.01" inputmode="decimal"')+field('Balance is as of','asOf',r.asOf||today(),'date')+ownerField(r.owner)+field('Note','about',r.about||'','text','maxlength="300"')+select('Is it a payday advance?','mode',[['','No'],['repeat','Yes, repaid and taken again'],['stop','Yes, pay it off once'],['paused','Yes, still owed but no withdrawals planned']],a?.mode||'')+field('Cost each time ($)','fee',a?.fee??0,'number','min="0" step="0.01" inputmode="decimal"')+field('Next repayment (blank = next payday)','next',a?.next||'','date')+field('Repeats every (days)','every',a?.every||7,'number','min="1" max="60" step="1"'):''))+(index!==null?'<button type="button" class="danger wide" id="removeWealth">Remove</button>':''),v=>{
  if(d){const q=v.querySelector('form'),show=()=>{for(const k of ['fee','next','every'])q[k].closest('label').hidden=!q.mode.value||q.mode.value==='paused'};q.mode.onchange=show;show()}
  formBind(v,x=>{
   const nr={...r,id:r.id||uid(),name:x.name.trim(),amount:round(Number(x.amount)),...(b||d?{target:round(Number(x.target))}:{})};
   if(!nr.name||!(nr.amount>=0)||(b||d)&&!(nr.target>=0))throw Error('Check the name and amounts.');
   const opt=(k,v)=>{if(v===''||v===undefined||v===false)delete nr[k];else nr[k]=v};
   if(b){opt('date',x.date);opt('priority',x.priority&&Number(x.priority));opt('paused',!!x.paused)}
   if(d){for(const k of ['payment','rate','daily'])opt(k,x[k]===''?'':Number(x[k]));opt('asOf',x.daily?x.asOf:'');opt('owner',x.owner);opt('about',x.about.trim());opt('advance',x.mode?tidy({mode:x.mode,fee:Number(x.fee)||0,next:x.next||'',every:Number(x.every)||7}):'')}
   return change(n=>{n[key]??=[];if(index===null)n[key].push(nr);else n[key][index]=nr},{base:editBase,close:true,label:(index===null?'Added ':'Updated ')+nr.name});
  });
  if(index!==null)v.querySelector('#removeWealth').onclick=()=>{if(confirm('Remove '+r.name+'?'))change(n=>{n[key].splice(index,1)},{base:editBase,close:true,label:'Removed '+r.name})};
 });
}
function contribute(i){
 const b=data.buckets[i];openModal('Add money · '+b.name,form(field('Amount moved ($)','amount','','number','min="0.01" step="0.01" required inputmode="decimal"')+field('Date','date',today(),'date','required max="'+today()+'"')+select('Is it already taken out of your entered balance?','inBalance',[['no','No, subtract it'],['yes','Yes, already gone']],'no')+'<p class="muted">This is a transfer to savings, not spending. It counts toward this month’s target.</p>','Record it'),v=>formBind(v,x=>{
  const amount=round(Number(x.amount));if(!(amount>0)||!validDate(x.date)||x.date>today())throw Error('Check the amount and date.');
  return change(n=>{const t=n.buckets.find((q,k)=>b.id?q.id===b.id:k===i&&q.name===b.name);if(!t)throw Error('That goal was just changed on another device. Reopen it.');t.id??=uid();t.amount=add(t.amount,amount);(n.contributions??=[]).push({id:uid(),bucket:t.id,...record(t.name,amount,x.date),...(x.inBalance==='yes'?{inBalance:true}:{})})},{rebase:true,close:true,label:'Saved '+money(amount)+' · '+b.name});
 }));
}
function settings(){openModal('Financial assumptions',form(field('Monthly savings target ($)','goal',data.goal,'number',amountAttrs)+field('Opening savings for the freedom fund ($)','opening',data.opening,'number',amountAttrs)+field('Freedom fund starts','openingMonth',projectionStart(),'month','required')+field('Final paycheck date','exit',data.exit,'date')+field('Expected retirement refund ($)','refund',data.refund,'number',amountAttrs)+field('Refund month','refundMonth',data.refundMonth,'month')+field('Vehicle purchase budget ($, 0 for none)','car',data.car,'number',amountAttrs)+field('Vehicle purchase month','carMonth',data.carMonth,'month')+'<p class="muted">These are estimates for planning. They never become actual bills or income by themselves.</p>'),v=>formBind(v,x=>change(n=>{for(const k of ['goal','opening','car','refund']){const z=Number(x[k]);if(!Number.isFinite(z)||z<0)throw Error('Check the amounts.');n[k]=z}for(const k of ['openingMonth','carMonth','refundMonth','exit'])n[k]=x[k]},{base:editBase,close:true,label:'Changed assumptions'})))}
function goalEditor(){const m=currentMonth();openModal('Savings target',form(field('Target for '+monthName(m)+' ($)','goal',E.goalFor(m,data),'number',amountAttrs)+select('Use it for','scope',[['month','This month only'],['default','Every month without its own target']],'month')),v=>formBind(v,x=>change(n=>{const val=Number(x.goal);if(!(val>=0))throw Error('Check the amount.');if(x.scope==='month'){n.monthGoals??={};n.monthGoals[m]=val}else n.goal=val},{base:editBase,close:true,label:'Changed savings target'})))}
function peopleEditor(){openModal('Household members',form(field('Names, separated by commas','people',(data.people||[]).join(', '),'text','maxlength="120"')+'<p class="muted">Used to show whose income, bills and debts are whose.</p>'),v=>formBind(v,x=>change(n=>{n.people=x.people.split(',').map(s=>s.trim()).filter(Boolean).slice(0,6)},{base:editBase,close:true,label:'Updated household members'})))}

// ---------- Month plan import ----------
function parsePlan(raw,m){let rows=[];for(let [i,l] of raw.trim().split(/\r?\n/).entries()){if(!l.trim())continue;let [type,date,a,...rest]=l.split('|').map(s=>s.trim());let name=rest.join('|').trim(),amount=Number(a);if(!['B','I'].includes(type)||!validDate(date)||date.slice(0,7)!==m||!a||!Number.isFinite(amount)||amount<0||!name||name.length>100)throw Error('Check line '+(i+1)+': use B or I | YYYY-MM-DD | amount | name. Dates must be in '+monthName(m)+'.');rows.push({kind:type==='B'?'bills':'income',name,amount:round(amount),day:Number(date.slice(8)),freq:'once',start:m,end:m})}if(!rows.length||rows.length>100)throw Error('Paste between 1 and 100 entries.');return rows}
function monthImport(){const m=selected;let existing=calc(m,data);openModal('Import '+monthName(m),'<p class="muted">Paste a one-time month plan. B = bill, I = income. Each line uses <strong>type | date | amount | name</strong>. Other months stay unchanged.</p>'+(existing.bills.length||existing.income.length?'<div class="alert">This month already has entries. Import is disabled to prevent duplicates. Add other payments individually.</div>':'<form id="plan"><label>Month plan<textarea required id="planText" placeholder="B | '+m+'-01 | 50 | Example bill"></textarea></label><button>Review plan</button></form><div id="planPreview"></div>'),v=>{let f=v.querySelector('#plan');if(!f)return;f.onsubmit=e=>{e.preventDefault();try{let raw=v.querySelector('#planText').value,rows=parsePlan(raw,m),b=rows.filter(r=>r.kind==='bills'),i=rows.filter(r=>r.kind==='income');v.querySelector('#planPreview').innerHTML='<section><h3>Review before saving</h3><p>'+i.length+' paydays · '+money(sum(i))+'<br>'+b.length+' bills · '+money(sum(b))+'<br>Planned remaining: '+money(sum(i)-sum(b))+'</p><small>Payment status starts unpaid. Verify any estimates and mark bills you already paid.</small><button class="wide" id="applyPlan">Import this month</button></section>';v.querySelector('#applyPlan').onclick=()=>{if(v.querySelector('#planText').value!==raw)return toast('Plan changed. Review again.',true);change(n=>{let c=calc(m,n);if(c.bills.length||c.income.length)throw Error('This month is no longer empty.');for(let {kind,...r} of rows)n[kind].push({...r,id:uid()})},{base:editBase,close:true})}}catch(err){toast(err.message,true)}}})}
// ---------- Private pay calendar (Scriptable) ----------
function prepareCalendar(d,id,raw){
 const rows=JSON.parse(raw);
 if(!Array.isArray(rows)||rows.length!==13)throw Error('Paste the complete schedule from Scriptable.');
 const seed=d.income.find(r=>r.id===id&&r.freq==='twice');
 if(!seed)throw Error('Choose the twice-monthly teaching schedule.');
 const related=d.income.filter(r=>norm(r.name)===norm(seed.name));
 const series=related.filter(r=>r.freq==='twice');
 const items=rows.map((pair,i)=>{
  if(!Array.isArray(pair)||pair.length!==2||!pair.every(x=>typeof x==='string'&&validDate(x)))throw Error('Invalid calendar date.');
  const [official,estimate]=pair,m=official.slice(0,7);
  if(m!==shift(rows[0][0].slice(0,7),Math.ceil(i/2))||estimate>official||estimate.slice(0,7)!==m||
    (i&&(official<=rows[i-1][0]||estimate<=rows[i-1][1]))||(Number(official.slice(-2))<=15)!==Boolean(i%2))throw Error('Check the order of dates.');
  const day=i%2?15:1,source=day===1?shift(m,1):m;
  let candidates=series.filter(r=>active(r,source));
  if(!candidates.length&&i===rows.length-1)candidates=series.filter(r=>active(r,m));
  if(candidates.length!==1)throw Error('Missing or overlapping teaching schedules in '+source+'. No changes saved.');
  const rule=candidates[0],key=slot(rule,source,day);
  return {key,id:rule.id,source,day,official,estimate};
 });
 if(!items.some(x=>x.id===id))throw Error('Choose an active teaching schedule.');
 const start=items[0].source;
 return {items,ids:series.filter(r=>!r.end||r.end>=start).map(r=>r.id),start};
}
function resolveExisting(plan,review){
 const matches=plan.items.map(p=>{
  const seed=data.income.find(r=>r.id===p.id);
  const month=p.official.slice(0,7);
  return occurrences(data.income.filter(r=>r.freq!=='twice'&&norm(r.name)===norm(seed.name)),month,data)
   .filter(r=>(Number(r.date.slice(-2))>15)===(p.day===1));
 });
 if(!matches.some(a=>a.length))return review();
 const body=matches.map((rows,i)=>{
  if(!rows.length)return '';
  const p=plan.items[i];
  const choices=[['','Choose an option'],...rows.map(r=>[r.key,'Use '+r.date+' · '+money(r.amount)+(data.received?.[r.key]?' · received':'')]),['separate','All listed entries are separate income']];
  return select('Official '+p.official+' · estimated '+p.estimate,'match'+i,choices,'');
 }).join('');
 openModal('Match existing pay',form('<p>Choose the existing entry for each paycheck. Its amount and confirmation stay intact. Choose separate only if you expect both payments.</p>'+body,'Review matches'),v=>formBind(v,choices=>{
  if(!same(editBase,data))throw Error('Budget changed. Reopen setup.');
  const items=plan.items.map((p,i)=>{
   if(!matches[i].length)return p;
   const choice=choices['match'+i];
   if(choice==='separate')return p;
   const r=matches[i].find(x=>x.key===choice);
   if(!r)throw Error('Choose a match for '+p.official+'.');
   if(data.received?.[p.key]||data.overrides?.[p.key]?.skipped)throw Error('The recurring check is already confirmed or skipped. Review both entries before linking.');
   return {...p,key:r.key,id:r.id,originalDate:r.date,source:r.date.slice(0,7),day:Number(r.date.slice(-2))};
  });
  plan.items=items;
  review();
 }));
}
function importSchedule(){
 const choices=data.income.filter(r=>r.freq==='twice').map(r=>[r.id,r.name+' · '+r.start+' · '+money(r.amount)]);
 if(!choices.length)return toast('No twice-monthly schedule found.',true);
 openModal('Link teaching pay',form(select('Teaching only · check the name','series',choices,'')+
 '<label>Paste schedule from Scriptable<textarea name="raw" required rows="4" style="width:100%"></textarea></label>','Preview'),v=>formBind(v,x=>{
  const plan=prepareCalendar(editBase,x.series,x.raw), draft={...editBase,payCalendar:plan};
  if(!same(editBase,data))throw Error('Budget changed. Reopen setup.');
  resolveExisting(plan,()=>{
  const preview=plan.items.map(p=>{
   const o=data.overrides?.[p.key],received=data.received?.[p.key];
   const rule=data.income.find(r=>r.id===p.id);
   return '<p>'+esc(rule.name)+' · '+money(o?.amount??rule.amount)+'<br>'+p.official+' → '+p.estimate+
    (p.originalDate?' · reusing '+esc(p.originalDate):'')+(received?' · already received, retained':o?.skipped?' · skipped, retained':o?.date?' · replaces '+esc(o.date):'')+'</p>';
  }).join('');
  const months=[...new Set(plan.items.map(p=>p.official.slice(0,7)))];
  const conflicts=months.flatMap(m=>allocations(calc(m,draft),draft).conflicts);
  openModal('Review teaching pay','<p>Official → estimated. Matched checks reuse existing entries. Other month-end checks use the next month’s 1st slot. Same-name twice-monthly rules stop projecting after this calendar. Check for separate deposits under other names. Cash stays unchanged.</p>'+preview+
   '<p>Manual assignments needing review: '+conflicts.length+'</p>'+button('Apply calendar','apply-private','primary'),el=>{
   el.querySelector('button').onclick=()=>change(n=>{n.payCalendar=plan},{base:editBase,close:true});
  });
  });
 }));
}
function widgetDates(){
 const dates=(data.payCalendar?.items||[]).filter(x=>!data.received?.[x.key]&&!data.overrides?.[x.key]?.skipped).map(x=>x.estimate).sort();
 const payload=JSON.stringify({version:1,dates});
 openModal('Private widget dates','<p>Copy these estimates, then run your script and select Update. Repeat after edits or early confirmations.</p><textarea readonly rows="4" style="width:100%">'+esc(payload)+'</textarea>'+button('Copy dates','copy-dates'),v=>{
  v.querySelector('button').onclick=async()=>{try{await navigator.clipboard.writeText(payload);toast('Copied')}catch{v.querySelector('textarea').select();toast('Select Copy')}};
 });
}

// ---------- Backups, recovery and imports ----------
function exportBackup(){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.href=url;a.download='mccord-private-backup-'+today()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);writePref('backup',new Date().toISOString())}
async function readFile(input){const f=input?.files[0];if(!f)throw Error('Choose a file first.');if(f.size>1500000)throw Error('That file is too large.');return f.text()}
const facts=d=>row('Bills and schedules','',String(d.bills.length))+row('Pay schedules and deposits','',String(d.income.length))+row('Payments marked paid','',String(Object.values(d.paid||{}).filter(Boolean).length))+row('Deposits confirmed','',String(Object.values(d.received||{}).filter(Boolean).length))+row('Goals, debts and assets','',String([...(d.buckets||[]),...(d.debts||[]),...(d.assets||[])].length));
function reviewRestore(raw,label){
 const x=E.validBackup(raw);delete x.undo;
 openModal('Review before restoring','<p>'+esc(label)+'</p><h3>In this copy</h3>'+facts(x)+'<h3>In the app now</h3>'+facts(data)+'<p class="alert">This replaces the shared budget on both phones. A recovery copy of the current budget is saved on this device first, and you can undo right after.</p><button type="button" class="danger wide" id="restoreGo">Replace with this copy</button>',v=>v.querySelector('#restoreGo').onclick=async()=>{
  try{await L.saveCopy(who,JSON.parse(JSON.stringify(data)),'Before restoring')}catch(e){return toast('No recovery copy could be saved, so nothing was replaced. '+e.message,true)}
  change(n=>{const log=n.activity;for(const k of Object.keys(n))delete n[k];Object.assign(n,x);n.activity=log},{base:editBase,close:true,replace:true,label:'Restored a backup'});
 });
}
function restore(){openModal('Restore a backup file',form('<label>Backup file<input type="file" name="file" accept=".json,application/json" required></label>','Check this file'),v=>v.querySelector('form').onsubmit=async e=>{e.preventDefault();try{let raw;try{raw=JSON.parse(await readFile(v.querySelector('input')))}catch(x){throw x instanceof SyntaxError?Error('That file is not a readable backup.'):x}reviewRestore(raw,'From the file you chose')}catch(x){toast(x.message,true)}})}
async function copies(){
 const list=await L.listCopies(who);
 openModal('Recovery copies','<p class="muted">The app keeps up to 12 copies on this device: one a day, and one before every import or restore. They are removed when you sign out.</p>'+(list.map(x=>row(stamp(x.at),x.why,'','<button type="button" class="textbtn small" data-copy="'+esc(x.id)+'">Review</button>')).join('')||'<p>No copies yet.</p>')+button('Save a copy now','copy-now','primary'));
}
async function correctionsImport(){
 const C2=await import('./corrections.js');
 openModal('Private corrections',form('<p>Open the private corrections file you were given. Every change is shown first. Nothing is saved until you choose Apply.</p><label>Corrections file<input type="file" name="file" accept=".json,application/json"></label>'+more('Or paste it','<label>File contents<textarea name="raw" rows="5"></textarea></label>'),'Preview changes')+((data.corrections||[]).length?'<h3>Applied before</h3>'+data.corrections.map(x=>row(x.title,stamp(x.at)+' · '+x.count+' changes')).join(''):''),v=>v.querySelector('form').onsubmit=async e=>{
  e.preventDefault();try{
   const f=v.querySelector('input[type=file]'),text=v.querySelector('textarea').value.trim()||await readFile(f),p=C2.parseCorrections(text),at=new Date().toISOString(),ops=C2.planCorrections(data,p,uid,at),g=s=>ops.filter(o=>o.status===s);
   const item=o=>'<div class="fix"><label class="check-row"><input type="checkbox" data-op="'+o.id+'" '+(o.status==='change'?'checked':'')+'><span><strong>'+esc(o.title)+'</strong><small>'+esc(o.detail)+'</small></span></label>'+(o.pick?select('Choice','v'+o.id,o.pick,'','data-pick="'+o.id+'"'):'')+(o.needDay?(o.weekly?select('Weekday','d'+o.id,[['','Choose'],...weekdays.map((d,i)=>[i,d])],'','data-opday="'+o.id+'"'):field('Due day (1 to 31)','d'+o.id,'','number','min="1" max="31" step="1" data-opday="'+o.id+'"')):'')+'</div>';
   openModal(p.title,'<p>'+g('change').length+' ready, '+g('choose').length+' need a choice, '+g('same').length+' already correct.</p>'+(g('choose').length?'<h3>Needs your choice</h3>'+g('choose').map(item).join(''):'')+(g('change').length?'<h3>Ready to apply</h3>'+g('change').map(item).join(''):'')+(g('same').length?more('Already correct ('+g('same').length+')',g('same').map(o=>row(o.title,o.detail)).join('')):'')+'<div id="impact"></div><button type="button" class="alt wide" id="tryFix">See the effect</button><button type="button" class="primary wide" id="applyFix">Apply to '+(mode==='local'?'demo':'both phones')+'</button><p class="muted">A verified recovery copy is saved on this device first. You can undo afterward.</p>',v=>{
    v.querySelectorAll('[data-pick]').forEach(s=>s.onchange=()=>{v.querySelector('[data-op="'+s.dataset.pick+'"]').checked=!!s.value});
    const chosen=()=>Object.fromEntries(ops.map(o=>[o.id,{on:!!v.querySelector('[data-op="'+o.id+'"]')?.checked,value:v.querySelector('[data-pick="'+o.id+'"]')?.value||'',day:v.querySelector('[data-opday="'+o.id+'"]')?.value??''}]));
    v.querySelector('#tryFix').onclick=()=>{try{const n=C2.applyCorrections(data,p,ops,chosen(),at),m=currentMonth(),list=[m,shift(m,1),shift(m,2)];v.querySelector('#impact').innerHTML='<h3>Left before savings</h3>'+list.map(q=>row(monthName(q),'Was '+money(C(q).net),calc(q,n).net)).join('')+'<p class="muted">Paid history: '+C2.paidFacts(data).length+' records, all kept.</p>'}catch(x){toast(x.message,true)}};
    v.querySelector('#applyFix').onclick=async()=>{try{
     const picks=chosen(),next=C2.applyCorrections(data,p,ops,picks,at);if(same(next,{...data,corrections:next.corrections}))throw Error('Nothing is selected.');
     await L.saveCopy(who,JSON.parse(JSON.stringify(data)),'Before private corrections');
     change(n=>{for(const k of Object.keys(n))delete n[k];Object.assign(n,structuredClone(next))},{base:editBase,close:true,label:'Applied private corrections'});
    }catch(x){toast(x.message,true)}};
   });
  }catch(x){toast(x.message,true)}});
}
async function reviewFile(){
 const R=await import('./review.js');if(data.review)return openModal('December budget review','<p class="muted">This is the earlier review. For current numbers, use the cash forecast.</p>'+button('Open cash forecast','forecast','primary')+R.outlook(data,today()));
 openModal('Budget review file',form('<label>Review file<input type="file" name="file" accept=".json,application/json" required></label>','Preview changes'),v=>v.querySelector('form').onsubmit=async e=>{e.preventDefault();try{
  const next=R.reconcileBudget(data,JSON.parse(await readFile(v.querySelector('input'))));
  openModal('Review changes',R.outlook(next,today())+'<button type="button" class="primary wide" id="applyPlan">Apply to '+(mode==='local'?'demo':'household')+'</button>',v=>v.querySelector('#applyPlan').onclick=async()=>{try{await L.saveCopy(who,JSON.parse(JSON.stringify(data)),'Before budget review');change(n=>Object.assign(n,structuredClone(next)),{base:editBase,close:true,label:'Applied budget review'})}catch(x){toast(x.message,true)}});
 }catch(x){toast(x.message,true)}});
}
/* Bank file check: read in memory, matched, then forgotten. */
export function parseBank(text){
 const cells=l=>{const o=[];let s='',q=false;for(let i=0;i<l.length;i++){const c=l[i];if(c==='"'){if(q&&l[i+1]==='"'){s+='"';i++}else q=!q}else if(c===','&&!q){o.push(s.trim());s=''}else s+=c}o.push(s.trim());return o};
 const lines=text.replace(/^\ufeff/,'').split(/\r?\n/).filter(l=>l.trim()),head=cells(lines[0]||'').map(norm),find=(...w)=>head.findIndex(h=>w.some(x=>h===x||h.split(' ').includes(x))),di=find('date','posted'),ni=find('description','name','payee','merchant','memo'),ai=find('amount'),deb=find('debit','withdrawal'),cre=find('credit','deposit');
 if(di<0||ni<0||ai<0&&deb<0)throw Error('The file needs date, description and amount columns.');
 const val=s=>{const n=Number(String(s||'').replace(/[$,\s]/g,'').replace(/^\((.*)\)$/,'-$1'));return Number.isFinite(n)?n:0};
 return lines.slice(1,3001).map(l=>{const c=cells(l),d=c[di]||'',us=d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/),date=us?(us[3].length===2?'20'+us[3]:us[3])+'-'+us[1].padStart(2,'0')+'-'+us[2].padStart(2,'0'):d.slice(0,10);return {date,name:c[ni]||'',amount:ai>=0&&c[ai]?val(c[ai]):round(val(c[cre])-Math.abs(val(c[deb])))}}).filter(r=>validDate(r.date)&&r.amount);
}
function bankCheck(){
 openModal('Compare with the bank',form('<label>Bank CSV file<input type="file" name="file" accept=".csv,text/csv" required></label><p class="muted">Read on this device only. Nothing is uploaded or stored.</p>','Compare'),v=>v.querySelector('form').onsubmit=async e=>{e.preventDefault();try{
  const rows=parseBank(await readFile(v.querySelector('input')));if(!rows.length)throw Error('No transactions found in that file.');
  const ms=[...new Set(rows.flatMap(r=>[shift(r.date.slice(0,7),-1),r.date.slice(0,7),shift(r.date.slice(0,7),1)]))],bills=ms.flatMap(m=>C(m).bills),used=new Set(),match=[],known=[],rest=[];
  for(const r of rows.filter(r=>r.amount<0)){
   const near=bills.filter(b=>!used.has(b.key)&&E.cents(b.amount)===E.cents(-r.amount)&&Math.abs(dayDiff(b.date,r.date))<=5).sort((a,b)=>Math.abs(dayDiff(a.date,r.date))-Math.abs(dayDiff(b.date,r.date)))[0];
   if(!near)rest.push(r);else{used.add(near.key);(data.paid?.[near.key]?known:match).push([r,near])}
  }
  openModal('Bank comparison','<p>'+known.length+' already recorded · '+match.length+' look like planned bills · '+rest.length+' not in the app</p>'+(match.length?'<h3>Mark these paid?</h3>'+match.map(([r,b],i)=>'<label class="check-row"><input type="checkbox" data-bank="'+i+'"><span><strong>'+esc(b.name)+' · '+money(b.amount)+'</strong><small>Bank: '+esc(r.name)+', '+dateName(r.date)+'</small></span></label>').join('')+'<button type="button" class="primary wide" id="bankGo">Mark selected paid</button>':'')+(rest.length?more('Not in the app ('+rest.length+')',rest.map(r=>row(r.name,dateName(r.date),r.amount)).join('')):'')+more('Deposits in the file',rows.filter(r=>r.amount>0).map(r=>row(r.name,dateName(r.date)+' · confirm paychecks from Home',r.amount)).join('')||'<p>None.</p>'),v=>{const go=v.querySelector('#bankGo');if(go)go.onclick=()=>{const pick=[...v.querySelectorAll('[data-bank]:checked')].map(x=>match[x.dataset.bank]);if(!pick.length)return toast('Select at least one.',true);change(n=>{for(const [r,b] of pick){n.paid[b.key]=true;(n.payments??={})[b.key]={...record(b.name,b.amount,r.date),inBalance:true}}},{base:editBase,close:true,label:'Marked '+pick.length+' bills paid from a bank file'})}});
 }catch(x){toast(x.message,true)}});
}

// ---------- 2027 private forecast (existing feature) ----------
let scenarioMode='balanced';
function scenarioImport(){openModal('Import private forecast',form('<p>Paste your scenario. It is saved separately and does not change bills, income or cash.</p><label>Private scenario<textarea name="raw" required rows="7"></textarea></label>','Preview'),v=>formBind(v,x=>{const p=E.validateScenario(JSON.parse(x.raw)),rows=E.scenarioRows(p,'lifestyle');openModal('Review forecast','<p>12 months. June balance: '+money(rows[5].balance)+' · Before October refund: '+money(add(rows[9].before,rows[9].net))+'</p>'+button('Save private forecast','scenario-save','primary'),el=>{el.querySelector('button').onclick=()=>change(n=>{n.privateScenario=p},{base:editBase,close:true,label:'Saved 2027 forecast'})})}))}
function scenarioPanel(){
 const p=data.privateScenario;if(!p)return '<section>'+title('2027 freedom planner')+'<p>Import a private 12-month forecast to compare lifestyle and essentials.</p>'+button('Import private forecast','scenario-import','primary')+'</section>';
 const rows=E.scenarioRows(p,scenarioMode),r=rows.find(x=>x.month===selected)||rows[0],other=E.scenarioRows(p,scenarioMode==='essentials'?'lifestyle':'essentials');
 return '<section>'+title('2027 freedom planner',button('Replace','scenario-import'))+seg([['lifestyle','Lifestyle'],['balanced','Operation 30'],['essentials','Essentials']],scenarioMode,'scenario')+'<div class="grid">'+tile('June savings',rows[5].balance)+tile('September savings',rows[8].balance)+tile('Before refund, late Oct',add(rows[9].before,rows[9].net))+tile('December savings',rows[11].balance)+'</div><p class="muted">Other mode before refund: '+money(add(other[9].before,other[9].net))+'. This comes from the imported plan, not your bank balance or current bills. For live numbers use the cash forecast.</p>'+button(data.flexSavings?'Use fixed savings goals':'Use this plan’s savings goals','scenario-goals')+'</section><section>'+title('Monthly forecast')+rows.map(x=>row(monthName(x.month),'Income '+money(x.inc)+' · bills '+money(x.out)+(x.month==='2027-10'?' · refund '+money(p.refund):''),x.balance)).join('')+'</section><section>'+title('Weekly envelopes · '+monthName(r.month))+E.scenarioWeeks(r).map(w=>row(dateName(dayOf(r.month,w.start))+' to '+w.end,'Deposits '+money(w.income)+' · reserve '+money(w.budget),w.net)).join('')+'</section><section>'+title('Monthly expense detail')+r.bills.map(b=>row(b.name,'',b.amount)).join('')+'</section>';
}

// ---------- Actions ----------
const go=(t,s)=>{tab=t;entering=true;if(s)screen=s;closeModal();render();toTop()};
const actions={
 flow:()=>setTab('Flow'),calendar:()=>setTab('Calendar'),bills:()=>{budgetView='bills';setTab('Budget')},budget:()=>{budgetView='bills';setTab('Budget')},'budget-week':()=>{budgetView='week';setTab('Budget')},'os-paydays':()=>{budgetView='pay';setTab('Budget')},
 goals:()=>{goalView='savings';setTab('Goals')},debts:()=>{goalView='debts';setTab('Goals')},installments:()=>{goalView='inst';setTab('Goals')},'clear-day':()=>{selectedDay=null;render()},
 more:()=>go('More','menu'),'scenario-open':()=>go('More','scenario'),'new-bill':()=>ruleEditor('bills'),'new-income':()=>ruleEditor('income'),'new-installment':newInstallment,
 'new-entry':()=>openModal('Add','<div class="menu"><button type="button" data-action="os-expense">Expense I paid <span>›</span></button><button type="button" data-action="new-bill">Bill <span>›</span></button><button type="button" data-action="new-income">Payday <span>›</span></button><button type="button" data-action="new-installment">Installment plan <span>›</span></button></div>'),
 'manage-bills':()=>manage('bills'),'manage-income':()=>manage('income'),'edit-settings':settings,goal:goalEditor,people:peopleEditor,'import-month':monthImport,restore,export:exportBackup,signout:()=>{if(mode!=='shared'||confirm('Sign out on this device? Your shared records stay safe.'))logout()},copies,bank:bankCheck,corrections:correctionsImport,'review-file':reviewFile,
 'copy-now':async()=>{try{await L.saveCopy(who,JSON.parse(JSON.stringify(data)),'Saved by you');copies()}catch(e){toast(e.message,true)}},
 'link-pay':importSchedule,'export-widget-dates':()=>data.payCalendar&&widgetDates(),'os-cash':updateCash,'os-expense':quickExpense,'os-pay':()=>confirmPay(),
 'os-overdue':()=>openModal('Past due or not marked paid',E.arrears(data,today()).map(r=>line(r)).join('')||'<p>Nothing is past due.</p>'),
 'os-purchase':()=>openModal('Can we afford it?',form(field('Price ($)','amount','','number','min="0.01" step="0.01" required inputmode="decimal"')+field('When','date',today(),'date','required min="'+today()+'" max="'+addDays(today(),180)+'"'),'Check')+'<div id="purchaseResult" role="status"></div>',v=>formBind(v,x=>{
  const s=E.safeToSpend(data,today()),price=round(Number(x.amount)),box=v.querySelector('#purchaseResult');if(!s.cash.known)throw Error('Enter your cash balance first.');if(!(price>0)||!validDate(x.date)||x.date<today())throw Error('Check the price and date.');
  const end=addDays(x.date,45),o={opening:s.cash.amount,extra:[{name:'This purchase',amount:price,date:x.date}]},f=E.forecast(data,today(),end,o),fs=E.forecast(data,today(),end,{...o,savings:'end'}),low=f.rows.filter(r=>r.date>=x.date).reduce((a,b)=>b.low<a.low?b:a),room=add(low.low,-s.cushion),lowS=fs.lowest.low,why=E.causes(f,low).filter(q=>q.name!=='This purchase').slice(0,3).map(q=>q.name).join(', ');
  box.innerHTML='<div class="note '+(room<0?'urgent':lowS<0?'watch':'good')+'"><strong>'+(room<0?'Not yet':lowS<0?'Yes, but it cuts into savings':'Yes')+'</strong><p>'+(room<0?'It would leave you '+money(-room)+' short of what is needed by '+dateName(low.date)+(why?' for '+esc(why):'')+'.':'The lowest balance in the 45 days after it would be '+money(low.low)+' on '+dateName(low.date)+(s.cushion?', above your '+money(s.cushion)+' cushion':'')+'.'+(lowS<0?' There would not be enough to also move the full savings target.':''))+'</p></div>'+balanceChart(f,'Balance with this purchase')+(s.cash.stale?'<p class="muted">Based on a balance from '+dateName(s.cash.date)+'.</p>':'');
 })),
 'os-week':()=>{const now=today(),end=addDays(now,7),f=E.forecast(data,now,end,{opening:E.cashNow(data,now).amount}),bills=E.arrears(data,now).concat([...C(now.slice(0,7)).bills,...(end.slice(0,7)>now.slice(0,7)?C(end.slice(0,7)).bills:[])].filter(r=>r.date>=now&&r.date<=end&&!data.paid?.[r.key]));openModal('Weekly money review','<h3>1. Is the balance right?</h3>'+button('Update balance','os-cash')+'<h3>2. Did pay arrive?</h3>'+(f.late.length?f.late.map(r=>line(r,'income')).join(''):'<p class="muted">No pay is waiting to be confirmed.</p>')+'<h3>3. Bills through '+dateName(end)+' · '+money(sum(bills,E.netAmount))+'</h3>'+(bills.map(r=>line(r)).join('')||'<p class="muted">None.</p>')+'<h3>4. How the week ends</h3>'+row('Paychecks expected','',f.income)+row('Lowest balance',dateName(f.lowest.date),f.lowest.low)+row('Balance on '+dateName(end),'',f.closing)+'<h3>5. Anything to discuss?</h3>'+(E.insights(data,now).filter(x=>x.level==='urgent'||x.level==='watch').slice(0,4).map(noteCard).join('')||'<p class="muted">Nothing urgent.</p>'))},
 'os-history':()=>openModal('Activity and undo','<p class="muted">Recent changes from either phone. Undo reverses only the latest one.</p>'+(data.undo?button('Undo latest change','os-undo','danger'):'')+(data.activity||[]).slice().reverse().map(a=>row(a.label,a.actor+' · '+stamp(a.at))).join('')),
 'os-undo':()=>{if(confirm('Undo the latest change on both phones?'))undo()},'os-undo-now':()=>{$('toast').className='';undo()},
 'update-now':()=>{if($('modal').open)return toast('Finish or close this form first.',true);U.applyUpdate()},'update-later':()=>{$('update').hidden=true},
 'update-check':async()=>{const n=$('updateNote');n.textContent='Checking…';const m=await U.checkNow();if(U.state.waiting)render();const el=$('updateNote');if(el)el.textContent=m},
 'scenario-import':scenarioImport,'scenario-goals':()=>data.privateScenario?change(n=>{n.flexSavings=!n.flexSavings},{label:'Changed savings goal source'}):toast('Import your private forecast first.',true)
};
function route(s){if(actions[s])return actions[s]();if(s.startsWith('add-'))return wealthEditor(s.slice(4));if(['forecast','lab','career','grocery','reports','checks','freedom','alerts','settings'].includes(s))return go('More',s)}
document.addEventListener('click',async e=>{
 const b=e.target.closest('button');if(!b||b.disabled)return;const x=b.dataset;
 if(x.tab)setTab(x.tab);else if(x.flow){flowId=x.flow;flowGroup='';pouring=true;render()}else if(x.flowmode){flowMode=x.flowmode;flowId=flowGroup='';pouring=true;render()}
 else if(x.group){flowGroup=flowGroup===x.group?'':x.group;const r=$('view').querySelector('.river');r.dataset.open=flowGroup;r.classList.toggle('focus',!!flowGroup);r.querySelectorAll('.ribbon,.cap').forEach(p=>p.classList.toggle('dim',!!flowGroup&&p.dataset.group!==flowGroup));r.querySelectorAll('.branch').forEach(q=>q.setAttribute('aria-expanded',q.dataset.group===flowGroup));$('flowItems').innerHTML=flowItems(flowView);if(flowGroup)$('flowItems').scrollIntoView({block:'nearest',behavior:V.calm()?'auto':'smooth'})}
 else if(x.action)route(x.action);else if(x.day){selectedDay=selectedDay===Number(x.day)?null:Number(x.day);render()}
 else if(x.filter){billFilter=x.filter;render()}else if(x.budget){budgetView=x.budget;render()}else if(x.goal){goalView=x.goal;render()}else if(x.range){P.view.range=x.range;render()}else if(x.period){P.view.period=x.period;render()}else if(x.scenario){scenarioMode=x.scenario;render()}
 else if(x.preset){P.setPreset(data,today(),x.preset);render();if(x.preset==='job'&&!num(P.view.lab.job))toast('Enter the new job’s take-home pay below.')}
 else if(x.month){budgetView='bills';selected=x.month;setTab('Budget')}else if(x.paid){const inModal=$('modal').open;if(await togglePaid(x.paid)&&inModal){const on=!!data.paid?.[x.paid];b.setAttribute('aria-pressed',on);b.textContent=on?'✓':'';b.closest('.line').classList.toggle('paid',on)}}
 else if(x.occ){const [k,...id]=x.occ.split('|');occurrenceEditor(k,id.join('|'))}else if(x.rule){const [k,id]=x.rule.split('|');ruleEditor(k,data[k].find(r=>r.id===id))}
 else if(x.assign)assignment(x.assign);else if(x.wealth){const [k,i]=x.wealth.split('|');wealthEditor(k,Number(i))}else if(x.contribute)contribute(Number(x.contribute))
 else if(x.billmenu)billMenu(x.billmenu);else if(x.paythis)payDetails(x.paythis,false);else if(x.partial)payDetails(x.partial,true);else if(x.flex)flexEditor(x.flex)
 else if(x.paymenu)openModal('Payday','<div class="menu"><button type="button" data-confirmpay="'+esc(x.paymenu)+'">It arrived <span>›</span></button><button type="button" data-occ="income|'+esc(x.paymenu)+'">Edit this one <span>›</span></button></div>');else if(x.confirmpay)confirmPay(x.confirmpay)
 else if(x.copy){const c=await L.readCopy(x.copy);if(!c)return toast('That copy is no longer available.',true);try{reviewRestore(structuredClone(c.data),'Copy from '+stamp(c.at)+' · '+c.why)}catch(err){toast(err.message,true)}}
 else if(x.watch){if(confirm('Mark this as confirmed and remove the reminder?'))change(n=>{n.watch=n.watch.filter(w=>w.id!==x.watch)},{rebase:true,label:'Confirmed a reminder'})}
});
document.addEventListener('submit',e=>{if(e.target.classList.contains('inline')){e.preventDefault();if(e.target.id==='traceForm'){P.view.trace=readForm(e.target).trace;document.activeElement?.blur();render()}}});
document.addEventListener('input',e=>{if(e.target.id==='find'){search=e.target.value;$('findResults').innerHTML=findResults()}});
document.addEventListener('change',e=>{
 const t=e.target,x=t.dataset,v=t.type==='checkbox'?t.checked:t.value;
 if(x.cal){if(x.cal==='kind')calKind=v;else calOwner=v;t.blur();render()}
 else if(x.view){P.view[x.view]=v;t.blur();render()}
 else if(x.lab){P.view.lab[x.lab]=v;P.view.lab.preset='custom';$('labResult').innerHTML=P.labResult(data,today());document.querySelectorAll('[data-preset]').forEach(b=>{const on=b.dataset.preset==='custom';b.classList.toggle('active',on);b.setAttribute('aria-pressed',on)})}
 else if(x.career){P.view.career[x.career]=v;$('careerResult').innerHTML=P.careerResult(data,today())}
 else if(x.grocery){P.view.grocery[x.grocery]=v;$('groceryResult').innerHTML=P.groceryResult(today())}
 else if(t.id==='extraDebt'){$('payoffResult').innerHTML=P.debtsPlan(data,today(),Math.max(0,num(v)))}
});
bindCharts();

// ---------- Sign-in and sync ----------
function signedOut(msg){connected=false;offlineAt=null;mode='';publish(blank());who='demo';if($('modal').open)closeModal();$('view').innerHTML='';$('app').hidden=true;$('login').hidden=false;status(msg)}
async function logout(){const w=who,was=mode;unsubscribe?.();unsubscribe=null;signedOut('Signed out');if(was==='shared'){await L.forget(w);try{if(auth)await sdk.signOut(auth)}catch(e){status(e.message,true)}}}
/* Every signed-in update comes from the server. A device copy is shown only until then, and only for reading. */
function connectUser(user){
 unsubscribe?.();unsubscribe=null;
 if(!user){if(mode!=='local')signedOut('Sign in');return}
 if(mode==='local')return;
 mode='shared';who=user.uid;connected=false;status('Connecting…');$('login').hidden=true;const mine=who;
 L.readLast(who).then(c=>{if(!connected&&mode==='shared'&&who===mine&&c?.data){publish(c.data);offlineAt=c.at;status('Saved copy');start()}});
 unsubscribe=sdk.onSnapshot(sdk.doc(db,'households','mccord'),{includeMetadataChanges:true},s=>{
  if(s.metadata.fromCache){if(connected){connected=false;offlineAt=new Date().toISOString();status('Offline');softRender()}return}
  const d=s.exists()?s.data():blank(),fresh=!connected||!same(d,data);connected=true;offlineAt=null;status('● Shared');
  if(!fresh)return;publish(d);start();
  if(s.exists()){const copy=JSON.parse(JSON.stringify(d));L.saveLast(mine,copy);L.dailyCopy(mine,copy,today())}
 },e=>{connected=false;unsubscribe=null;if(e.code==='permission-denied'){L.forget(mine);signedOut('Access blocked');toast('This account cannot open the household budget.',true)}else{offlineAt=offlineAt||new Date().toISOString();status('Connection lost',true);softRender()}});
}
let initPromise;
async function init(){
 if(!firebaseConfig)throw Error('Firebase is not configured.');
 return initPromise||=(async()=>{
  const [a,b,c]=await Promise.all([import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),import('https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js'),import('https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js')]);
  sdk={...b,...c};const app=a.initializeApp(firebaseConfig);
  // Same saved sign-in locations as before, without loading the unused pop-up sign-in code.
  auth=b.initializeAuth(app,{persistence:[b.indexedDBLocalPersistence,b.browserLocalPersistence,b.browserSessionPersistence]});db=c.getFirestore(app);
  b.onAuthStateChanged(auth,connectUser);
 })().catch(e=>{initPromise=null;throw e});
}
$('loginForm').onsubmit=async e=>{e.preventDefault();$('signin').disabled=true;status('Signing in…');try{mode='';await init();await sdk.signInWithEmailAndPassword(auth,$('email').value.trim(),$('password').value);$('password').value=''}catch(err){status('Sign-in failed',true);toast(/invalid-credential|wrong-password|user-not-found|invalid-email/.test(err.code||'')?'The email or password is not right.':/too-many/.test(err.code||'')?'Too many tries. Wait a few minutes.':/network|fetch|import/i.test(err.message)?'No connection. Try again when you are online.':err.message,true)}finally{$('signin').disabled=false}};
$('demo').onclick=()=>{unsubscribe?.();unsubscribe=null;mode='local';who='demo';connected=false;offlineAt=null;try{publish({...blank(),...JSON.parse(localStorage.getItem('mccord-demo')||'null')})}catch{publish(blank())}status('Local demo');start()};
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&mode){if(lastSeenDay!==today()){if(selected===lastSeenDay.slice(0,7))selected=currentMonth();lastSeenDay=today();softRender()}if(mode==='shared'&&!unsubscribe&&auth?.currentUser)connectUser(auth.currentUser)}});
window.addEventListener('online',()=>{if(!initPromise)init().catch(()=>{});else if(mode==='shared'&&!unsubscribe&&auth?.currentUser)connectUser(auth.currentUser)});
init().catch(()=>status(navigator.onLine===false?'Offline':'Sign in to connect',true));
U.startUpdates(VERSION,{busy:editing,onChange:()=>{banner();if(mode&&tab==='More'&&screen==='settings')softRender()}});
window.mccordReady=true;$('repair')?.remove();
