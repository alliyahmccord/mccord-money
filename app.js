import {firebaseConfig} from './config.js';
import * as U from './updates.js';
const VERSION='5.0.1';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>Number(n||0).toLocaleString('en-US',{style:'currency',currency:'USD'});
const num=n=>Number(n)||0;
const round=n=>Math.round((n+Number.EPSILON)*100)/100;
const uid=()=>crypto.randomUUID();
const fmtMonth=(y,m)=>y+'-'+String(m).padStart(2,'0');
const currentMonth=()=>{let d=new Date();return fmtMonth(d.getFullYear(),d.getMonth()+1)};
const today=()=>{let d=new Date();return currentMonth()+'-'+String(d.getDate()).padStart(2,'0')};
const shift=(m,k)=>{let [y,n]=m.split('-').map(Number),d=new Date(y,n-1+k,1);return fmtMonth(d.getFullYear(),d.getMonth()+1)};
const days=m=>{let [y,n]=m.split('-').map(Number);return new Date(y,n,0).getDate()};
const weekday=(m,d)=>new Date(m+'-'+String(d).padStart(2,'0')+'T12:00:00').getDay();
const monthName=m=>new Date(m+'-01T12:00:00').toLocaleDateString('en-US',{month:'long',year:'numeric'});
const dateName=d=>new Date(d+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric'});
const blank=()=>({bills:[],income:[],paid:{},goal:0,opening:0,refund:0,refundMonth:'',car:0,carMonth:'',exit:''});
let data=blank(), mode='', tab='Home', auth, db, sdk, unsubscribe, busy=false, selectedDay=null, billFilter='all', more='menu', toastTimer, editBase=null, connected=false;
let selected=currentMonth();
const categories=['Housing','Transportation','Childcare','Utilities','Debt','Groceries','Lifestyle','Health','Other'];
function category(r){if(r.cat)return r.cat;let n=r.name.toLowerCase();return /mortgage|rent/.test(n)?'Housing':/car|vehicle|gas|fuel/.test(n)?'Transportation':/daycare|childcare/.test(n)?'Childcare':/internet|utility|water|phone|electric|energy/.test(n)?'Utilities':/bankruptcy|loan|debt|credit/.test(n)?'Debt':/grocery|groceries/.test(n)?'Groceries':/gym|health|medical/.test(n)?'Health':/personal|eating|restaurant|entertainment/.test(n)?'Lifestyle':'Other'}
function active(r,m){return (!r.start||m>=r.start)&&(!r.end||m<=r.end)}
function dates(r,m){if(!active(r,m))return [];if(r.freq==='weekly')return Array.from({length:days(m)},(_,i)=>i+1).filter(d=>weekday(m,d)===num(r.day));if(r.freq==='twice')return [1,15];if(r.freq==='once'&&m!==r.start)return [];return [Math.min(days(m),Math.max(1,num(r.day)||1))]}
function entries(rows,m,d=data){return (rows||[]).flatMap(r=>dates(r,m).map(day=>{let date=m+'-'+String(day).padStart(2,'0'),key=r.id+'-'+m+'-'+day,o=d.overrides?.[key]||{};return {...r,cat:category(r),date,key,...o}})).filter(r=>!r.skipped).sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name))}
const sum=rows=>round(rows.reduce((s,r)=>s+num(r.amount),0));
const goalFor=(m,d=data)=>{if(d.flexSavings===true&&m>='2027-01'){let p=d.privateScenario;if(p&&m<='2027-06'){let r=scenarioRows(p,'balanced').find(x=>x.month===m);return Math.max(0,r?.net||0)}return 0}return d.monthGoals?.[m]??num(d.goal);};
const projectionStart=()=>data.openingMonth||[...data.bills,...data.income].filter(r=>r.freq!=='once'&&validMonth(r.start)).map(r=>r.start).sort()[0]||currentMonth();
function calc(m,d=data){let bills=entries(d.bills,m,d),income=incomeRows(m,d);let inc=sum(income),out=sum(bills),paid=sum(bills.filter(r=>d.paid?.[r.key]));return {confirmed:sum(income.filter(r=>r.confirmed)),pending:sum(income.filter(r=>!r.confirmed)),bills,income,inc,out,paid,goal:goalFor(m,d),net:round(inc-out)}}
function canonical(v){if(Array.isArray(v))return v.map(canonical);if(v!==null&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));return v}
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
function toast(s,error=false){if(error&&$('modal').open){let msg=$('modalError');if(!msg){msg=document.createElement('p');msg.id='modalError';msg.className='alert';msg.setAttribute('role','alert');$('modalBody').prepend(msg)}msg.textContent=s;msg.scrollIntoView({block:'nearest'})}$('toast').textContent=s;$('toast').className='show'+(error?' error':'');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').className='',error?6500:3000)}
function status(s,error=false){$('status').textContent=s;$('status').className=error?'error':connected?'connected':''}
function openModal(title,html,bind){editBase=structuredClone(data);$('modalTitle').textContent=title;$('modalBody').innerHTML=html;if(!$('modal').open)$('modal').showModal();bind?.($('modalBody'))}
function closeModal(){if($('modal').open)$('modal').close();editBase=null}
$('closeModal').onclick=closeModal;
async function change(mutator,{base=null,close=false,undoing=false}={}){
 if(mode==='shared'){toast('Recovery mode: shared records are read-only until the repaired app is available.',true);return false;}
 if(busy||!mode||mode==='shared'&&!connected){toast('Please wait for the shared connection.',true);return false}
 busy=true;
 try{
  if(base&&!same(base,data))throw Error('Your partner updated the budget. Close and reopen this form to avoid overwriting changes.');
  const expected=structuredClone(data),next=structuredClone(data);mutator(next);
  const prior=structuredClone(expected);delete prior.undo;delete prior.activity;
  if(!undoing){next.undo=prior;}else{delete next.undo;}
  next.activity=[...(expected.activity||[]),{actor:mode==='local'?'Demo':(auth?.currentUser?.email||'Household member'),at:new Date().toISOString(),label:undoing?'Undo':'Budget updated'}].slice(-30);
  if(JSON.stringify(next).length>400000){delete next.undo;}

  if(mode==='local')localStorage.setItem('mccord-demo',JSON.stringify(next));
  else {await sdk.runTransaction(db,async t=>{let ref=sdk.doc(db,'households','mccord'),snap=await t.get(ref),current=snap.exists()?snap.data():blank();if(!same(current,expected))throw Error('Another update arrived. Please reopen the form and try again.');t.set(ref,next)});}
  if(mode==='local'||same(data,expected)||same(data,next))data=next;if(close)closeModal();render();toast('Saved');return true;
 }catch(e){toast(e.message||'Unable to save',true);return false}finally{busy=false}
}
function start(){ $('login').hidden=true;$('app').hidden=false;render()}
const icons={Home:'<path d="M3 11 12 3l9 8v10h-6v-6H9v6H3z"/>',Calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v5M17 3v5M3 10h18"/>',Bills:'<path d="M5 3h14v18l-4-2-3 2-3-2-4 2zM8 8h8M8 12h8M8 16h4"/>',Paychecks:'<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>',Goals:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',More:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'};
function nav(){ $('nav').innerHTML=Object.keys(icons).map(t=>'<button type="button" data-tab="'+t+'" class="'+(tab===t?'active':'')+'" '+(tab===t?'aria-current="page"':'')+'><svg viewBox="0 0 24 24" aria-hidden="true">'+icons[t]+'</svg>'+({Paychecks:'Paydays'}[t]||t)+'</button>').join('')}
function setTab(t){tab=t;if(t==='More')more='menu';render();window.scrollTo({top:0,behavior:'instant'})}
function setMonth(m){if(!/^\d{4}-\d{2}$/.test(m)||m<'1900-01'||m>'2199-12')return;selected=m;selectedDay=null;render()}
$('prev').onclick=()=>setMonth(shift(selected,-1));$('next').onclick=()=>setMonth(shift(selected,1));$('today').onclick=()=>setMonth(currentMonth());$('month').onchange=e=>setMonth(e.target.value);
$('monthTitle').onclick=()=>{try{$('month').showPicker()}catch{}};
function bar(v,max,color=''){return '<div class="bar" role="img" aria-label="'+esc(money(v)+' of '+money(max))+'"><i style="width:'+Math.min(100,Math.max(0,max>0?v/max*100:0))+'%;'+(color?'background:'+color:'')+'"></i></div>'}
function tile(label,value,style=''){return '<div class="tile '+style+'"><small>'+esc(label)+'</small><strong class="'+(typeof value==='number'&&value<0?'negative':'')+'">'+(typeof value==='number'?money(value):esc(value))+'</strong></div>'}
function line(r,kind='bills',opts={}){let paid=kind==='bills'&&!!data.paid?.[r.key];return '<div class="line '+(paid?'paid':'')+'">'+(kind==='bills'?'<button class="check" aria-label="'+(paid?'Unmark paid':'Mark paid')+' '+esc(r.name)+'" aria-pressed="'+paid+'" data-paid="'+esc(r.key)+'">'+(paid?'✓':'○')+'</button>':'<span class="badge">IN</span>')+'<div class="grow"><div class="name">'+esc(r.name)+'</div><small>'+dateName(r.date)+(kind==='bills'?' · '+esc(r.cat):r.confirmed?' · Received'+(r.actual?'':' (date unknown)'):' · Estimated')+'</small></div><div class="amt '+(kind==='income'?'positive':'')+'">'+(kind==='income'?'+':'')+money(r.amount)+'</div>'+(opts.noEdit||r.confirmed?'':'<button class="textbtn small" aria-label="Edit '+esc(r.name)+'" data-occ="'+kind+'|'+esc(r.key)+'">Edit</button>')+'</div>'}
const title=(s,button='')=>'<div class="section-title"><h2>'+s+'</h2>'+button+'</div>';
const button=(s,a,cls='alt')=>'<button class="'+cls+' small" data-action="'+a+'">'+s+'</button>';
function noPlan(c){return c.bills.length||c.income.length?'':'<div class="empty"><h3>No entries for '+monthName(selected)+'</h3><p>Import a one-time plan or add individual bills and paydays. Existing months will not be replaced.</p>'+button('Add month plan','import-month','primary')+'</div>'}
function renderHome(c){
 let cats=Object.entries(c.bills.reduce((a,r)=>(a[r.cat]=(a[r.cat]||0)+num(r.amount),a),{})).sort((a,b)=>b[1]-a[1]);
 return '<div class="hero"><small>Projected after bills & savings goal</small><div class="big '+(c.net-c.goal<0?'negative':'')+'">'+money(c.net-c.goal)+'</div><p>Planned cash flow · '+monthName(selected)+'</p><div class="grid"><div class="mini"><small>Income</small><strong>'+money(c.inc)+'</strong></div><div class="mini"><small>Planned expenses</small><strong>'+money(c.out)+'</strong></div></div></div>'+
 noPlan(c)+'<div class="grid">'+tile('Savings goal',c.goal,'sage')+tile('Unpaid bills',c.out-c.paid,'clay')+'</div>'+
 '<section>'+title('Payment progress',button('All bills','bills'))+'<div class="row spread"><strong>'+money(c.paid)+' paid</strong><small>'+money(c.out-c.paid)+' remaining</small></div>'+bar(c.paid,c.out)+'<small>'+c.bills.filter(r=>data.paid?.[r.key]).length+' of '+c.bills.length+' payments marked paid</small></section>'+
 '<section>'+title('Next up',button('Calendar','calendar'))+(c.bills.filter(r=>!data.paid?.[r.key]).slice(0,5).map(r=>line(r)).join('')||'<p class="muted">No unpaid entries in this month.</p>')+'</section>'+
 '<section>'+title('Where money goes')+(cats.map(([k,v],i)=>'<div class="chart-row"><div class="row spread"><span>'+esc(k)+'</span><strong>'+money(v)+'</strong></div>'+bar(v,c.out,['#779671','#bd876a','#b6a17c','#8ca29a'][i%4])+'</div>').join('')||'<p class="muted">Add bills to see your spending breakdown.</p>')+'</section>'+
 '<section>'+title('Your next chapter',button('Freedom plan','freedom'))+'<p class="muted">Your goals, career transition and projected savings.</p></section>';
}
function renderCalendar(c){let date=selected+'-'+String(selectedDay||1).padStart(2,'0'),filtered=selectedDay?[...c.bills.map(r=>[r,'bills']),...c.income.map(r=>[r,'income'])].filter(([r])=>r.date===date):[...c.bills.map(r=>[r,'bills']),...c.income.map(r=>[r,'income'])];return '<section>'+title('Calendar',button('Add entry','new-entry'))+'<div class="row wrap"><small><span class="dot" style="display:inline-block"></span> Payday</small><small><span class="dot out" style="display:inline-block"></span> Bill</small></div><div class="cal-grid" style="margin-top:12px">'+['S','M','T','W','T','F','S'].map(d=>'<div class="weekday">'+d+'</div>').join('')+'<span></span>'.repeat(weekday(selected,1))+Array.from({length:days(selected)},(_,i)=>i+1).map(d=>{let dt=selected+'-'+String(d).padStart(2,'0'),b=c.bills.some(r=>r.date===dt),p=c.income.some(r=>r.date===dt);return '<button data-day="'+d+'" class="'+(selectedDay===d?'selected ':'')+(dt===today()?'today':'')+'" aria-label="'+dateName(dt)+(b?', bills':'')+(p?', payday':'')+'">'+d+'<span class="dots">'+(p?'<i class="dot"></i>':'')+(b?'<i class="dot out"></i>':'')+'</span></button>'}).join('')+'</div></section><section>'+title(selectedDay?dateName(date):'Monthly agenda',selectedDay?button('All days','clear-day'):'')+(filtered.sort((a,b)=>a[0].date.localeCompare(b[0].date)||b[1].localeCompare(a[1])).map(([r,k])=>line(r,k)).join('')||'<p class="muted">Nothing scheduled.</p>')+'</section>'+noPlan(c)}
function renderBills(c){let list=c.bills.filter(r=>billFilter==='all'||(billFilter==='paid'?data.paid?.[r.key]:!data.paid?.[r.key]));return '<div class="grid">'+tile('Planned bills',c.out)+tile('Unpaid',c.out-c.paid,'clay')+'</div><section>'+title('Bills',button('+ New bill','new-bill','primary'))+'<div class="tabs">'+['all','unpaid','paid'].map(x=>'<button data-filter="'+x+'" class="'+(billFilter===x?'active':'')+'">'+x[0].toUpperCase()+x.slice(1)+'</button>').join('')+'</div>'+(list.map(r=>line(r)).join('')||'<p class="muted">No matching bills.</p>')+'</section><section>'+title('Recurring schedule',button('Manage','manage-bills'))+'<p class="muted">Active rules populate future months automatically. Edit a single payment without changing the schedule.</p></section>'+noPlan(c)}
function allocations(c){let groups=[...new Set(c.income.map(r=>r.date))].map(date=>({date,checks:c.income.filter(r=>r.date===date),bills:[]}));let prior=[],conflicts=[];for(let b of c.bills){let custom=data.assignments?.[b.key];let g=custom?groups.find(g=>g.date===custom&&g.date<=b.date):null;if(custom&&!g)conflicts.push(b);if(!g)g=groups.filter(g=>g.date<=b.date).at(-1);(g?g.bills:prior).push(b)}return {groups,prior,conflicts}}
function renderPay(c){let {groups,prior,conflicts}=allocations(c);
 return '<section>'+title('Teaching pay',data.payCalendar?button('Export widget dates','export-widget-dates'):button('Link schedule','link-pay'))+
 (data.payCalendar?'<p>Estimates may change. The first estimate is a holiday prediction. Confirm only after receipt.</p>':'<p>Link your private calendar from Scriptable to replace the recurring teaching dates.</p>')+
 button('Confirm payday','os-pay')+'</section><div class="grid">'+tile('Confirmed',c.confirmed,'sage')+tile('Unconfirmed',c.pending)+'</div>'+ '<div class="grid">'+tile('Total plan',c.inc,'sage')+tile('Projected after bills',c.net)+'</div><section>'+title('Paydays',button('+ Add pay','new-income','primary'))+(c.income.map(r=>line(r,'income')+(r.official?'<small>Official '+dateName(r.official)+' · Est. '+dateName(r.estimated)+(r.actual?' · Actual '+dateName(r.actual):'')+'</small>':'')).join('')||'<p class="muted">No paydays entered.</p>')+'</section><section>'+title('Paycheck plan',button('Manage schedules','manage-income'))+'<p class="muted">Bills are assigned to the latest payday on or before their due date. Tap Assign to choose an earlier payday. This is a plan, not an account balance.</p>'+conflicts.map(b=>'<div class="alert">'+esc(b.name)+' · assigned date '+esc(data.assignments[b.key])+' unavailable. Automatic plan shown. <button data-assign="'+esc(b.key)+'">Review</button></div>').join('')+(prior.length?'<div class="alert">'+money(sum(prior))+' due before the first payday. Reserve from previous cash.</div>'+prior.map(r=>line(r,'bills',{noEdit:true})).join(''):'')+groups.map(g=>'<div class="week"><div class="row spread"><h3>'+dateName(g.date)+'</h3><strong class="positive">'+money(sum(g.checks))+'</strong></div><small>'+g.checks.map(r=>esc(r.name)).join(' + ')+'</small>'+g.bills.map(r=>'<div class="line"><div class="grow">'+esc(r.name)+'<small>Due '+dateName(r.date)+'</small></div><strong>'+money(r.amount)+'</strong><button class="textbtn small" data-assign="'+esc(r.key)+'">Assign</button></div>').join('')+'<div class="row spread"><small>After assigned bills</small><strong class="'+(sum(g.checks)-sum(g.bills)<0?'negative':'positive')+'">'+money(sum(g.checks)-sum(g.bills))+'</strong></div></div>').join('')+'</section>'+noPlan(c)}
function wealthPanel(key,label,hasTarget=false){let rows=data[key]||[];return '<section>'+title(label,button('+ Add','add-'+key,'primary'))+(rows.map((r,i)=>'<div class="line"><div class="grow"><div class="name">'+esc(r.name)+'</div><small>'+money(r.amount)+(hasTarget?' / '+money(r.target):'')+'</small></div><button class="textbtn small" data-wealth="'+key+'|'+i+'">Edit</button></div>'+(hasTarget?bar(key==='debts'?Math.max(0,num(r.target)-num(r.amount)):r.amount,r.target):'')+(key==='debts'&&r.amount===0?'<small class="badge">Paid off!</small>':'')).join('')||'<p class="muted">Add your first item.</p>')+'</section>'}
function renderGoals(c){let assets=sum(data.assets||[]),debts=sum(data.debts||[]);return '<div class="hero"><small>Household net worth · entered balances</small><div class="big">'+money(assets-debts)+'</div><div class="grid"><div class="mini"><small>Assets</small><strong>'+money(assets)+'</strong></div><div class="mini"><small>Debt</small><strong>'+money(debts)+'</strong></div></div></div><section>'+title('Monthly savings',button('Edit target','goal'))+'<div class="row spread"><strong>'+money(c.goal)+'</strong><small>Planned goal</small></div><p class="muted">Track actual savings in your buckets. Include bucket balances as assets only once.</p></section>'+wealthPanel('buckets','Savings buckets',true)+wealthPanel('debts','Debt tracker',true)+wealthPanel('assets','Assets')+'<section>'+title('Freedom fund',button('View projection','freedom'))+'</section>'}
function renderAnnual(){let y=Number(selected.slice(0,4)),rows=Array.from({length:12},(_,i)=>({month:fmtMonth(y,i+1),...calc(fmtMonth(y,i+1))})),max=Math.max(1,...rows.flatMap(r=>[r.inc,r.out]));return '<section>'+title(y+' overview')+'<div class="grid">'+tile('Planned income',round(rows.reduce((s,r)=>s+r.inc,0)),'sage')+tile('Planned expenses',round(rows.reduce((s,r)=>s+r.out,0)),'clay')+'</div><p class="muted">Violet = income · pink = bills. Last column is before savings.</p><div class="annual">'+rows.map((r,i)=>'<button class="annual-row textbtn" data-month="'+r.month+'" style="text-align:left"><span>'+new Date(y,i,1).toLocaleDateString('en-US',{month:'short'})+'</span><span class="bars"><i style="width:'+r.inc/max*100+'%"></i><i class="out" style="width:'+r.out/max*100+'%"></i></span><strong>'+money(r.net)+'</strong></button>').join('')+'</div><p class="muted">Only recorded plans are included; blank months are not estimates.</p></section>'}
function renderFreedom(){let start=projectionStart(),end=shift(selected>start?selected:start,24),balance=num(data.opening),rows=[];for(let mm=start,n=0;mm<=end&&n<1200;mm=shift(mm,1),n++){let c=calc(mm),flow=mm<=(data.exit||'').slice(0,7)?c.goal:c.net;balance=round(balance+flow-(mm===data.carMonth?num(data.car):0)+(mm===data.refundMonth?num(data.refund):0));if(mm>=selected||rows.length===0)rows.push({mm,balance,flow})}let diff=Math.ceil((new Date((data.exit||today())+'T12:00:00')-new Date(today()+'T12:00:00'))/86400000);return '<div class="hero"><small>Final paycheck countdown</small><div class="big">'+Math.max(0,diff)+' days</div><p>'+esc(data.exit||'Set a date')+'</p></div><section>'+title('Freedom fund',button('Edit assumptions','settings'))+'<p class="muted">Projection only. Before the final paycheck: monthly savings targets. Afterward: recorded income minus recorded bills. Vehicle purchase and expected refund are included in this projection only; avoid counting them twice.</p><div class="grid">'+tile('Vehicle budget',num(data.car))+tile('Expected refund',num(data.refund),'sage')+'</div>'+rows.slice(0,60).map(r=>'<div class="line"><div class="grow">'+monthName(r.mm)+'</div><strong class="'+(r.balance<0?'negative':'')+'">'+money(r.balance)+'</strong></div>').join('')+'</section>'}
function renderMore(){if(more==='annual')return '<button class="textbtn" data-action="more">‹ More</button>'+renderAnnual();if(more==='freedom')return '<button class="textbtn" data-action="more">‹ More</button>'+renderFreedom();if(more==='settings')return '<button class="textbtn" data-action="more">‹ More</button><section>'+title('Settings')+'<div class="menu"><button data-action="edit-settings">Financial assumptions <span>›</span></button><button data-action="import-month">Import a month plan <span>›</span></button><button data-action="export">Export private backup <span>›</span></button><button data-action="restore">Restore backup <span>›</span></button><button data-action="signout">Sign out <span>›</span></button></div><p class="muted">McCord Money 4.2 · '+(mode==='shared'?'Shared account':'Local demo')+'</p><p class="muted">No bank connection or paid APIs. Review estimated amounts and keep private backups.</p></section>';return '<section>'+title('More')+'<div class="menu"><button data-action="annual">Annual overview <span>›</span></button><button data-action="freedom">Freedom fund <span>›</span></button><button data-action="settings">Settings & backups <span>›</span></button><button data-action="manage-bills">Recurring bills <span>›</span></button><button data-action="manage-income">Recurring pay schedules <span>›</span></button></div></section>'}
function render(){if(!mode)return;$('month').value=selected;$('monthTitle').textContent=monthName(selected);let c=calc(selected);$('view').innerHTML=({Home:renderHome,Calendar:renderCalendar,Bills:renderBills,Paychecks:renderPay,Goals:renderGoals,More:renderMore}[tab]||renderHome)(c);nav()}
const field=(label,name,value='',type='text',attrs='')=>'<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+attrs+'></label>';
const select=(label,name,options,value)=>'<label>'+label+'<select name="'+name+'">'+options.map(([v,l])=>'<option value="'+esc(v)+'" '+(v===value?'selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label>';
const form=(body,save='Save')=>'<form id="dialogForm">'+body+'<button class="primary wide">'+save+'</button></form>';
const readForm=f=>Object.fromEntries(new FormData(f));
const formBind=(v,fn)=>v.querySelector('form').onsubmit=e=>{e.preventDefault();try{fn(readForm(e.currentTarget))}catch(err){toast(err.message,true)}};
const amountAttrs='min="0" step="0.01" required';
function validMonth(m){return /^\d{4}-(0[1-9]|1[0-2])$/.test(m)}
function validDate(d){return /^\d{4}-\d{2}-\d{2}$/.test(d)&&validMonth(d.slice(0,7))&&num(d.slice(8))>=1&&num(d.slice(8))<=days(d.slice(0,7))}
function validateRule(r){if(!r.name.trim()||r.name.length>100||!Number.isFinite(r.amount)||r.amount<0||!validMonth(r.start)||r.end&&(!validMonth(r.end)||r.end<r.start)||!Number.isInteger(r.day)||r.freq==='weekly'&&(r.day<0||r.day>6)||r.freq!=='weekly'&&(r.day<1||r.day>31))throw Error('Check the name, amount, and schedule dates.')}
function ruleEditor(kind,r=null){if(kind==='income'&&r&&(data.payCalendar?.ids.includes(r.id)||data.payCalendar?.items.some(p=>p.id===r.id)))return toast('Linked calendar. Edit individual upcoming checks in Paychecks.',true);let isBill=kind==='bills',existing=!!r,eff=existing?(selected>r.start?selected:r.start):selected;if(existing&&r.end&&eff>r.end)eff=r.end;let item=r||{name:'',amount:'',freq:'monthly',day:selectedDay||1,start:selected,end:'',cat:'Other'};
 let freqs=[['monthly','Monthly'],['weekly','Weekly'],['twice','Twice monthly (1st & 15th)'],['once','One-time']];
 openModal(existing?'Edit schedule':'Add '+(isBill?'bill':'payday'),form(field('Name','name',item.name,'text','required maxlength="100"')+field('Amount ($)','amount',item.amount,'number',amountAttrs)+(isBill?select('Category','cat',categories.map(c=>[c,c]),category(item)):'')+select('Frequency','freq',freqs,item.freq)+field('Day (1–31, or weekly Sunday=0 through Saturday=6)','day',item.day,'number','min="0" max="31" required step="1"')+field(existing?'Changes effective from':'Start month','start',eff,'month','required')+field('Final month (optional)','end',item.end||'','month')+(existing?'<p class="muted">Earlier months stay unchanged when you choose a later effective month.</p>':''),'Save schedule')+(existing?'<p><button class="danger wide" id="endRule">End after selected month</button></p>':''),v=>{
 formBind(v,x=>{let nr={...item,...x,name:x.name.trim(),amount:Number(x.amount),day:Number(x.day),id:existing?r.id:uid()};if(nr.freq==='once')nr.end=nr.start;validateRule(nr);if(existing&&nr.start<(r.start||'1900-01'))throw Error('Choose a month on or after the original start.');if(existing&&r.end&&nr.start>r.end)throw Error('Choose a month within this schedule. Add a new rule to restart it.');
 change(n=>{let list=n[kind];if(!existing){list.push(nr);return}let i=list.findIndex(z=>z.id===r.id);if(i<0)throw Error('Schedule not found.');if(nr.start>(r.start||'1900-01')){list[i]={...list[i],end:shift(nr.start,-1)};nr.id=uid();list.push(nr);for(let map of ['paid','overrides','assignments'])for(let k of Object.keys(n[map]||{})){if(k.startsWith(r.id+'-')){let mm=k.slice(r.id.length+1,r.id.length+8);if(mm>=nr.start){let day=num(k.slice(r.id.length+9));if(dates(nr,mm).includes(day))n[map][nr.id+k.slice(r.id.length)]=n[map][k]}}}}else list[i]=nr},{base:editBase,close:true});
 });if(existing)v.querySelector('#endRule').onclick=()=>{if(selected<(r.start||'1900-01'))return toast('Select an active month first.',true);if(r.end&&selected>=r.end)return toast('This schedule already ends by the selected month.');if(confirm('End this schedule after '+monthName(selected)+'? Earlier payments stay intact.'))change(n=>{n[kind].find(z=>z.id===r.id).end=selected},{base:editBase,close:true})};
 })
}
function occurrenceEditor(kind,key){let r=calc(selected)[kind].find(x=>x.key===key);if(!r)return;let rule=data[kind].find(x=>x.id===r.id);
 openModal('Edit this payment',form(field('Name','name',r.name,'text','required maxlength="100"')+field('Amount ($)','amount',r.amount,'number',amountAttrs)+field('Date within this month','date',r.date,'date','required min="'+selected+'-01" max="'+selected+'-'+days(selected)+'"')+(kind==='bills'?select('Category','cat',categories.map(c=>[c,c]),r.cat):'')+'<p class="muted">Only this occurrence changes; your recurring schedule stays intact.</p>')+'<div class="row wrap" style="margin-top:12px"><button class="alt" id="editSeries">Edit recurring rule</button><button class="danger" id="skip">Remove this payment</button></div>',v=>{
 formBind(v,x=>{if(!validDate(x.date)||x.date.slice(0,7)!==selected||!x.name.trim()||!Number.isFinite(Number(x.amount))||Number(x.amount)<0)throw Error('Check the payment details.');change(n=>{if(r.official)n.payCalendar.items.find(p=>p.key===key).estimate=x.date;n.overrides??={};n.overrides[key]={...x,amount:Number(x.amount),name:x.name.trim()}},{base:editBase,close:true})});
 v.querySelector('#editSeries').onclick=()=>ruleEditor(kind,rule);v.querySelector('#skip').onclick=()=>{if(data.paid?.[key]&&!confirm('This payment is marked paid. Remove it from this month?'))return;if(!data.paid?.[key]&&!confirm('Remove this payment only?'))return;change(n=>{n.overrides??={};n.overrides[key]={...(n.overrides[key]||{}),skipped:true}},{base:editBase,close:true})};
 })
}
function manage(kind){let rows=data[kind]||[];openModal(kind==='bills'?'Recurring bills':'Pay schedules','<div class="row spread"><small>Schedules starting and ending in any month.</small>'+button('+ Add',kind==='bills'?'new-bill':'new-income','primary')+'</div>'+rows.map(r=>'<div class="line"><div class="grow"><div class="name">'+esc(r.name)+'</div><small>'+money(r.amount)+' · '+(data.payCalendar?.ids.includes(r.id)?'Linked calendar · edit individual checks':esc(r.freq)+' · '+esc(r.start||'Any')+' → '+esc(r.end||'Ongoing'))+'</small></div><button class="textbtn small" data-rule="'+kind+'|'+esc(r.id)+'">Edit</button></div>').join('')+(rows.length?'':'<p>No schedules.</p>'))}
function assignment(key){let c=calc(selected),r=c.bills.find(x=>x.key===key);if(!r)return;let choices=[['','Automatic'],...[...new Set(c.income.filter(p=>p.date<=r.date).map(p=>p.date))].map(d=>[d,dateName(d)+' · '+money(sum(c.income.filter(p=>p.date===d)))])];openModal('Assign '+r.name,form(select('Payday','payday',choices,data.assignments?.[key]||'')),v=>formBind(v,x=>change(n=>{n.assignments??={};if(x.payday)n.assignments[key]=x.payday;else delete n.assignments[key]},{base:editBase,close:true})))}
function wealthEditor(key,index=null){let r=index===null?{name:'',amount:'',target:''}:data[key][index],target=key!=='assets';openModal((index===null?'Add ':'Edit ')+({buckets:'savings bucket',debts:'debt',assets:'asset'}[key]),form(field('Name','name',r.name,'text','required maxlength="100"')+field(key==='buckets'?'Amount saved ($)':key==='debts'?'Current balance ($)':'Current value ($)','amount',r.amount,'number',amountAttrs)+(target?field(key==='debts'?'Original balance ($)':'Savings target ($)','target',r.target,'number',amountAttrs):''))+(index!==null?'<button class="danger wide" id="removeWealth">Remove item</button>':''),v=>{formBind(v,x=>change(n=>{n[key]??=[];let nr={...r,name:x.name.trim(),amount:Number(x.amount),...(target?{target:Number(x.target)}:{})};if(!nr.name||!Number.isFinite(nr.amount)||nr.amount<0||target&&(!Number.isFinite(nr.target)||nr.target<0))throw Error('Check the amount and name.');if(index===null)n[key].push(nr);else n[key][index]=nr},{base:editBase,close:true}));if(index!==null)v.querySelector('#removeWealth').onclick=()=>{if(confirm('Remove this item?'))change(n=>n[key].splice(index,1),{base:editBase,close:true})}})}
function settings(){openModal('Financial assumptions',form(field('Default monthly savings goal ($)','goal',data.goal,'number',amountAttrs)+field('Opening savings for projection ($)','opening',data.opening,'number',amountAttrs)+field('Projection start month','openingMonth',projectionStart(),'month','required')+field('Vehicle purchase budget ($)','car',data.car,'number',amountAttrs)+field('Vehicle purchase month','carMonth',data.carMonth,'month')+field('Expected net retirement refund ($)','refund',data.refund,'number',amountAttrs)+field('Expected refund month','refundMonth',data.refundMonth,'month')+field('Final paycheck date','exit',data.exit,'date','required')+'<p class="muted">Projection amounts do not automatically become actual bills or income.</p>'),v=>formBind(v,x=>change(n=>{for(let k of ['goal','opening','car','refund']){let z=Number(x[k]);if(!Number.isFinite(z)||z<0)throw Error('Check amounts.');n[k]=z}for(let k of ['openingMonth','carMonth','refundMonth','exit'])n[k]=x[k]},{base:editBase,close:true})))}
function goalEditor(){openModal('Savings target',form(field('Goal for '+monthName(selected)+' ($)','goal',goalFor(selected),'number',amountAttrs)+select('Apply to','scope',[['month','This month only'],['default','Default for all months without an override']],'month')),v=>formBind(v,x=>change(n=>{let val=Number(x.goal);if(x.scope==='month'){n.monthGoals??={};n.monthGoals[selected]=val}else n.goal=val},{base:editBase,close:true})))}
function parsePlan(raw,m){let rows=[];for(let [i,l] of raw.trim().split(/\r?\n/).entries()){if(!l.trim())continue;let [type,date,a,...rest]=l.split('|').map(s=>s.trim());let name=rest.join('|').trim(),amount=Number(a);if(!['B','I'].includes(type)||!validDate(date)||date.slice(0,7)!==m||!a||!Number.isFinite(amount)||amount<0||!name||name.length>100)throw Error('Check line '+(i+1)+': use B or I | YYYY-MM-DD | amount | name. Dates must be in '+monthName(m)+'.');rows.push({kind:type==='B'?'bills':'income',name,amount:round(amount),day:Number(date.slice(8)),freq:'once',start:m,end:m})}if(!rows.length||rows.length>100)throw Error('Paste between 1 and 100 entries.');return rows}
function monthImport(){const m=selected;let existing=calc(m);openModal('Import '+monthName(m),'<p class="muted">Paste a one-time month plan. B = bill, I = income. Each line uses <strong>type | date | amount | name</strong>. Other months stay unchanged.</p>'+(existing.bills.length||existing.income.length?'<div class="alert">This month already has entries. Import is disabled to prevent duplicates. Add other payments individually.</div>':'<form id="plan"><label>Month plan<textarea required id="planText" placeholder="B | '+m+'-01 | 50 | Example bill"></textarea></label><button>Review plan</button></form><div id="planPreview"></div>'),v=>{let f=v.querySelector('#plan');if(!f)return;f.onsubmit=e=>{e.preventDefault();try{let raw=v.querySelector('#planText').value,rows=parsePlan(raw,m),b=rows.filter(r=>r.kind==='bills'),i=rows.filter(r=>r.kind==='income');v.querySelector('#planPreview').innerHTML='<section><h3>Review before saving</h3><p>'+i.length+' paydays · '+money(sum(i))+'<br>'+b.length+' bills · '+money(sum(b))+'<br>Planned remaining: '+money(sum(i)-sum(b))+'</p><small>Payment status starts unpaid. Verify any estimates and mark bills you already paid.</small><button class="wide" id="applyPlan">Import this month</button></section>';v.querySelector('#applyPlan').onclick=()=>{if(v.querySelector('#planText').value!==raw)return toast('Plan changed. Review again.',true);change(n=>{let c=calc(m,n);if(c.bills.length||c.income.length)throw Error('This month is no longer empty.');for(let {kind,...r} of rows)n[kind].push({...r,id:uid()})},{base:editBase,close:true})}}catch(err){toast(err.message,true)}}})}
function exportBackup(){let a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.href=url;a.download='mccord-private-backup-'+today()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000)}
function validBackup(x){if(!x||typeof x!=='object'||!Array.isArray(x.bills)||!Array.isArray(x.income)||!x.paid||typeof x.paid!=='object')throw Error('Invalid backup file.');for(let r of [...x.bills,...x.income]){if(!r.id||typeof r.name!=='string'||!Number.isFinite(Number(r.amount)))throw Error('Invalid payment in backup.')}return {...blank(),...x}}
function restore(){openModal('Restore private backup','<div class="alert">This replaces the entire shared budget. Export a current backup first. Do not upload private files to GitHub.</div><label style="margin:12px 0">Select a JSON backup<input type="file" id="file" accept=".json,application/json"></label><button class="danger wide" id="restoreBtn">Restore selected file</button>',v=>{v.querySelector('#restoreBtn').onclick=async()=>{try{let file=v.querySelector('#file').files[0];if(!file)throw Error('Select a backup file.');let x=validBackup(JSON.parse(await file.text()));if(!confirm('Replace all household data with this backup?'))return;change(n=>{for(let k of Object.keys(n))delete n[k];Object.assign(n,x)},{base:editBase,close:true})}catch(e){toast(e.message,true)}}})}
function route(s){if(s==='link-pay')return importSchedule();if(s==='export-widget-dates'&&data.payCalendar)return widgetDates();if(s==='bills')setTab('Bills');else if(s==='calendar')setTab('Calendar');else if(s==='clear-day'){selectedDay=null;render()}else if(['annual','freedom','settings','more'].includes(s)){tab='More';more=s==='more'?'menu':s;render();window.scrollTo(0,0)}else if(s==='new-bill')ruleEditor('bills');else if(s==='new-income')ruleEditor('income');else if(s==='new-entry')openModal('Add entry','<div class="menu"><button data-action="new-bill">Bill <span>›</span></button><button data-action="new-income">Payday <span>›</span></button></div>');else if(s==='manage-bills')manage('bills');else if(s==='manage-income')manage('income');else if(s.startsWith('add-'))wealthEditor(s.slice(4));else if(s==='edit-settings')settings();else if(s==='goal')goalEditor();else if(s==='import-month')monthImport();else if(s==='restore')restore();else if(s==='export')exportBackup();else if(s==='signout')logout()}
document.addEventListener('click',e=>{let b=e.target.closest('button');if(!b)return;let x=b.dataset;if(x.tab)setTab(x.tab);else if(x.action)route(x.action);else if(x.day){selectedDay=selectedDay===Number(x.day)?null:Number(x.day);render()}else if(x.filter){billFilter=x.filter;render()}else if(x.month){setMonth(x.month);setTab('Home')}else if(x.paid)change(n=>{n.paid??={};n.paid[x.paid]=!n.paid[x.paid]});else if(x.occ){let [k,id]=x.occ.split('|');occurrenceEditor(k,id)}else if(x.rule){let [k,id]=x.rule.split('|');ruleEditor(k,data[k].find(r=>r.id===id))}else if(x.assign)assignment(x.assign);else if(x.wealth){let [k,i]=x.wealth.split('|');wealthEditor(k,Number(i))}});
async function logout(){closeModal();if(unsubscribe){unsubscribe();unsubscribe=null}connected=false;mode='';data=blank();$('app').hidden=true;$('login').hidden=false;try{if(auth)await sdk.signOut(auth)}catch(e){status(e.message,true)}status('Signed out')}
function connectUser(user){if(unsubscribe){unsubscribe();unsubscribe=null}if(!user){if(mode!=='local'){connected=false;mode='';data=blank();$('app').hidden=true;$('login').hidden=false;status('Sign in')}return}if(mode==='local')return;mode='shared';connected=false;status('Connecting…');unsubscribe=sdk.onSnapshot(sdk.doc(db,'households','mccord'),s=>{data=s.exists()?s.data():blank();connected=true;status('● Shared · connected');start()},e=>{connected=false;status('Connection blocked',true);toast(e.message,true);$('app').hidden=true;$('login').hidden=false})}
let initPromise;
async function init(){if(!firebaseConfig)throw Error('Firebase is not configured.');if(!initPromise)initPromise=(async()=>{let [a,b,c]=await Promise.all([import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),import('https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js'),import('https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js')]);sdk={...b,...c};let app=a.initializeApp(firebaseConfig);auth=b.getAuth(app);db=c.getFirestore(app);b.onAuthStateChanged(auth,connectUser)})();return initPromise}
$('loginForm').onsubmit=async e=>{e.preventDefault();$('signin').disabled=true;try{mode='';await init();await sdk.signInWithEmailAndPassword(auth,$('email').value,$('password').value);$('password').value=''}catch(err){status('Sign-in failed',true);toast(err.message,true)}finally{$('signin').disabled=false}};
$('demo').onclick=()=>{if(unsubscribe){unsubscribe();unsubscribe=null}mode='local';connected=false;try{data=JSON.parse(localStorage.getItem('mccord-demo')||'null')||blank()}catch{data=blank()}status('Local demo');start()};

let quickView=false;
function householdWindow(){let t=today(),d=new Date(t+'T12:00:00');d.setDate(d.getDate()+7);let end=fmtMonth(d.getFullYear(),d.getMonth()+1)+'-'+String(d.getDate()).padStart(2,'0');let months=[currentMonth(),shift(currentMonth(),1)];let bills=months.flatMap(m=>calc(m).bills).filter(r=>!data.paid?.[r.key]&&r.date<=end);let pay=months.flatMap(m=>calc(m).income).filter(r=>r.date>=t&&!data.received?.[r.key]);return {bills,pay,end}}
function beforePaydayBills(w){const cutoff=w.pay.filter(r=>!r.official)[0]?.date;return w.bills.filter(r=>!cutoff||r.date<cutoff)}
function householdPanel(c){
 let w=householdWindow(), cash=data.cashSnapshot, reserve=sum(beforePaydayBills(w)), cushion=num(data.cushion), safe=cash?.date===today()?round(num(cash.amount)-reserve-cushion):null;
 let overdue=w.bills.filter(r=>r.date<today()), upcoming=w.bills.filter(r=>r.date>=today()&&(w.pay[0]?r.date<w.pay[0].date:r.date<=w.end)), next=w.pay[0];
 return '<div class="hero compact-home"><small>Estimated spendable cash · until payday</small><div class="row spread wrap"><div class="big">'+(safe===null?'Update cash':money(safe))+'</div>'+button('Update balance','os-cash','primary')+'</div><details><summary>How this is calculated</summary><p>Entered cash less overdue bills, bills through seven days or until the next other payday, whichever comes first, and protected cushion. Teaching estimates never release reserves.</p></details></div>'+
 '<div class="grid home-tiles">'+homeTile('Overdue bills',sum(overdue),'os-overdue')+homeTile(next?'Due before next payday':'Due next 7 days',sum(upcoming),'os-upcoming')+homeTile('Next estimated pay',next?dateName(next.date)+' · '+money(next.amount):'None','os-paydays')+'</div>'+
 '<section class="compact-home">'+title(monthName(selected)+' overview',button(quickView?'Hide details':'Details','os-view'))+
 '<div class="row spread"><small>Remaining bills</small>'+button(money(c.out-c.paid),'os-month-bills')+'</div><div class="row spread"><small>Savings goal</small><strong>'+money(c.goal)+'</strong></div><div class="row spread"><small>Projected leftover after savings</small><strong>'+money(c.net-c.goal)+'</strong></div>'+bar(c.paid,c.out)+'<small>'+Math.round(c.out>0?100*c.paid/c.out:0)+'% paid by amount</small></section>'+
 '<div class="row wrap home-actions">'+button('Afford it?','os-purchase')+button('Expense','os-expense')+button('Confirm payday','os-pay')+'</div>';
}
function homeTile(label,value,action){return '<button class="tile home-tile" data-action="'+action+'"><small>'+esc(label)+'</small><strong>'+esc(typeof value==='number'?money(value):value)+'</strong></button>'}
const oldHome=renderHome;renderHome=c=>householdPanel(c)+noPlan(c)+(quickView?oldHome(c):'');
const oldMore=renderMore;renderMore=()=>oldMore()+(more==='menu'?'<section>'+title('Household tools')+'<div class="row wrap">'+button('Weekly review','os-week')+button('Activity & undo','os-history')+'</div></section>':'');
const oldRoute=route;route=function(s){if(!s.startsWith('os-'))return oldRoute(s);if(s==='os-view'){quickView=!quickView;render();return}
if(s==='os-paydays')return setTab('Paychecks');
if(s==='os-month-bills'){billFilter='unpaid';return setTab('Bills')}
if(s==='os-overdue'||s==='os-upcoming'){let w=householdWindow(), rows=w.bills.filter(r=>s==='os-overdue'?r.date<today():r.date>=today()&&(w.pay[0]?r.date<w.pay[0].date:r.date<=w.end));return openModal(s==='os-overdue'?'Overdue bills':'Upcoming bills',rows.map(r=>line(r)).join('')||'<p>No matching unpaid bills.</p>')}
if(s==='os-cash')return openModal('Available cash',form(field('Available cash now ($)','amount',data.cashSnapshot?.amount??'','number',amountAttrs)+field('Protected cushion and reserved savings ($)','cushion',data.cushion??0,'number',amountAttrs)+'<p>Enter spendable account cash, excluding money already set aside. Refresh after deposits or spending.</p>'),v=>formBind(v,x=>change(n=>{n.cashSnapshot={amount:Number(x.amount),date:today()};n.cushion=Number(x.cushion)},{base:editBase,close:true})));
if(s==='os-purchase')return openModal('Can we afford it?',form(field('Purchase ($)','amount','','number',amountAttrs),'Calculate')+'<div id="purchaseResult"></div>',v=>formBind(v,x=>{let w=householdWindow();let cash=data.cashSnapshot;if(cash?.date!==today())throw Error('Update available cash first.');let remaining=round(num(cash.amount)-sum(beforePaydayBills(w))-num(data.cushion)-Number(x.amount));v.querySelector('#purchaseResult').textContent=money(remaining)+' after upcoming bills, cushion and purchase. '+(remaining>=0?'Within this pre-payday estimate.':'Exceeds this pre-payday estimate.')}));
if(s==='os-expense')return openModal('Quick expense',form(field('Name','name','','text','required maxlength="100"')+field('Amount ($)','amount','','number',amountAttrs)+select('Category','cat',categories.map(c=>[c,c]),'Other')),v=>formBind(v,x=>change(n=>{let m=currentMonth(),day=Number(today().slice(8)),id=uid(),amount=Number(x.amount);if(!x.name.trim()||!Number.isFinite(amount)||amount<0)throw Error('Check expense.');n.bills.push({id,name:x.name.trim(),amount,cat:x.cat,freq:'once',day,start:m,end:m});n.paid[id+'-'+m+'-'+day]=true;if(n.cashSnapshot?.date===today())n.cashSnapshot.amount=round(n.cashSnapshot.amount-amount)},{base:editBase,close:true})));
if(s==='os-pay')return confirmPay();
if(s==='os-week'){let w=householdWindow();return openModal('Weekly money review','<p>Unpaid bills through '+dateName(w.end)+': <strong>'+money(sum(w.bills))+'</strong></p>'+w.bills.map(r=>line(r)).join('')+'<p>Upcoming planned deposits: '+money(sum(w.pay.filter(r=>r.date<=w.end)))+'</p><p>Review actual cash, savings contributions and unexpected spending together.</p>')}
if(s==='os-history')return openModal('Household activity','<p>Recent changes on either device. Undo is available only for the latest change, and restores its previous budget state.</p>'+(data.activity||[]).slice().reverse().map(a=>'<div class="line"><div class="grow">'+esc(a.actor)+'<small>'+esc(a.at)+'</small></div>'+esc(a.label)+'</div>').join('')+(data.undo?button('Undo latest change','os-undo','danger'):''));
if(s==='os-undo'){if(!data.undo||!confirm('Undo the latest household change?'))return;let previous=structuredClone(data.undo);return change(n=>{for(let k of Object.keys(n))delete n[k];Object.assign(n,previous)},{close:true,undoing:true})}
};


const originalEntries=entries;
entries=function(rows,m,d=data){
 if(rows!==d.bills)return originalEntries(rows,m,d);
 const plans=d.flexPayments||{};
 let normal=originalEntries(rows,m,d).filter(r=>!plans[r.key]);
 let moved=Object.entries(plans).flatMap(([key,p])=>{
  let source=originalEntries(rows,p.month,d).find(r=>r.key===key);
  if(!source)return [];
  return p.parts.filter(x=>x.date.slice(0,7)===m).map(x=>({...source,key:x.key,date:x.date,amount:x.amount,dueDate:p.dueDate,flexSource:key}));
 });
 return [...normal,...moved].sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name));
};
const originalLine=line;
line=function(r,kind='bills',opts={}){
 if(kind!=='bills'||opts.noEdit)return originalLine(r,kind,opts);
 let paid=!!data.paid?.[r.key];
 return '<div class="line" style="display:grid;grid-template-columns:44px minmax(0,1fr) auto 40px;gap:8px;align-items:center"><button class="check" style="width:40px;min-width:0;padding:0" aria-label="'+(paid?'Unmark paid':'Mark paid')+'" data-paid="'+esc(r.key)+'">'+(paid?'✓':'○')+'</button><div style="min-width:0;overflow-wrap:break-word"><div class="name">'+esc(r.name)+'</div><small>'+dateName(r.date)+' · '+esc(r.cat)+'</small>'+(r.dueDate?'<small>Original due '+dateName(r.dueDate)+(r.date>r.dueDate?' · Late risk':'')+'</small>':'')+'</div><strong style="white-space:nowrap;font-size:0.95rem">'+money(r.amount)+'</strong><button class="textbtn" style="padding:0;min-width:0;width:40px;font-size:1.4rem" aria-label="Payment options" data-billmenu="'+esc(r.key)+'">⋯</button></div>';
};
document.addEventListener('click',e=>{
 let b=e.target.closest('button[data-billmenu]');if(!b)return;
 let r=calc(selected).bills.find(x=>x.key===b.dataset.billmenu);if(!r)return;
 openModal(r.name,'<p>'+money(r.amount)+' · '+dateName(r.date)+'</p><div class="menu">'+(!data.paid?.[r.key]?'<button data-flex="'+esc(r.key)+'">Push back / split <span>›</span></button>':'')+(!r.flexSource?'<button data-occ="bills|'+esc(r.key)+'">Edit payment <span>›</span></button>':'')+'</div>');
});
function flexEditor(key){
 let r=calc(selected).bills.find(x=>x.key===key);if(!r)return;
 if(data.paid?.[key])return toast('Unmark paid before rescheduling.',true);
 let sourceKey=r.flexSource||r.key, existing=data.flexPayments?.[sourceKey], due=existing?.dueDate||r.date;
 let nextPay=[...calc(selected).income,...calc(shift(selected,1)).income].find(x=>x.date>r.date);
 openModal('Flexible payment · '+r.name,form('<p>Original due date: <strong>'+esc(due)+'</strong> · '+money(r.amount)+'</p><p>Changing your plan does not extend the creditor deadline. Late fees may apply.</p>'+select('Payment option','option',[['custom','Custom date'],['3','Push back 3 days'],['7','Push back 7 days'],['pay','Next payday'],['split','Split into two payments']],'custom')+field('Planned payment date','date',r.date,'date','required')+field('First payment amount (split only)','first','','number','min="0.01" step="0.01"')+field('Second payment date (split only)','second',r.date,'date'),'Save payment plan'),v=>formBind(v,x=>{
 let date=x.date;
 if(['3','7'].includes(x.option)){let dt=new Date(r.date+'T12:00:00');dt.setDate(dt.getDate()+Number(x.option));date=fmtMonth(dt.getFullYear(),dt.getMonth()+1)+'-'+String(dt.getDate()).padStart(2,'0')}
 if(x.option==='pay'){if(!nextPay)throw Error('No later payday found. Choose a custom date.');date=nextPay.date}
 if(!validDate(date))throw Error('Choose a valid date.');
 let parts=[{key:r.key,date,amount:num(r.amount)}];
 if(x.option==='split'){let a=round(Number(x.first));if(!Number.isFinite(a)||a<=0||a>=num(r.amount)||!validDate(x.second)||x.second<date)throw Error('Enter a smaller first amount and a valid second date.');parts=[{key:r.key,date,amount:a},{key:'flex-'+uid(),date:x.second,amount:round(num(r.amount)-a)}]}
 if(parts.some(p=>p.date>due)&&!confirm('Payment is planned after the original due date. Check creditor terms and possible late fees. Continue?'))return;
 change(n=>{n.flexPayments??={};let p=n.flexPayments[sourceKey]||{month:selected,dueDate:due,parts:[]};p.parts=[...p.parts.filter(z=>z.key!==r.key),...parts];n.flexPayments[sourceKey]=p;},{base:editBase,close:true});
 }));
}
document.addEventListener('click',e=>{let b=e.target.closest('button[data-flex]');if(b)flexEditor(b.dataset.flex)});
const originalBills=renderBills;
renderBills=c=>originalBills(c)+'<section>'+title('Rescheduled bills')+(c.bills.filter(r=>r.flexSource).map(r=>line(r)).join('')||'<p class="muted">No rescheduled payments in this month.</p>')+'</section>';

// Private calendar overlay. Source IDs always use the old recurrence slot.
const slot=(r,m,day)=>r.id+'-'+m+'-'+day;
const normalName=r=>r.name.trim().toLowerCase();
function prepareCalendar(d,id,raw){
 const rows=JSON.parse(raw);
 if(!Array.isArray(rows)||rows.length!==13)throw Error('Paste the complete schedule from Scriptable.');
 const seed=d.income.find(r=>r.id===id&&r.freq==='twice');
 if(!seed)throw Error('Choose the twice-monthly teaching schedule.');
 const related=d.income.filter(r=>normalName(r)===normalName(seed));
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
function incomeRows(m,d){
 const plan=d.payCalendar, result=[];
 const add=(r,item)=>{
  if(!r||r.skipped)return;
  const confirmed=!!d.received?.[r.key],actual=confirmed&&validDate(d.receivedDates?.[r.key])?d.receivedDates[r.key]:null;
  const estimated=item?.estimate||r.date;
  const date=actual||(confirmed?r.date:estimated);
  if(date.slice(0,7)===m)result.push({...r,confirmed,actual,estimated,official:item?.official,date});
 };
 // Include the original month of any deposit confirmed across a month boundary.
 const sources=new Set([m]);
 for(const [key,date] of Object.entries(d.receivedDates||{})){
  const source=key.match(/-(\d{4}-\d{2})-\d+$/)?.[1];
  if(source&&validMonth(source)&&d.received?.[key]&&String(date).startsWith(m+'-'))sources.add(source);
 }
 for(const source of sources)for(const r of originalEntries(d.income,source,d)){
  if(plan?.items.some(x=>x.key===r.key))continue;
  if(plan?.ids.includes(r.id)&&source>=plan.start&&!d.received?.[r.key])continue;
  add(r);
 }
 for(const x of plan?.items||[]){
  const rule=d.income.find(r=>r.id===x.id);
  if(rule)add({...rule,key:x.key,date:x.originalDate||x.source+'-'+String(x.day).padStart(2,'0'),...d.overrides?.[x.key]},x);
 }
 return result.sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name));
}
function resolveExisting(plan,review){
 const matches=plan.items.map(p=>{
  const seed=data.income.find(r=>r.id===p.id);
  const month=p.official.slice(0,7);
  return originalEntries(data.income.filter(r=>r.freq!=='twice'&&normalName(r)===normalName(seed)),month,data)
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
  const conflicts=months.flatMap(m=>allocations(calc(m,draft)).conflicts);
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
function confirmPay(){
 const rows=calc(selected).income.filter(r=>!r.confirmed);
 if(!rows.length)return toast('No unconfirmed paydays in this month.');
 openModal('Confirm payday',form(select('Payday','key',rows.map(r=>[r.key,dateName(r.date)+' · '+r.name+' · '+money(r.amount)]),rows[0].key)+
 field('Actual bank date','actual',today(),'date','required max="'+today()+'"')+field('Actual deposit ($)','amount','','number','min="0.01" step="0.01" required')+
 '<p>Only confirm money received. Refresh cash separately. Update your widget after early deposits.</p>','Confirm received'),v=>formBind(v,x=>{
  const r=rows.find(r=>r.key===x.key),amount=Number(x.amount);
  if(!r||!validDate(x.actual)||x.actual>today()||!Number.isFinite(amount)||amount<=0)throw Error('Check the deposit details.');
  if(x.actual<r.estimated&&!confirm('Has this early deposit arrived in your account?'))return;
  change(n=>{
   if(n.received?.[r.key])throw Error('Already confirmed.');
   (n.received??={})[r.key]=true;
   (n.receivedDates??={})[r.key]=x.actual;
   (n.overrides??={})[r.key]={...n.overrides[r.key],amount:round(amount)};
  },{base:editBase,close:true});
 }));
}
if(firebaseConfig)init().catch(e=>status('Sign in to connect',true));else status('Local demo available');


/* Private scenario planner: separate from actual bills, balances and confirmations. */
let scenarioMode='balanced';
function validateScenario(p){
 if(!p||p.version!==1||!Array.isArray(p.rows)||p.rows.length!==12)throw Error('Expected a complete 12-month scenario.');
 if(!Number.isFinite(p.opening)||p.opening<0||!Number.isFinite(p.refund)||p.refund<0)throw Error('Invalid starting balance or refund.');
 for(let i=0;i<12;i++){let r=p.rows[i];if(r.month!=='2027-'+String(i+1).padStart(2,'0')||!Array.isArray(r.income)||!Array.isArray(r.bills))throw Error('Invalid month.');
 for(let x of r.income){if(!validDate(x.date)||!x.date.startsWith(r.month)||!Number.isFinite(x.amount)||x.amount<0||typeof x.name!=='string')throw Error('Invalid income.');}
 for(let x of r.bills){if(typeof x.name!=='string'||!Number.isFinite(x.amount)||x.amount<0||typeof x.optional!=='boolean')throw Error('Invalid expense.');}}
 return p;
}
function scenarioRows(p,kind){let balance=p.opening;return p.rows.map(r=>{let bills=r.bills.filter(b=>kind!=='essentials'||!b.optional).map(b=>({...b,amount:kind==='balanced'&&b.optional?round(b.amount*.7):b.amount})),inc=sum(r.income),out=sum(bills),net=round(inc-out),before=balance;balance=round(balance+net+(r.month==='2027-10'?p.refund:0));return {...r,bills,inc,out,net,before,balance};});}
function scenarioWeeks(r){
 let starts=[1];for(let d=2;d<=days(r.month);d++)if(weekday(r.month,d)===3)starts.push(d);
 let windows=starts.map((d,i)=>({start:d,end:(starts[i+1]||days(r.month)+1)-1}));
 let paydayWindows=windows.filter(w=>weekday(r.month,w.start)===3),n=paydayWindows.length;
 return windows.map(w=>{let j=paydayWindows.indexOf(w),income=r.income.filter(x=>+x.date.slice(-2)>=w.start&&+x.date.slice(-2)<=w.end),budget=j<0?0:round(sum(r.bills)* (j+1)/n)-round(sum(r.bills)*j/n);return {...w,income:sum(income),budget:round(budget),net:round(sum(income)-budget)};});
}
function scenarioImport(){
 openModal('Import private forecast','<p>Paste your scenario JSON. This saves a separate forecast in your signed-in household, without changing actual bills, income, cash or confirmations.</p>'+form('<label>Private scenario<textarea name="raw" required rows="7" style="width:100%"></textarea></label>','Preview'),v=>formBind(v,x=>{
 let p=validateScenario(JSON.parse(x.raw)),rows=scenarioRows(p,'lifestyle');
 openModal('Review forecast','<p>12 months. June balance: '+money(rows[5].balance)+' · Before October refund (late): '+money(rows[9].before+rows[9].net)+'</p>'+button('Save private forecast','scenario-save','primary'),el=>{el.querySelector('button').onclick=()=>change(n=>{n.privateScenario=p},{base:editBase,close:true});});
 }));
}
function scenarioPanel(){
 let p=data.privateScenario;if(!p)return '<section>'+title('2027 freedom planner')+'<p>Import a private forecast to compare lifestyle and essentials, weekly envelopes and summer runway.</p>'+button('Import private forecast','scenario-import','primary')+'</section>';
 let rows=scenarioRows(p,scenarioMode),r=rows.find(x=>x.month===selected)||rows[0],other=scenarioRows(p,scenarioMode==='essentials'?'lifestyle':'essentials');
 let before=round(rows[9].before+rows[9].net);
 return '<section>'+title('2027 freedom planner',button('Replace forecast','scenario-import'))+'<div class="row wrap">'+button('Lifestyle','scenario-lifestyle')+button('Operation 30','scenario-balanced')+button('Essentials only','scenario-essentials')+button(data.flexSavings?'Restore fixed goals':'Use flexible savings goals','scenario-goals')+'</div><p>Mode: '+esc(scenarioMode)+'</p><div class="grid">'+tile('June savings',rows[5].balance)+tile('September savings',rows[8].balance)+tile('Before refund · late Oct',before)+tile('December savings',rows[11].balance)+'</div><p>Other mode before refund: '+money(other[9].before+other[9].net)+'. Refund timing is estimated; this is not a bank balance.</p></section><section>'+title('Monthly forecast')+rows.map(x=>'<div class="line"><div class="grow"><strong>'+esc(monthName(x.month))+'</strong><small>Income '+money(x.inc)+' · Bills '+money(x.out)+(x.month==='2027-10'?' · Refund '+money(p.refund):'')+'</small><small>Saved '+money(x.net+(x.month==='2027-10'?p.refund:0))+'</small></div><strong>'+money(x.balance)+'</strong></div>').join('')+'</section><section>'+title('Weekly envelopes · '+monthName(r.month))+'<p>Wednesday-funded reserves divide the monthly bills exactly across Wednesday paydays. The initial partial week carries its deposits forward; reserve totals are not bill due dates. Use Paychecks for actual due-date allocations.</p>'+scenarioWeeks(r).map(w=>'<div class="line"><div class="grow"><strong>'+esc(r.month+'-'+String(w.start).padStart(2,'0'))+' to '+w.end+'</strong><small>Deposits '+money(w.income)+' · Reserve '+money(w.budget)+'</small></div><strong>'+money(w.net)+'</strong></div>').join('')+'<p>Refund is excluded from weekly spending envelopes.</p></section><section>'+title('Monthly expense detail')+r.bills.map(b=>'<div class="line"><div class="grow">'+esc(b.name)+'</div><strong>'+money(b.amount)+'</strong></div>').join('')+'</section>';
}
const scenarioPriorMore=renderMore;
renderMore=()=>more==='scenario'?'<button class="textbtn" data-action="more">‹ More</button>'+scenarioPanel():scenarioPriorMore()+(more==='menu'?'<section>'+title('Private planning')+button('2027 freedom planner','scenario-open','primary')+'</section>':'');
const scenarioPriorRoute=route;
route=function(s){if(s==='scenario-import')return scenarioImport();if(s==='scenario-open'){tab='More';more='scenario';render();return;}if(s==='scenario-goals'){if(!data.privateScenario)return toast('Import your private forecast first.',true);return change(n=>{n.flexSavings=!n.flexSavings})}if(s==='scenario-lifestyle'||s==='scenario-essentials'||s==='scenario-balanced'){scenarioMode=s.slice(9);render();return;}return scenarioPriorRoute(s);};

// Private, versioned budget reconciliation. The data file stays on the device until confirmed.
const normBill=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function matchesBill(r,words){
 const s=' '+normBill(r.name)+' ';
 return words.some(w=>s.includes(' '+w+' '));
}
function reconcileBudget(input,p){
 if(p.format!=='budget-review-v1'||!validMonth(p.from)||!validMonth(p.through)||shift(p.from,12)!==p.through)throw Error('Choose a private budget review file.');
 if(input.review?.from===p.from)throw Error('This review was already applied.');
 if(!input.bills.length||!input.income.length)throw Error('Load the existing household first.');
 const d=structuredClone(input),log=[],months=Array.from({length:13},(_,i)=>shift(p.from,i));
 d.overrides??={};d.car=0;d.carMonth='';
 const match=(r,w)=>matchesBill(r,w)&&(!/^dave /.test(normBill(r.name))||/advance|payoff|loan|app|repay|subscription|fee/.test(normBill(r.name))||!w.includes('dave'));
 const old=months.flatMap(m=>entries(input.bills,m,input));
 const paid=r=>!!input.paid[r.key];
 const stop=r=>match(r,p.replace)||match(r,p.stop)&&r.date.slice(0,7)>p.last;
 for(const r of d.bills){
  if(match(r,p.replace)||match(r,p.stop)){
   const end=match(r,p.replace)?p.from:p.last;
   if(!r.end||r.end>end){
    if(Object.keys(input.paid).some(k=>input.paid[k]&&k.startsWith(r.id+'-')&&k.slice(r.id.length+1,r.id.length+8)>p.through))throw Error('Later paid history needs review.');
    const keep=old.filter(x=>x.id===r.id&&paid(x)).map(x=>x.date.slice(0,7));
    r.end=[end,r.start||end,...keep].sort().pop();
    if(r.start>end&&!keep.length)r.reviewRetired=true;
   }
  }
 }
 for(const r of old){
  if(paid(r))continue;
  if(stop(r)){
   log.push('Retire '+r.date+' '+r.name+' '+money(r.amount));
   if(r.flexSource)d.reviewHidden=[...(d.reviewHidden||[]),r.key];
   else d.overrides[r.key]={...d.overrides[r.key],skipped:true};
  }
 }
 d.bills=d.bills.filter(r=>!r.reviewRetired);
 const insert=(name,date,amount,cat,isPaid=false,freq='once',day=Number(date.slice(-2)),end=date.slice(0,7))=>{
  if(typeof name!=='string'||!validDate(date)||!months.includes(date.slice(0,7))||!categories.includes(cat))throw Error('Invalid review row');
  const r={id:uid(),name,amount,cat,start:date.slice(0,7),end,freq,day};
  validateRule(r);d.bills.push(r);
  if(isPaid)d.paid[r.id+'-'+r.start+'-'+day]=true;
 };
 const seen=new Set();
 for(const x of p.rows){
  let k=x.name+'|'+x.date;if(seen.has(k))throw Error('Duplicate in review file');seen.add(k);
  let alias=p.plans.find(a=>a[0]===x.name)?.[3]||[normBill(x.name.split('·')[0])];
  if(x.paid&&old.some(r=>match(r,alias)&&r.date.startsWith(p.from)&&r.date!==x.date&&!alias.includes(p.weekly[0])&&num(r.amount)===x.amount)){
   log.push('Check posting date '+x.name);continue;
  }
  let prior=old.filter(r=>r.date===x.date&&match(r,alias)&&(!paid(r)||x.paid||num(r.amount)===x.amount));
  if(x.paid&&prior.length){
   let r=prior[0];
   if(prior.length===1&&num(r.amount)===x.amount)d.paid[r.key]=true;
   else log.push('Check existing '+x.date+' '+x.name);
   continue;
  }
  if(!x.paid&&prior.some(r=>paid(r)&&!seen.has('used'+r.key)&&seen.add('used'+r.key)))continue;
  insert(x.name,x.date,x.amount,x.cat,x.paid);
 }
 for(const [name,amount,day,aliases] of p.plans){
  let start=day>p.cutoff?p.from:months[1];
  let activeMonths=months.filter(m=>m>=start);
  let gaps=activeMonths.filter(m=>{
   let a=entries(d.bills,m,d).filter(r=>match(r,aliases));
   if(a.length>1||a.some(r=>num(r.amount)!==amount||r.freq==='weekly'))log.push('Check '+m+' '+name+' '+money(sum(a)));
   if(a.length>1&&day!==1&&a.every(r=>!r.flexSource&&num(r.amount)===amount&&r.date===a[0].date&&normBill(r.name)===normBill(a[0].name))){
    let keep=a.find(paid)||a[0];
    for(const r of a)if(r!==keep&&!paid(r))d.overrides[r.key]={...d.overrides[r.key],skipped:true};
   }
   if(a.length===1&&!paid(a[0])&&a[0].freq!=='weekly'&&a[0].freq!=='twice'&&!a[0].flexSource&&day!==1){
    let r=a[0];d.overrides[r.key]={...d.overrides[r.key],amount,name:name+' · est.'};
   }
   return !a.length;
  });
  const date=m=>m+'-'+String(day).padStart(2,'0');
  if(gaps.length===activeMonths.length)insert(name+' · est.',date(start),amount,'Other',false,'monthly',day,'');
  else for(const m of gaps)insert(name+' · est.',date(m),amount,'Other');
 }
 for(const r of d.bills){
  if(match(r,p.weekly)&&r.freq==='weekly')r.amount=p.rate;
  for(const [alias,a,b] of p.adjust)if(match(r,[alias])&&num(r.amount)===a&&r.freq==='monthly'&&r.start>p.from)r.amount=b;
 }
 for(const r of old)if(paid(r)&&!r.flexSource&&d.bills.find(b=>b.id===r.id)?.amount!==r.amount)d.overrides[r.key]={...d.overrides[r.key],amount:r.amount};
 const weekly=d.bills.filter(r=>match(r,p.weekly)&&r.freq==='weekly');
 for(const r of old)if(!paid(r)&&!r.flexSource){
   let a=p.adjust.find(([alias,v])=>match(r,[alias])&&num(r.amount)===v);
   if(a||match(r,p.weekly)&&num(r.amount)===Math.floor(p.rate))d.overrides[r.key]={...d.overrides[r.key],amount:a?a[2]:p.rate};
 }
 if(!weekly.length&&!old.some(r=>match(r,p.weekly)&&r.date.slice(0,7)>p.from)){
  insert(p.weekly[0]+' · estimated',months[1]+'-01',p.rate,'Debt',false,'weekly',5,'');
  for(let i=p.cutoff+1;i<=days(p.from);i++)if(weekday(p.from,i)===5&&!old.some(r=>match(r,p.weekly)&&r.date===p.from+'-'+i))insert(p.weekly[0]+' · estimated',p.from+'-'+i,p.rate,'Debt');
 }
 const final=months.flatMap(m=>entries(d.bills,m,d));
 for(const r of old.filter(paid))if(!final.some(x=>x.key===r.key&&x.amount===r.amount&&x.date===r.date))throw Error('Paid history conflict at '+r.date+' '+r.name);
 for(const r of final)if(!paid(r)&&final.some(x=>x.key!==r.key&&x.date===r.date&&normBill(x.name)===normBill(r.name)))log.push('Possible overlap '+r.date+' '+r.name);
 d.review={from:p.from,through:p.through,watch:p.watch.map(String),log};
 return d;
}
const priorReviewEntries=entries;
entries=function(rows,m,d=data){
 const result=priorReviewEntries(rows,m,d);
 return rows===d.bills&&d.reviewHidden?result.filter(r=>!d.reviewHidden.includes(r.key)):result;
};
/* Review-only cash forecast. Budget envelopes never create bank debits. */
function cashFlowKind(r){
 const n=normBill(r.name);
 if(/^(groceries|grocery|fuel|gas budget|emergency allowance)\b/.test(n))return 'essential';
 if(/^(personal spending|eating out|dining|cannabis|weed essentials|summer activities|extra summer activities|openai credits)\b/.test(n))return 'discretionary';
 if(/\b(flexible reserve|payoff estimate)\b/.test(n)||/\bklarna reserve\b/.test(n))return 'debtReserve';
 return 'bill';
}
function cashFlow(d,start,end,opening){
 let billCash=round(opening),allCash=billCash,rows=[],goals=0,arrears=[],payTotal=0;
 const group=b=>Object.fromEntries(['bill','essential','discretionary','debtReserve'].map(k=>[k,sum(b.filter(r=>cashFlowKind(r)===k))]));
 for(let m=shift(start.slice(0,7),-1);m<=end.slice(0,7);m=shift(m,1)){
  const c=calc(m,d);
  let monthBillCash=allCash;
  const unpaid=c.bills.filter(r=>!d.paid?.[r.key]);
  arrears.push(...unpaid.filter(r=>r.date<start));
  if(m<start.slice(0,7))continue;
  for(let day=1;day<=days(m);day++){
   const date=m+'-'+String(day).padStart(2,'0');
   if(date<start||date>end)continue;
   const bills=unpaid.filter(r=>r.date===date),pay=c.income.filter(r=>r.date===date&&!r.confirmed),g=group(bills);
   if(date===start){
    const a=group(arrears);
    for(const k of Object.keys(g))g[k]=round(g[k]+a[k]);
   }
   const total=round(Object.values(g).reduce((a,b)=>a+b,0));
   const monthBefore=round(monthBillCash-g.bill),before=round(billCash-g.bill),beforeAll=round(allCash-total),income=sum(pay);
   monthBillCash=round(monthBefore+income);billCash=round(before+income);allCash=round(beforeAll+income);payTotal=round(payTotal+income);
   const goal=day===days(m)?c.goal:0;goals=round(goals+goal);
   rows.push({date,...g,bills:date===start?[...arrears,...bills]:bills,pay,income,before,beforeAll,billCash,monthBefore,monthBillCash,allCash,goal});
  }
 }
 return {rows,arrears,goals,payTotal};
}
function outlook(d){
 const {from,watch,log}=d.review,now=today(),cash=d.cashSnapshot?.date===now?d.cashSnapshot:(d.review.anchor?.date===now?d.review.anchor:null);
 const known=!!cash&&Number.isFinite(Number(cash.amount)),opening=known?num(cash.amount):0;
 const start=now, end=shift(from,12)+'-'+String(days(shift(from,12))).padStart(2,'0');
 if(start>end)return '<p>This review period has ended. Use the current monthly budget.</p>';
 const f=cashFlow(d,start,end,opening),rows=f.rows;
 const fmt=n=>known?money(n):'Δ '+money(n);
 const line=s=>'<p style="overflow-wrap:anywhere">'+esc(s)+'</p>';
 const low=(key,rs=rows)=>rs.reduce((a,b)=>a[key]<=b[key]?a:b);
 let lowB=low('before'),lowA=low('beforeAll'),endB=low('billCash'),endA=low('allCash'),last=rows.at(-1);
 let html='';
 for(let m=start.slice(0,7);m<=end.slice(0,7);m=shift(m,1)){
  const rs=rows.filter(r=>r.date.startsWith(m)),c=calc(m,d),prev=rows.find(r=>r.date===shift(m,-1)+'-'+String(days(shift(m,-1))).padStart(2,'0'));
  const openingA=prev?.allCash??opening;
  let body=line('Opening carryover after prior planned spending: '+fmt(openingA))+line('Lowest bill-only balance this month before deposits: '+fmt(low('monthBefore',rs).monthBefore)+' · '+low('monthBefore',rs).date)+line('Full month plan: '+money(c.inc)+' income · '+money(c.out)+' expenses · savings target '+money(c.goal)+' (not automatically transferred).');
  let week=[];
  for(const r of rs){
   week.push(r);
   body+='<div style="border-bottom:1px solid currentColor;padding:8px 0"><strong>'+esc(r.date)+'</strong>'+line('Deposits '+money(r.income)+' · bills '+money(r.bill)+' · essential reserves '+money(r.essential)+' · discretionary '+money(r.discretionary)+' · debt reserves '+money(r.debtReserve))+line('End of day: month bills only '+fmt(r.monthBillCash)+' · all spending '+fmt(r.allCash))+
   (r.income?line('If debits post first: month bills only '+fmt(r.monthBefore)+' · all spending '+fmt(r.beforeAll)):'')+
   (r.bills.length?'<small>'+esc(r.bills.map(x=>x.name+' '+money(x.amount)+' ['+cashFlowKind(x)+']'+(x.dueDate?' (original due '+x.dueDate+')':'')).join(' · '))+'</small>':'')+
   (r.goal?line('Monthly savings target '+money(r.goal)+' · transfer not scheduled'):'')+'</div>';
   if(weekday(m,Number(r.date.slice(-2)))===0||r===rs.at(-1)){
    body+=line('Week low before deposits: month bills only '+fmt(low('monthBefore',week).monthBefore)+' · all spending '+fmt(low('beforeAll',week).beforeAll));week=[];
   }
  }
  html+='<details'+(m===start.slice(0,7)?' open':'')+'><summary>'+esc(m+' · end of day bills '+fmt(rs.at(-1).monthBillCash)+' · all spending '+fmt(rs.at(-1).allCash))+'</summary>'+body+'</details>';
 }
 return '<section style="min-width:0;overflow-wrap:anywhere">'+line(known?'Cash snapshot '+cash.date+': '+money(opening)+' (posted balance may differ from available cash).':'No current balance. Figures show changes from zero, not actual shortages. Update cash on Home.')+
 line('Scheduled bills include estimated renewal dates and pending cancellations. Essential, discretionary and flexible debt reserves are spending plans, not scheduled withdrawals. Arrears from current and previous month are included once. Monthly bill-only projections start with prior months’ full spending carryover. No automatic savings transfer or conditional refund is assumed.')+
 line('Lowest balance if only scheduled bills are paid throughout the review, before deposits: '+fmt(lowB.before)+' · '+lowB.date+'; end-of-day low '+fmt(endB.billCash)+' · '+endB.date)+
 '<div class="alert">'+esc('Lowest all-spending balance before deposits: '+fmt(lowA.beforeAll)+' · '+lowA.date+'; end-of-day low '+fmt(endA.allCash)+' · '+endA.date)+'</div>'+
 line('Ending all-spending '+fmt(last.allCash)+' · future savings targets '+money(f.goals)+' (not debited).')+html+
 '<details open><summary>Needs verification</summary>'+watch.map(line).join('')+'</details><details><summary>Replaced or flagged ('+log.length+')</summary>'+log.map(line).join('')+'</details></section>';
}

const moreBeforeReview=renderMore;
renderMore=()=>more==='menu'?'<section>'+title('No Surprises')+button(data.review?'View cash flow':'Import private review','review-file','primary')+'</section>'+moreBeforeReview():moreBeforeReview();
const routeBeforeReview=route;
route=function(s){
 if(s!=='review-file')return routeBeforeReview(s);
 if(data.review)return openModal('No Surprises',outlook(data));
 const base=structuredClone(data);
 openModal('Private review','<p>Save your current backup in Files. Choose that same backup below to verify recovery before applying changes.</p><button id="saveCopy" class="primary">Save backup</button><label>Current backup<input style="width:100%;min-width:0;max-width:100%;box-sizing:border-box" type="file" id="copyFile" accept=".json"></label><label>Review file<input style="width:100%;min-width:0;max-width:100%;box-sizing:border-box" type="file" id="planFile" accept=".json"></label><button id="previewPlan" class="primary">Preview changes</button>',v=>{
  v.querySelector('#saveCopy').onclick=exportBackup;
  v.querySelector('#previewPlan').onclick=async()=>{
   try{
    const read=async id=>{let f=$(id)?.files[0];if(!f||f.size>1500000)throw Error('Select both JSON files.');return JSON.parse(await f.text())};
    if(!same(await read('copyFile'),base))throw Error('Backup differs. Reopen and save a fresh backup.');
    let next=reconcileBudget(base,await read('planFile'));
    openModal('Review changes',outlook(next)+'<button class="primary wide" id="applyPlan">Apply to '+(mode==='local'?'demo':'household')+'</button>',v=>v.querySelector('#applyPlan').onclick=()=>change(n=>Object.assign(n,next),{base,close:true}));
   }catch(e){toast(e.message,true)}
  };
 });
};


U.startUpdates(VERSION,{busy:()=>busy||$('modal').open||!!$('password').value,onChange:()=>{const b=$('recovery-update');if(b)b.hidden=!U.state.waiting}});
$('recovery-update').onclick=()=>U.applyUpdate();
window.mccordReady=true;$('repair')?.remove();
