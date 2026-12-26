/* McCord Money calculation engine.
   Every screen, chart, alert and scenario gets its numbers from this file.
   No DOM, no storage, no network: the same input always gives the same output.
   Amounts are stored in dollars and added in whole cents. Dates are YYYY-MM-DD strings. */

// ---------- Money ----------
export const num=n=>Number(n)||0;
export const cents=n=>Math.round((num(n)+(num(n)<0?-1:1)*1e-9)*100);
export const round=n=>cents(n)/100||0;
export const add=(...a)=>a.reduce((s,n)=>s+cents(n),0)/100||0;
export const sum=(rows,f=r=>r.amount)=>rows.reduce((s,r)=>s+cents(f(r)),0)/100||0;
export const money=n=>num(n).toLocaleString('en-US',{style:'currency',currency:'USD'});

// ---------- Dates (household time is America/Chicago) ----------
export const TZ='America/Chicago';
export const chicagoDate=(at=new Date())=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(at).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day};
const utc=s=>Date.UTC(+s.slice(0,4),+s.slice(5,7)-1,+s.slice(8,10));
export const addDays=(s,n)=>new Date(utc(s)+n*864e5).toISOString().slice(0,10);
export const dayDiff=(a,b)=>Math.round((utc(b)-utc(a))/864e5);
export const weekdayOf=s=>new Date(utc(s)).getUTCDay();
export const daysIn=m=>new Date(Date.UTC(+m.slice(0,4),+m.slice(5,7),0)).getUTCDate();
export const monthIndex=m=>+m.slice(0,4)*12+ +m.slice(5,7)-1;
export const shift=(m,k)=>{const i=monthIndex(m)+k;return Math.floor(i/12)+'-'+String(i%12+1).padStart(2,'0')};
export const dayOf=(m,d)=>m+'-'+String(d).padStart(2,'0');
export const monthEnd=m=>dayOf(m,daysIn(m));
export const validMonth=m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m);
export const validDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&validMonth(d.slice(0,7))&&+d.slice(8)>=1&&+d.slice(8)<=daysIn(d.slice(0,7));
export const monthsBetween=(a,b)=>{const r=[];for(let m=a;m<=b&&r.length<1200;m=shift(m,1))r.push(m);return r};

// ---------- Record helpers ----------
export const blank=()=>({bills:[],income:[],paid:{},goal:0,opening:0,refund:0,refundMonth:'',car:0,carMonth:'',exit:''});
export const categories=['Housing','Transportation','Childcare','Utilities','Debt','Groceries','Lifestyle','Health','Other'];
export const norm=s=>String(s??'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export function category(r){
 if(r.cat)return r.cat;
 const n=r.name.toLowerCase();
 return /mortgage|rent/.test(n)?'Housing':/car|vehicle|gas|fuel/.test(n)?'Transportation':/daycare|childcare/.test(n)?'Childcare':/internet|utility|water|phone|electric|energy/.test(n)?'Utilities':/bankruptcy|loan|debt|credit/.test(n)?'Debt':/grocery|groceries/.test(n)?'Groceries':/gym|health|medical/.test(n)?'Health':/personal|eating|restaurant|entertainment/.test(n)?'Lifestyle':'Other';
}
/* What a planned outflow really is. An explicit kind always wins over the guess. */
export const kinds={bill:'Bill',installment:'Installment',debt:'Debt payment',essential:'Adjustable budget',discretionary:'Optional spending',savings:'Savings'};
export function kindOf(r){
 if(kinds[r.kind])return r.kind;
 const n=norm(r.name);
 if(/\b(savings|sinking fund|emergency fund)\b/.test(n))return 'savings';
 if(/\b(flexible|debt|zip|klarna|installments?) reserve\b/.test(n))return 'debt';
 if(/^(groceries|grocery|fuel|gas budget|emergency allowance)\b/.test(n)||r.cat==='Groceries')return 'essential';
 if(/^(personal spending|eating out|dining|cannabis|weed essentials|summer activities|extra summer activities)\b/.test(n))return 'discretionary';
 if(/\b(zip|klarna|affirm|afterpay|sezzle|installments?)\b/.test(n))return 'installment';
 if(/\b(bankruptcy|loan|credit card|american express|amex|advance|payoff|debt)\b/.test(n)||r.cat==='Debt')return 'debt';
 if(r.cat==='Lifestyle')return 'discretionary';
 return 'bill';
}
export const required=k=>k==='bill'||k==='installment'||k==='debt';
export const slot=(r,m,day)=>r.id+'-'+m+'-'+day;
export const active=(r,m)=>(!r.start||m>=r.start)&&(!r.end||m<=r.end);
export function dates(r,m){
 if(!active(r,m))return [];
 if(r.freq==='weekly')return Array.from({length:daysIn(m)},(_,i)=>i+1).filter(d=>weekdayOf(dayOf(m,d))===num(r.day));
 if(r.freq==='twice')return [1,15];
 if(r.freq==='once'&&m!==r.start)return [];
 if(num(r.every)>1&&r.freq==='monthly'){const from=r.anchor||r.start;if(from&&((monthIndex(m)-monthIndex(from))%r.every+ +r.every)%r.every)return []}
 return [Math.min(daysIn(m),Math.max(1,num(r.day)||1))];
}
const byDate=(a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name);
/* Occurrences of recurring rules in one month, with single-payment edits applied. */
export function occurrences(rows,m,d){
 return (rows||[]).flatMap(r=>dates(r,m).map(day=>{const key=slot(r,m,day);return {...r,cat:category(r),date:dayOf(m,day),key,...(d.overrides?.[key]||{})}})).filter(r=>!r.skipped).sort(byDate);
}
export function billRows(m,d){
 const plans=d.flexPayments||{},hidden=new Set(d.reviewHidden||[]);
 const moved=Object.entries(plans).flatMap(([key,p])=>{
  if(!p.parts.some(x=>x.date.slice(0,7)===m))return [];
  const source=occurrences(d.bills,p.month,d).find(r=>r.key===key);
  return source?p.parts.filter(x=>x.date.slice(0,7)===m).map(x=>({...source,key:x.key,date:x.date,amount:x.amount,dueDate:p.dueDate,flexSource:key})):[];
 });
 return [...occurrences(d.bills,m,d).filter(r=>!plans[r.key]),...moved].filter(r=>!hidden.has(r.key)).map(r=>({...r,kind:kindOf(r)})).sort(byDate);
}
export function incomeRows(m,d){
 const plan=d.payCalendar,result=[];
 const push=(r,item)=>{
  if(!r||r.skipped)return;
  const confirmed=!!d.received?.[r.key],actual=confirmed&&validDate(d.receivedDates?.[r.key]||'')?d.receivedDates[r.key]:null;
  const estimated=item?.estimate||r.date,date=actual||(confirmed?r.date:estimated);
  if(date.slice(0,7)===m)result.push({...r,confirmed,actual,estimated,official:item?.official,date});
 };
 // A deposit confirmed across a month boundary belongs to the month it arrived.
 const sources=new Set([m]);
 for(const [key,date] of Object.entries(d.receivedDates||{})){
  const source=key.match(/-(\d{4}-\d{2})-\d+$/)?.[1];
  if(source&&validMonth(source)&&d.received?.[key]&&String(date).startsWith(m+'-'))sources.add(source);
 }
 for(const source of sources)for(const r of occurrences(d.income,source,d)){
  if(plan?.items.some(x=>x.key===r.key))continue;
  if(plan?.ids.includes(r.id)&&source>=plan.start&&!d.received?.[r.key])continue;
  push(r);
 }
 for(const x of plan?.items||[]){
  const rule=d.income.find(r=>r.id===x.id);
  if(rule)push({...rule,cat:category(rule),key:x.key,date:x.originalDate||dayOf(x.source,x.day),...d.overrides?.[x.key]},x);
 }
 return result.sort(byDate);
}

// ---------- Private 2027 scenario file (existing feature) ----------
export function validateScenario(p){
 if(!p||p.version!==1||!Array.isArray(p.rows)||p.rows.length!==12)throw Error('Expected a complete 12-month scenario.');
 if(!Number.isFinite(p.opening)||p.opening<0||!Number.isFinite(p.refund)||p.refund<0)throw Error('Invalid starting balance or refund.');
 p.rows.forEach((r,i)=>{
  if(r.month!=='2027-'+String(i+1).padStart(2,'0')||!Array.isArray(r.income)||!Array.isArray(r.bills))throw Error('Invalid month.');
  for(const x of r.income)if(!validDate(x.date)||!x.date.startsWith(r.month)||!Number.isFinite(x.amount)||x.amount<0||typeof x.name!=='string')throw Error('Invalid income.');
  for(const x of r.bills)if(typeof x.name!=='string'||!Number.isFinite(x.amount)||x.amount<0||typeof x.optional!=='boolean')throw Error('Invalid expense.');
 });
 return p;
}
export function scenarioRows(p,kind){
 let balance=p.opening;
 return p.rows.map(r=>{
  const bills=r.bills.filter(b=>kind!=='essentials'||!b.optional).map(b=>({...b,amount:kind==='balanced'&&b.optional?round(b.amount*.7):b.amount})),inc=sum(r.income),out=sum(bills),net=add(inc,-out),before=balance;
  balance=add(balance,net,r.month==='2027-10'?p.refund:0);
  return {...r,bills,inc,out,net,before,balance};
 });
}
export function scenarioWeeks(r){
 const last=daysIn(r.month),starts=[1];
 for(let d=2;d<=last;d++)if(weekdayOf(dayOf(r.month,d))===3)starts.push(d);
 const windows=starts.map((d,i)=>({start:d,end:(starts[i+1]||last+1)-1})),funded=windows.filter(w=>weekdayOf(dayOf(r.month,w.start))===3),n=funded.length,total=sum(r.bills);
 return windows.map(w=>{const j=funded.indexOf(w),income=r.income.filter(x=>+x.date.slice(-2)>=w.start&&+x.date.slice(-2)<=w.end),budget=j<0?0:add(round(total*(j+1)/n),-round(total*j/n));return {...w,income:sum(income),budget,net:add(sum(income),-budget)}});
}

// ---------- Month totals ----------
export function goalFor(m,d){
 if(d.flexSavings===true&&m>='2027-01'){
  if(!d.privateScenario||m>'2027-06')return 0;
  return Math.max(0,scenarioRows(d.privateScenario,'balanced').find(x=>x.month===m)?.net||0);
 }
 return d.monthGoals?.[m]??num(d.goal);
}
const memo=new WeakMap();
/* Only published, never-again-modified data may be remembered. */
export const remember=d=>{memo.set(d,new Map());return d};
export function calc(m,d){
 const cache=memo.get(d);if(cache?.has(m))return cache.get(m);
 const bills=billRows(m,d),income=incomeRows(m,d);
 // A logged purchase uses up its budget line. It is not added on top of it.
 const spent={};for(const r of bills)if(r.expense&&r.envelope)spent[r.envelope]=add(spent[r.envelope]||0,r.amount);
 for(const r of bills)if(spent[r.key]){r.spent=spent[r.key];r.covered=Math.min(r.spent,num(r.amount))}
 const net=r=>add(r.amount,-(r.covered||0));
 const firm=income.filter(r=>r.confirmed||!r.tentative),inc=sum(firm),out=sum(bills,net),paid=sum(bills.filter(r=>d.paid?.[r.key]),net);
 const saved=add(sum(bills.filter(r=>r.kind==='savings'),net),sum((d.contributions||[]).filter(x=>x.date.startsWith(m)))),goal=goalFor(m,d),goalLeft=Math.max(0,add(goal,-saved));
 const left=add(inc,-out),transfers=sum((d.contributions||[]).filter(x=>x.date.startsWith(m)));
 const result={month:m,bills,income,inc,out,paid,unpaid:add(out,-paid),goal,goalLeft,saved,net:left,leftover:add(left,-transfers,-goalLeft),consumption:sum(bills.filter(r=>r.kind!=='savings'),net),confirmed:sum(income.filter(r=>r.confirmed)),pending:sum(firm.filter(r=>!r.confirmed)),tentative:sum(income.filter(r=>r.tentative&&!r.confirmed))};
 cache?.set(m,result);return result;
}
export const netAmount=r=>add(r.amount,-(r.covered||0));
export function allocations(c,d){
 const groups=[...new Set(c.income.filter(r=>r.confirmed||!r.tentative).map(r=>r.date))].map(date=>({date,checks:c.income.filter(r=>r.date===date),bills:[]})),prior=[],conflicts=[];
 for(const b of c.bills){
  const custom=d.assignments?.[b.key];let g=custom?groups.find(g=>g.date===custom&&g.date<=b.date):null;
  if(custom&&!g)conflicts.push(b);
  g||=groups.filter(g=>g.date<=b.date).at(-1);(g?g.bills:prior).push(b);
 }
 return {groups,prior,conflicts};
}

// ---------- Cash ----------
/* The bank's balance, minus what was already paid but had not come out of it, then what was recorded in the app after it was entered.
   cashSnapshot.waiting lists the payments the bank had not taken yet. Unmarking or removing one stops counting it.
   cashSnapshot.amount stays the full answer at the moment of saving, so a phone on an older version starts from the same number. */
const paidDate=p=>validDate(p.date||'')?p.date:String(p.at||'').slice(0,10);
export function cashNow(d,now){
 const s=d.cashSnapshot;if(!s||!Number.isFinite(Number(s.amount))||!validDate(s.date||''))return {known:false,amount:0,parts:[]};
 const after=x=>x&&!x.inBalance&&(s.at?String(x.at||'')>s.at:String(x.at||'').slice(0,10)>s.date);
 const parts=[],listed=Array.isArray(s.waiting)&&Number.isFinite(Number(s.posted))?s.waiting:null;
 const posted=num(s.posted??s.amount),pending=listed?num(s.pending):add(posted,-num(s.amount)),base=add(posted,-pending);
 for(const w of listed||[]){
  const id=String(w.ref).slice(2),saved=w.ref[0]==='c',p=saved?(d.contributions||[]).find(x=>x.id===id):d.payments?.[id];
  if(p?p.inBalance||after(p):!(w.old&&d.paid?.[id]&&!d.overrides?.[id]?.skipped))continue;
  parts.push({name:(saved?'Moved to ':'')+(p?.name||w.name),amount:-num(p?p.amount:w.amount),date:p?paidDate(p):w.date,waiting:true});
 }
 for(const p of Object.values(d.payments||{}))if(after(p))parts.push({name:p.name,amount:-num(p.amount),date:paidDate(p)});
 for(const p of Object.values(d.receipts||{}))if(after(p))parts.push({name:p.name,amount:num(p.amount),date:paidDate(p)});
 for(const p of d.contributions||[])if(after(p))parts.push({name:'Moved to '+p.name,amount:-num(p.amount),date:paidDate(p)});
 const age=dayDiff(s.date,now);
 return {known:true,posted,pending,base,amount:add(base,...parts.map(p=>p.amount)),parts,date:s.date,age,stale:age>3,old:age>10};
}
/* Money that went out in the last three weeks, for asking which of it the bank has not taken yet. fresh: likely still waiting. */
export function recentOut(d,now,days=21){
 const from=addDays(now,-days),held=new Set((d.cashSnapshot?.waiting||[]).map(w=>w.ref)),list=[];
 const put=(ref,name,amount,date,old)=>{const h=held.has(ref);if(cents(amount)>0&&date<=now&&(h||date>=from))list.push({ref,name,amount:round(amount),date,fresh:h||!old&&dayDiff(date,now)<=3,...(old?{old:true}:{})})};
 for(const [k,p] of Object.entries(d.payments||{}))if(p&&!p.inBalance)put('b:'+k,p.name,p.amount,paidDate(p));
 for(const p of d.contributions||[])if(p?.id&&!p.inBalance)put('c:'+p.id,p.name,p.amount,paidDate(p));
 // Marked paid before version 5 kept payment details. The bill's own date and amount stand in.
 for(const m of monthsBetween(from.slice(0,7),now.slice(0,7)))for(const r of calc(m,d).bills)if(d.paid?.[r.key]&&!d.payments?.[r.key])put('b:'+r.key,r.name,netAmount(r),r.date,true);
 return list.sort((a,b)=>b.date.localeCompare(a.date)||a.name.localeCompare(b.name));
}
/* Save what the bank shows. pick(item) says whether the bank has not taken it yet. */
export function cashSnapshot(d,now,at,{posted,pending=0},pick){
 const waiting=recentOut(d,now).filter(pick).map(({fresh,...w})=>w);
 return {amount:add(posted,-pending,...waiting.map(w=>-w.amount)),posted:round(posted),pending:round(pending),waiting,date:now,at};
}
const isEnvelope=r=>(r.kind==='essential'||r.kind==='discretionary')&&r.freq==='monthly'&&!r.flexSource;
/* A monthly budget is used day by day, not withdrawn at once. Totals stay exact to the cent. */
function spread(r,from){
 const end=monthEnd(r.date.slice(0,7)),n=dayDiff(r.date,end)+1,total=cents(r.amount),all=[];
 for(let i=0;i<n;i++)all.push({date:addDays(r.date,i),c:Math.floor(total*(i+1)/n)-Math.floor(total*i/n)});
 const left=all.filter(x=>x.date>=from);let cap=Math.max(0,total-cents(r.spent||0)),want=left.reduce((s,x)=>s+x.c,0);
 const use=Math.min(cap,want);let run=0,given=0;
 return left.map(x=>{run+=x.c;const upto=want?Math.floor(use*run/want):0,c=upto-given;given=upto;return {...r,date:x.date,amount:c/100,envelopeOf:r.amount}}).filter(x=>x.amount);
}
/* Unpaid amounts dated before the start: this month and last month. Used-up budgets are not debts. */
export function arrears(d,start){
 const m=start.slice(0,7);
 return [shift(m,-1),m].flatMap(x=>calc(x,d).bills).filter(r=>r.date<start&&!d.paid?.[r.key]&&(required(r.kind)||r.kind==='savings'&&r.date.startsWith(m)));
}
export function upcomingPay(d,start,days=62){
 return monthsBetween(start.slice(0,7),addDays(start,days).slice(0,7)).flatMap(m=>calc(m,d).income).filter(r=>!r.confirmed&&!r.tentative&&r.date>=start&&r.date<=addDays(start,days));
}

// ---------- The one forecast ----------
/* options: opening, savings ('none'|'end'|'start'), tentative, advances (override), and the what-if fields below. */
export function forecast(d,start,end,o={}){
 const items=[],late=[],put=(date,name,amount,kind,extra={})=>{if(cents(amount))items.push({date:date<start?start:date,name,amount:round(amount),kind,...extra})};
 const trim=r=>{
  if(o.essentialsOnly&&(r.kind==='discretionary'))return 0;
  if(o.noInstallments&&r.kind==='installment')return 0;
  if(o.endRules?.some(x=>x.id===r.id&&r.date.slice(0,7)>x.after))return 0;
  return (r.kind==='essential'||r.kind==='discretionary')&&o.cut?round(r.amount*(1-o.cut/100)):num(r.amount);
 };
 for(const r of arrears(d,start))put(start,r.name,trim(r),r.kind,{key:r.key,due:r.date,overdue:true,cat:r.cat,owner:r.owner});
 for(const m of monthsBetween(start.slice(0,7),end.slice(0,7))){
  const c=calc(m,d);
  for(const r of c.bills){
   if(d.paid?.[r.key])continue;
   for(const x of isEnvelope(r)?spread(r,start):[r]){if(x.date<start||x.date>end)continue;put(x.date,x.name,trim(x),x.kind,{key:r.key,cat:r.cat,owner:r.owner,envelope:isEnvelope(r)})}
  }
  for(const r of c.income){
   if(r.confirmed)continue;
   if(r.date<start){if(m===start.slice(0,7))late.push(r);continue}
   if(r.date>end||r.tentative&&!o.tentative)continue;
   if(o.stopIncome?.ids.includes(r.id)&&r.date>o.stopIncome.after)continue;
   const amount=o.setIncome?.id===r.id?o.setIncome.amount:o.incomePct&&o.incomePct.ids.includes(r.id)?round(r.amount*(1+o.incomePct.pct/100)):r.amount;
   put(r.date,r.name,amount,'income',{key:r.key,owner:r.owner,estimate:true,income:true});
  }
  const goal=o.savingsAmount!=null?o.savingsAmount:c.goalLeft,when=o.savings==='start'?dayOf(m,1):monthEnd(m);
  if((o.savings==='end'||o.savings==='start')&&when<=end&&!o.essentialsOnly)put(when,'Savings target',goal,'savings',{target:true});
  if(o.newIncome?.monthly>0)for(const [day,half] of [[15,Math.floor(cents(o.newIncome.monthly)/2)],[daysIn(m),Math.ceil(cents(o.newIncome.monthly)/2)]]){const x=dayOf(m,day);if(x>=o.newIncome.start&&x>=start&&x<=end)put(x,'New job take-home (what-if)',half/100,'income',{income:true,whatif:true})}
 }
 for(const [k,label] of [['refund','Retirement refund (estimate)']])if(o[k]?.amount>0&&o[k].date>=start&&o[k].date<=end)put(o[k].date,label,o[k].amount,'income',{income:true,oneTime:true,whatif:true});
 for(const x of o.extra||[])if(x.amount>0&&x.date>=start&&x.date<=end)put(x.date,x.name,x.amount,x.kind||'bill',{whatif:true,oneTime:true});
 for(const a of (d.debts||[]).filter(x=>x.advance)){
  const mode=o.advances&&a.advance.mode!=='paused'?o.advances:a.advance.mode,balance=num(a.amount);if(mode==='paused'||!balance)continue;
  let when=validDate(a.advance.next||'')&&a.advance.next>=start?a.advance.next:upcomingPay(d,addDays(start,1))[0]?.date||addDays(start,7);
  for(let n=0;when<=end&&n<400;when=addDays(when,num(a.advance.every)||7),n++){
   put(when,a.name+' repayment',add(balance,a.advance.fee||0),'debt',{advance:true,owner:a.owner});
   if(mode==='stop')break;
   put(when,a.name+' new advance (borrowed)',balance,'borrowed',{advance:true,owner:a.owner});
  }
 }
 const byDay=new Map();for(const x of items){if(!byDay.has(x.date))byDay.set(x.date,[]);byDay.get(x.date).push(x)}
 let balance=round(o.opening||0);const rows=[];
 for(let date=start;date<=end;date=addDays(date,1)){
  const all=byDay.get(date)||[],inflow=all.filter(x=>x.income),borrowed=sum(all.filter(x=>x.kind==='borrowed')),outs=all.filter(x=>!x.income&&x.kind!=='borrowed'),income=sum(inflow),out=sum(outs),opening=balance,low=add(opening,-out);
  balance=add(low,income,borrowed);
  rows.push({date,opening,items:all,income,borrowed,out,savings:sum(outs.filter(x=>x.kind==='savings')),low,close:balance});
 }
 const lowest=rows.reduce((a,b)=>b.low<a.low?b:a,rows[0]);
 return {start,end,opening:round(o.opening||0),rows,late,lowest,closing:balance,firstShort:rows.find(r=>r.low<0)||null,income:sum(rows,r=>r.income),out:sum(rows,r=>r.out),borrowed:sum(rows,r=>r.borrowed)};
}
/* The obligations between the last money in and the lowest point. */
export function causes(f,row=f.lowest){
 let i=f.rows.indexOf(row),j=i;while(j>0&&!f.rows[j-1].income)j--;
 const g={};for(const x of f.rows.slice(j,i+1).flatMap(r=>r.items))if(!x.income&&x.kind!=='borrowed')g[x.name]=add(g[x.name]||0,x.amount);
 return Object.entries(g).map(([name,amount])=>({name,amount})).sort((a,b)=>b.amount-a.amount);
}
export function byMonth(f){
 const g={};
 for(const r of f.rows){const m=r.date.slice(0,7),x=g[m]||={month:m,income:0,spending:0,savings:0,borrowed:0,oneTime:0,low:r.low,lowDate:r.date,close:0};
  x.income=add(x.income,r.income);x.savings=add(x.savings,r.savings);x.spending=add(x.spending,r.out,-r.savings);x.borrowed=add(x.borrowed,r.borrowed);x.oneTime=add(x.oneTime,sum(r.items.filter(i=>i.income&&i.oneTime)));x.close=r.close;if(r.low<x.low){x.low=r.low;x.lowDate=r.date}}
 return Object.values(g).map(x=>({...x,surplus:add(x.income,x.borrowed,-x.spending)}));
}
/* Weeks (Sunday to Saturday) or the stretches between paydays. */
export function periods(f,mode='week'){
 const out=[];let p;
 for(const r of f.rows){
  if(!p||(mode==='week'?weekdayOf(r.date)===0:r.income>0)){p={start:r.date,opening:r.opening,income:0,borrowed:0,required:0,installment:0,essential:0,discretionary:0,savings:0,low:r.low,items:[]};out.push(p)}
  p.end=r.date;p.close=r.close;p.income=add(p.income,r.income);p.borrowed=add(p.borrowed,r.borrowed);p.low=Math.min(p.low,r.low);
  for(const x of r.items){p.items.push(x);if(x.income||x.kind==='borrowed')continue;const k=x.kind==='installment'||x.kind==='essential'||x.kind==='discretionary'||x.kind==='savings'?x.kind:'required';p[k]=add(p[k],x.amount)}
 }
 return out;
}
/* Safe to spend: the smaller of what is left before payday and the lowest point in the next 30 days. */
export function safeToSpend(d,now){
 const cash=cashNow(d,now),cushion=num(d.cushion),next=upcomingPay(d,now,45),
  release=next.find(r=>!r.official&&r.date>now),cutoff=release?.date||addDays(now,14);
 const f=forecast(d,now,addDays(now,30),{opening:cash.amount}),before=f.rows.filter(r=>r.date<cutoff),items=before.flatMap(r=>r.items).filter(x=>!x.income&&x.kind!=='borrowed');
 const reserve=sum(items),untilPay=add(cash.amount,-reserve,-cushion),lookAhead=add(f.lowest.low,-cushion);
 return {cash,cushion,cutoff,release,nextPay:next[0]||null,reserve,items,untilPay,lookAhead,safe:Math.min(untilPay,lookAhead),limitedBy:lookAhead<untilPay?'ahead':'payday',forecast:f};
}

// ---------- The spending scale ----------
/* Three zones for one extra purchase today, on top of everything planned.
   Comfortable: every day keeps the cushion, even before that day's deposits land.
   Careful: no day ends below zero, but it uses the cushion or needs a check to arrive on time.
   Too much: at least one day ends below zero. */
export function spendingScale(d,now,s=safeToSpend(d,now)){
 const rows=s.forecast.rows.map(r=>({date:r.date,low:r.low,close:r.close,income:r.income})),tight=rows.reduce((a,b)=>b.low<a.low?b:a),end=rows.reduce((a,b)=>b.close<a.close?b:a);
 const comfortable=Math.max(0,round(s.safe)),limit=Math.max(comfortable,round(end.close),0);
 const everyday=sum(s.items.filter(x=>x.kind==='essential'||x.kind==='discretionary'));
 return {comfortable,limit,cushion:s.cushion,tight,end,rows,everyday,payday:s.release?.date||null,cutoff:s.cutoff,limitedBy:s.limitedBy,ready:s.cash.known&&!s.cash.old};
}
export function weigh(scale,amount){
 amount=round(Math.max(0,num(amount)));
 const level=amount<=scale.comfortable?'ok':amount<=scale.limit?'careful':'over',low=add(scale.tight.low,-amount),end=add(scale.end.close,-amount);
 const first=scale.rows.find(r=>add(r.low,-amount)<0)||null;
 const why=level==='ok'?'':level==='over'?'short':first?'timing':low<scale.cushion?'cushion':'estimate';
 return {amount,level,why,low,lowDate:scale.tight.date,end,endDate:scale.end.date,first:first&&{date:first.date,short:add(amount,-first.low)}};
}
/* The comfortable amount from each day on, using the same rule as today. Assumes nothing else extra is spent. */
export function roomAhead(d,now,days=75){
 const s=safeToSpend(d,now),f=forecast(d,now,addDays(now,days+30),{opening:s.cash.amount}),rows=f.rows;
 return rows.slice(0,days+1).map((r,i)=>{const low=Math.min(i?r.close:r.low,...rows.slice(i+1,i+31).map(x=>x.low));return {date:r.date,income:r.income,room:Math.max(0,i?add(low,-s.cushion):round(s.safe))}});
}

// ---------- Where the money goes ----------
/* Plain groups for the pictures. The order and the colors never change. */
export const groups={home:'Home',payoff:'Paying off',food:'Groceries',cars:'Cars & gas',us:'Personal',kids:'Kids',other:'Other',savings:'Savings'};
export function groupOf(r){
 const kind=kinds[r.kind]?r.kind:kindOf(r),cat=category(r),n=norm(r.name);
 if(kind==='savings')return 'savings';
 if(cat==='Groceries')return 'food';
 if(kind==='installment'||kind==='debt'||cat==='Debt')return 'payoff';
 // A child's care is about the child, even when it was filed under getting there.
 if(/\b(daycare|day care|childcare|child care|babysit\w*|diapers?|school lunch)\b/.test(n))return 'kids';
 const known={Housing:'home',Utilities:'home',Childcare:'kids',Transportation:'cars',Lifestyle:'us'}[cat];if(known)return known;
 if(/\b(electric|electricity|energy|power|water|sewer|trash|internet|broadband|phone|wireless|mobile|cable|comed|nicor|ameren|peoples gas|duke|xcel|dominion|verizon|t mobile|at t|cricket|xfinity|comcast|spectrum|cox)\b/.test(n))return 'home';
 if(/\b(fuel|gas|car|auto|vehicle|tolls?|parking)\b/.test(n))return 'cars';
 if(/\b(child|kids?)\b/.test(n))return 'kids';
 return kind==='discretionary'?'us':'other';
}
function flow(x,sources,items){
 const g={};for(const i of items){const k=groupOf(i);(g[k]||=[]).push({name:i.name,date:i.date,amount:i.amount,paid:!!i.paid,cat:i.cat,budget:!!i.envelope})}
 const merge=list=>{const o=[];for(const i of list){const p=i.budget&&o.find(q=>q.budget&&q.name===i.name);if(p){p.amount=add(p.amount,i.amount);p.until=i.date}else o.push({...i})}return o};
 const list=Object.keys(groups).filter(k=>g[k]).map(k=>({id:k,name:groups[k],amount:sum(g[k]),paid:sum(g[k].filter(i=>i.paid)),items:merge(g[k])})).filter(k=>k.amount>0);
 const into=sum(sources),out=sum(list),left=add(into,-out);
 return {...x,sources:sources.filter(q=>q.amount>0),groups:list,in:into,out,left:Math.max(0,left),short:Math.max(0,-left)};
}
/* One picture for each stretch between paychecks. Adds up exactly: start + pay = everything out + what stays. */
export function checkFlows(d,now,count=8){
 const cash=cashNow(d,now),list=periods(forecast(d,now,addDays(now,69),{opening:cash.amount}),'pay');
 return (list.length>1?list.slice(0,-1):list).slice(0,count).map((p,i)=>{
  const pay={};for(const x of p.items)if(x.income||x.kind==='borrowed')pay[x.name]=add(pay[x.name]||0,x.amount);
  const owed=p.opening<0?[{name:'Below zero at the start',date:p.start,amount:-p.opening,kind:'debt',cat:'Debt'}]:[];
  return flow({id:'c'+p.start,start:p.start,end:p.end,pay:p.income,first:!i,low:p.low},[{name:i?'Carried in':'In the account now',amount:Math.max(0,p.opening),kept:true},...Object.entries(pay).map(([name,amount])=>({name,amount}))],[...owed,...p.items.filter(x=>!x.income&&x.kind!=='borrowed')]);
 });
}
export function monthFlows(d,from,count=8){
 return Array.from({length:count},(_,i)=>shift(from,i)).map(m=>{
  const c=calc(m,d),pay={};for(const r of c.income)if(r.confirmed||!r.tentative)pay[r.name]=add(pay[r.name]||0,r.amount);
  return flow({id:'m'+m,month:m,pay:c.inc,goal:c.goalLeft},Object.entries(pay).map(([name,amount])=>({name,amount})),c.bills.map(r=>({...r,amount:netAmount(r),paid:d.paid?.[r.key]})));
 });
}
/* Loans, advances and installments by month, and what finishes along the way. */
export function loadAhead(d,from,count=9){
 const label=n=>String(n).split(' \u00b7 ')[0].trim(),fix=n=>/\badjust(ment|ed)?\b/.test(norm(n));
 const rows=Array.from({length:count},(_,i)=>shift(from,i)).map(m=>{const g={},seen=new Set();for(const r of calc(m,d).bills){if(!(num(r.amount)>0))continue;seen.add(norm(label(r.name)));if(groupOf(r)==='payoff')g[label(r.name)]=add(g[label(r.name)]||0,netAmount(r))}return {month:m,total:sum(Object.values(g),x=>x),items:g,seen,done:[]}});
 // Finished means that nothing from the same lender or store is planned later, under any name. Bookkeeping corrections are not debts.
 rows.forEach((r,i)=>{if(i<rows.length-1)r.done=Object.keys(r.items).filter(k=>!fix(k)&&!rows.slice(i+1).some(x=>[...x.seen].some(n=>n===norm(k)||n.startsWith(norm(k)+' ')||norm(k).startsWith(n+' '))))});
 return rows.map(({seen,...r})=>r);
}

// ---------- Installments, budgets, debts, goals ----------
export function installments(d,now){
 const g={};
 for(const m of monthsBetween(shift(now.slice(0,7),-6),shift(now.slice(0,7),14)))for(const r of calc(m,d).bills)if(r.kind==='installment'){
  const provider=r.provider||(norm(r.name).match(/\b(zip|klarna|affirm|afterpay|sezzle)\b/)?.[1]||'Other').replace(/^./,c=>c.toUpperCase()),k=r.planId||provider+'|'+(r.owner||'');
  const x=g[k]||={key:k,name:r.planName||provider+(r.owner?' · '+r.owner:''),provider,owner:r.owner||'',purchase:r.purchase||null,fees:r.fees||0,done:[],left:[]};
  (d.paid?.[r.key]?x.done:x.left).push(r);
 }
 const plans=Object.values(g).map(x=>({...x,remaining:sum(x.left),paid:sum(x.done),next:x.left[0]||null,finish:x.left.at(-1)?.date||null}));
 const left=plans.flatMap(p=>p.left),win=(a,b)=>sum(left.filter(r=>r.date>=addDays(now,a)&&r.date<addDays(now,b)));
 const months={};for(const r of left)months[r.date.slice(0,7)]=add(months[r.date.slice(0,7)]||0,r.amount);
 return {plans:plans.sort((a,b)=>b.remaining-a.remaining),remaining:sum(left),next30:win(-62,30),following30:win(30,60),months,finish:left.map(r=>r.date).sort().at(-1)||null};
}
export function envelopes(m,d){return calc(m,d).bills.filter(r=>isEnvelope(r)).map(r=>({key:r.key,name:r.name,amount:num(r.amount),spent:r.spent||0,left:add(r.amount,-(r.spent||0)),cat:r.cat,kind:r.kind}))}
export const debtNow=(x,now)=>x.daily&&x.asOf?add(x.amount,round(num(x.daily)*Math.max(0,dayDiff(x.asOf,now)))):num(x.amount);
/* Month-by-month payoff. Returns null when a needed rate or payment is missing. */
export function payoff(debts,extra=0,order='avalanche',limit=600){
 if(!debts.length||debts.some(x=>!(num(x.payment)>0)||x.rate==null||x.rate===''))return null;
 let list=debts.map(x=>({name:x.name,c:cents(x.amount),pay:cents(x.payment),rate:num(x.rate)/1200})),interest=0,n=0;const done=[],pool=list.reduce((s,x)=>s+x.pay,0)+cents(extra);
 while(list.some(x=>x.c>0)&&n<limit){
  n++;let left=pool;
  for(const x of list)if(x.c>0){const i=Math.round(x.c*x.rate);x.c+=i;interest+=i}
  for(const x of list)if(x.c>0){const p=Math.min(x.c,x.pay,left);x.c-=p;left-=p}
  for(const x of [...list].filter(x=>x.c>0).sort((a,b)=>order==='snowball'?a.c-b.c:b.rate-a.rate||a.c-b.c)){const p=Math.min(x.c,left);x.c-=p;left-=p}
  for(const x of list)if(x.c<=0&&!done.some(y=>y.name===x.name))done.push({name:x.name,month:n});
 }
 return n>=limit?{never:true}:{months:n,interest:interest/100,done};
}
export function goalPace(b,now){
 const left=Math.max(0,add(b.target,-b.amount)),days=validDate(b.date||'')?dayDiff(now,b.date):null;
 return {left,done:left===0&&num(b.target)>0,days,weekly:days>0?Math.ceil(cents(left)/Math.max(1,days/7))/100:null,monthly:days>0?Math.ceil(cents(left)/Math.max(1,days/30.4375))/100:null,late:days!==null&&days<=0&&left>0};
}
/* Rules with a known last month. */
export function endings(d,now,months=6){
 const m=now.slice(0,7),last=shift(m,months);
 return d.bills.filter(r=>r.freq!=='once'&&r.end&&r.end>=m&&r.end<=last&&kindOf(r)!=='savings'&&!d.bills.some(x=>x!==r&&norm(x.name)===norm(r.name)&&x.start>r.end)).map(r=>({name:r.name,end:r.end,monthly:sum(occurrences([r],r.end,d))})).filter(x=>x.monthly>0).sort((a,b)=>a.end.localeCompare(b.end));
}

// ---------- Grocery installment comparison ----------
/* Same food either way. 'direct' pays at the store; 'installments' splits each trip; 'phase' uses fewer splits each month. */
export function grocerySim({budget=0,every=7,parts=4,gap=14,fee=0,months=3,start}){
 const end=addDays(start,Math.round(months*30.4375)-1),perDay=budget*12/365.25,run=mode=>{
  const pays=[],trips=[];let fees=0;
  for(let day=start;day<=end;day=addDays(day,every)){
   const cost=round(perDay*every),month=Math.floor(dayDiff(start,day)/30.4375),share=mode==='direct'?0:mode==='phase'?Math.max(0,1-month/Math.max(1,months-1)):1,split=round(cost*share),direct=add(cost,-split);
   trips.push({date:day,cost});if(direct)pays.push({trip:day,date:day,amount:direct});
   if(split){fees=add(fees,fee);const c=cents(split);for(let p=0;p<parts;p++)pays.push({trip:day,date:addDays(day,p*gap),amount:add((Math.floor(c*(p+1)/parts)-Math.floor(c*p/parts))/100,p?0:fee)})}
  }
  const weeks=[];for(let w=start;w<=end;w=addDays(w,7)){const e=addDays(w,6);weeks.push({start:w,paid:sum(pays.filter(p=>p.date>=w&&p.date<=e)),owed:sum(pays.filter(p=>p.trip<=e&&p.date>e))})}
  return {mode,groceries:sum(trips,t=>t.cost),fees,paid:sum(pays.filter(p=>p.date<=end)),after:sum(pays.filter(p=>p.date>end)),peak:Math.max(...weeks.map(w=>w.owed)),weeks};
 };
 return ['direct','installments','phase'].map(run);
}

// ---------- What-if comparison ----------
export function measure(f,{from=null}={}){
 const all=byMonth(f),ms=from?all.filter(x=>x.month>=from):all,n=ms.length||1,avg=k=>round(sum(ms,x=>x[k])/n);
 const gap=ms.map(x=>add(x.spending,-x.income,x.oneTime,-x.borrowed)).filter(x=>x>0);
 return {months:all,income:round(sum(ms,x=>add(x.income,-x.oneTime))/n),spending:avg('spending'),savings:avg('savings'),surplus:round(sum(ms,x=>add(x.surplus,-x.oneTime))/n),low:f.lowest.low,lowDate:f.lowest.date,closing:f.closing,firstShort:f.firstShort?.date||null,gapMonths:gap.length,replacement:gap.length?Math.max(...gap):0};
}

// ---------- Checks and number tracing ----------
export function dataChecks(d,now){
 const out=[],m=now.slice(0,7),say=(title,detail,level='watch')=>out.push({title,detail,level});
 const span=monthsBetween(shift(m,-1),shift(m,3)),bills=span.flatMap(x=>calc(x,d).bills),pay=span.flatMap(x=>calc(x,d).income);
 const cash=cashNow(d,now);
 if(!cash.known)say('No cash balance entered','Forecasts start from zero, so a negative number is a change from today, not a real shortage.','urgent');
 else if(cash.stale)say('Cash balance is '+cash.age+' days old','Every forecast starts from it. Update it on Home.');
 const pairs=(rows,label)=>{const seen=new Map();for(const r of rows){if(r.expense)continue;const k=r.date+'|'+cents(r.amount)+'|'+norm(r.name).split(' ')[0],p=seen.get(k);if(p&&p.key!==r.key)say('Possible duplicate '+label+': '+r.name,r.date+' · '+money(r.amount)+' appears twice. If it is one payment, remove the extra.');else seen.set(k,r)}};
 pairs(bills,'bill');pairs(pay,'pay');
 for(const x of span){const c=calc(x,d),s=c.bills.filter(r=>r.kind==='savings');if(s.length&&c.goal)say('Savings appears as a bill and a goal in '+x,money(sum(s))+' of savings bills now counts toward the '+money(c.goal)+' goal. Version 4 subtracted both.')}
 const late=[...calc(shift(m,-1),d).income,...calc(m,d).income].filter(r=>!r.confirmed&&!r.tentative&&r.date<now);
 if(late.length)say(late.length+(late.length===1?' paycheck was':' paychecks were')+' never confirmed',money(sum(late))+' in total: '+late.map(r=>r.name+' '+r.date.slice(5)).join(', ')+'. They are left out of the forecast until you confirm they arrived.');
 for(const r of upcomingPay(d,now,4))say('Did this arrive early? '+r.name,money(r.amount)+' is expected '+r.date+'. If it is already in your balance, confirm it so it is not counted twice.');
 for(const a of (d.debts||[]).filter(x=>x.advance&&x.advance.mode!=='paused'))for(const r of bills)if(r.date>=now&&!d.paid?.[r.key]&&norm(r.name).split(' ').includes(norm(a.name).split(' ')[0])&&/advance|payoff|repay|loan/.test(norm(r.name)))say('Advance may be counted twice: '+a.name,'It is tracked under Debts and also as the bill "'+r.name+'" on '+r.date+'.');
 for(const x of span){const c=calc(x,d).bills.filter(r=>!d.paid?.[r.key]),a=c.filter(r=>/\breserve\b/.test(norm(r.name))&&r.kind==='debt'),b=c.filter(r=>r.kind==='installment');if(a.length&&b.length)say('Installments may be counted twice in '+x,money(sum(a))+' is set aside as a reserve, and '+money(sum(b))+' of actual installments is also listed. Remove the reserve if it covers the same payments.')}
 const old=monthsBetween(shift(m,-12),shift(m,-2)).flatMap(x=>calc(x,d).bills).filter(r=>!d.paid?.[r.key]&&required(r.kind));
 if(old.length)say(old.length+' older bills were never marked paid',money(sum(old))+' dated before '+shift(m,-1)+'. These are not counted in any forecast. Mark them paid if they were.','info');
 return out;
}
/* Which calculation produces a number someone remembers seeing? */
export function traceNumber(d,now,target){
 const list=[],put=(label,value)=>list.push({label,value:round(value),off:Math.abs(cents(Math.abs(value))-cents(Math.abs(target)))/100}),cash=cashNow(d,now).amount;
 for(const m of monthsBetween(shift(now.slice(0,7),-1),shift(now.slice(0,7),4))){
  const c=calc(m,d),raw=sum(c.bills),inc=add(c.inc,c.tentative);
  put(m+': income − bills',c.net);put(m+': income − bills − savings (now)',c.leftover);put(m+': version 4 “after bills & savings goal”',add(inc,-raw,-c.goal));put(m+': unpaid bills',c.unpaid);
 }
 const end=monthEnd(shift(now.slice(0,7),2));
 for(const [on,opening] of [['from your balance',cash],['from zero',0]])for(const s of ['none','end','start'])for(const a of [null,'stop']){
  const f=forecast(d,now,end,{opening,savings:s,advances:a});
  for(const m of byMonth(f))put('Forecast low on '+m.lowDate+' '+on+(s==='none'?', no savings transfer':', savings at month '+s)+(a?', advances paid off':''),m.low);
 }
 return list.sort((a,b)=>a.off-b.off);
}

// ---------- Alerts ----------
export function insights(d,now){
 const out=[],say=(level,title,detail,go)=>out.push({level,title,detail,go}),s=safeToSpend(d,now),m=now.slice(0,7),c=calc(m,d),day=x=>new Date(utc(x)).toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric'});
 const horizon=addDays(now,60),f=forecast(d,now,horizon,{opening:s.cash.amount}),fs=forecast(d,now,horizon,{opening:s.cash.amount,savings:'end'});
 if(!s.cash.known)say('urgent','Enter your cash balance','Until then, Home cannot tell you what is safe to spend.','os-cash');
 else{
  if(f.firstShort){const why=causes(f,f.firstShort).slice(0,3).map(x=>x.name+' '+money(x.amount)).join(', ');say('urgent','Short by '+money(-f.lowest.low)+' at the lowest point, '+day(f.lowest.date),'The balance first drops below zero on '+day(f.firstShort.date)+'. Main causes: '+why+'.','forecast')}
  else if(fs.firstShort)say('watch','The full savings target does not fit yet','Bills are covered, but moving the whole target would take cash below zero by '+day(fs.firstShort.date)+'. The most you could move and stay above zero is about '+money(Math.max(0,add(f.lowest.low)))+'.','forecast');
  else say('good','Bills are covered for 60 days','The lowest projected balance is '+money(f.lowest.low)+' on '+day(f.lowest.date)+'.','forecast');
  if(s.cash.stale)say('watch','Your balance is '+s.cash.age+' days old','Update it so the numbers stay right.','os-cash');
 }
 const over=arrears(d,now);if(over.length)say('urgent',over.length+(over.length===1?' bill is':' bills are')+' past due or not marked paid',money(sum(over))+' in total. Mark any you already paid.','os-overdue');
 if(f.late.length)say('watch','Confirm '+[...new Set(f.late.map(r=>r.name))].join(' and '),money(sum(f.late))+' was expected already. It is not counted until confirmed.','os-pay');
 for(const e of envelopes(m,d))if(e.spent>=e.amount*.8&&e.amount)say(e.spent>e.amount?'urgent':'watch',e.name+(e.spent>e.amount?' is over budget':' is almost used up'),money(e.spent)+' of '+money(e.amount)+' logged this month.','budget');
 const i=installments(d,now);if(i.remaining){if(i.following30>i.next30)say('watch','Installments are rising',money(i.next30)+' due in the next 30 days, then '+money(i.following30)+' in the 30 after that.','installments');else say('info','Installments owed: '+money(i.remaining),money(i.next30)+' in the next 30 days. Last payment '+day(i.finish)+'.','installments')}
 for(const x of (d.debts||[]).filter(x=>x.advance&&num(x.amount)>0))say(x.advance.mode==='paused'?'watch':'info',x.advance.mode==='paused'?x.name+' is still owed':x.name+' advance: '+(x.advance.mode==='stop'?'paying off':'repeating'),x.advance.mode==='paused'?money(x.amount)+' stays a debt. No withdrawals are in the forecast.':x.advance.mode==='stop'?money(add(x.amount,x.advance.fee||0))+' leaves your cash once.':'Each cycle costs '+money(x.advance.fee||0)+' and keeps '+money(x.amount)+' owed.','debts');
 for(const x of endings(d,now))say('info',x.name+' is planned to end in '+x.end,'That would free about '+money(x.monthly)+' a month. Projected, not confirmed.','reports');
 if(c.goal>0){const left=c.goalLeft;say(left?'info':'good',left?money(left)+' left to reach this month’s savings target':'Savings target reached',money(c.saved)+' of '+money(c.goal)+' recorded.','goals')}
 if(c.tentative)say('info',money(c.tentative)+' of possible income is not counted','It joins the budget when you confirm it arrived.','os-paydays');
 const p=calc(shift(m,-1),d),cat=x=>x.bills.reduce((a,r)=>(a[r.cat]=add(a[r.cat]||0,netAmount(r)),a),{}),now1=cat(c),was=cat(p);
 const up=Object.keys(now1).filter(k=>was[k]>0&&now1[k]-was[k]>=50&&now1[k]>was[k]*1.15).sort((a,b)=>(now1[b]-was[b])-(now1[a]-was[a]))[0];
 if(up)say('info',up+' is up from last month',money(was[up])+' to '+money(now1[up])+' planned.','reports');
 const top=Object.entries(now1).sort((a,b)=>b[1]-a[1])[0];if(top&&c.inc>0)say('info',top[0]+' takes '+Math.round(top[1]/c.inc*100)+'% of this month’s income',money(top[1])+' of '+money(c.inc)+'.','reports');
 for(const w of [...(d.watch||[])])say('info','To confirm: '+w.text,w.detail||'','checks');
 const order={urgent:0,watch:1,good:2,info:3};return out.sort((a,b)=>order[a.level]-order[b.level]);
}

// ---------- Safe edits ----------
/* Change a schedule from one month onward. Anything already paid or received keeps its amount and date. */
export function editRule(n,kind,id,next,uid){
 const list=n[kind],i=list.findIndex(r=>r.id===id);if(i<0)throw Error('Schedule not found.');
 const old=list[i],from=next.start,splitting=from>(old.start||'1900-01'),marks=kind==='bills'?n.paid:n.received,settled=new Set();
 for(const k of Object.keys(marks||{}))if(marks[k]&&k.startsWith(id+'-'))settled.add(k);
 for(const [k,p] of Object.entries(n.flexPayments||{}))if(k.startsWith(id+'-')&&p.parts.some(x=>n.paid?.[x.key]))settled.add(k);
 const read=k=>k.slice(id.length+1).match(/^(\d{4}-\d{2})-(\d+)$/),lost=[];
 // Read history before anything changes.
 const kept=[...settled].map(k=>{const x=read(k);if(!x)return null;const row=occurrences([old],x[1],n).find(r=>r.key===k);return row&&{key:k,month:x[1],day:+x[2],row}}).filter(x=>x&&(x.month>=from||!splitting));
 const rule={...next,id:splitting?uid():id};
 if(num(old.every)>1&&num(rule.every)===num(old.every)&&!rule.anchor)rule.anchor=old.anchor||old.start;
 if(splitting){list[i]={...old,end:shift(from,-1)};list.push(rule)}else list[i]=rule;
 const move=(map,a,b)=>{if(n[map]&&a in n[map]&&a!==b){n[map][b]=n[map][a];delete n[map][a]}};
 const used=new Set();
 for(const h of kept){
  const days=dates(rule,h.month),free=days.filter(d=>!used.has(h.month+d)),day=free.includes(h.day)?h.day:rule.freq==='monthly'||rule.freq==='once'?free[0]:undefined;
  let key;
  if(day!==undefined){used.add(h.month+day);key=slot(rule,h.month,day)}
  else{const once={...old,id:uid(),freq:'once',start:h.month,end:h.month,day:h.day};delete once.every;delete once.anchor;n[kind].push(once);key=slot(once,h.month,h.day);lost.push(key)}
  for(const map of ['paid','payments','received','receivedDates','receipts','assignments','flexPayments'])move(map,h.key,key);
  for(const p of Object.values(n.flexPayments||{}))for(const x of p.parts)if(x.key===h.key){x.key=key}
  if(n.reviewHidden)n.reviewHidden=n.reviewHidden.map(k=>k===h.key?key:k);
  for(const w of n.cashSnapshot?.waiting||[])if(w.ref==='b:'+h.key)w.ref='b:'+key;
  n.overrides??={};const o=n.overrides[h.key]||{};if(key!==h.key)delete n.overrides[h.key];
  n.overrides[key]={...o,name:h.row.name,amount:num(h.row.amount),date:h.row.date,...(kind==='bills'?{cat:h.row.cat}:{})};
 }
 // Unpaid edits and split plans follow the schedule when the same slot still exists.
 if(splitting)for(const map of ['overrides','assignments','flexPayments'])for(const k of Object.keys(n[map]||{})){
  if(!k.startsWith(id+'-')||settled.has(k))continue;const x=read(k);if(!x||x[1]<from)continue;
  const key=slot(rule,x[1],x[2]);if(!dates(rule,x[1]).includes(+x[2]))continue;
  move(map,k,key);if(map==='flexPayments')for(const p of n.flexPayments[key].parts)if(p.key===k)p.key=key;
 }
 return rule;
}
export function endRule(n,kind,id,after){
 const r=n[kind].find(x=>x.id===id);if(!r)throw Error('Schedule not found.');
 const marks=kind==='bills'?n.paid:n.received,last=Object.keys(marks||{}).filter(k=>marks[k]&&k.startsWith(id+'-')).map(k=>k.slice(id.length+1,id.length+8)).filter(validMonth).sort().at(-1);
 if(last&&last>after)throw Error('A later payment is already recorded in '+last+'. End the schedule in that month or later.');
 r.end=after;return r;
}
export function validateRule(r){
 if(!r.name?.trim()||r.name.length>100||!Number.isFinite(r.amount)||r.amount<0||r.amount>1e7||!validMonth(r.start)||r.end&&(!validMonth(r.end)||r.end<r.start)||!Number.isInteger(r.day)||!['weekly','monthly','twice','once'].includes(r.freq)||r.freq==='weekly'&&(r.day<0||r.day>6)||r.freq!=='weekly'&&(r.day<1||r.day>31))throw Error('Check the name, amount, and schedule dates.');
 return r;
}
/* Adding fields only. Nothing older is rewritten, so either phone can be on either version. */
export const SCHEMA=5;
export function validBackup(x){
 const obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
 if(!obj(x)||!Array.isArray(x.bills)||!Array.isArray(x.income)||!obj(x.paid))throw Error('This is not a McCord Money backup.');
 if(num(x.schema)>SCHEMA)throw Error('This backup came from a newer version. Update the app first.');
 for(const k of ['overrides','assignments','received','receivedDates','receipts','payments','monthGoals','flexPayments'])if(x[k]!==undefined&&!obj(x[k]))throw Error('Invalid backup: '+k+'.');
 for(const k of ['buckets','debts','assets','activity','contributions','watch'])if(x[k]!==undefined&&!Array.isArray(x[k]))throw Error('Invalid backup: '+k+'.');
 for(const p of Object.values(x.flexPayments||{}))if(!Array.isArray(p?.parts)||p.parts.some(y=>!validDate(y.date||'')))throw Error('Invalid payment plan in backup.');
 const ids=new Set();
 for(const r of [...x.bills,...x.income]){if(!r?.id||typeof r.name!=='string'||!Number.isFinite(Number(r.amount)))throw Error('Invalid payment in backup.');if(ids.has(r.id))throw Error('The backup has a repeated record.');ids.add(r.id)}
 return {...blank(),...x};
}
export function canonical(v){if(Array.isArray(v))return v.map(canonical);if(v!==null&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));return v}
export const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
