/* The original dated budget review (format budget-review-v1). Kept so an earlier review still opens.
   New corrections use corrections.js, and current forecasts come from engine.js. */
import {num,round,sum,money,shift,daysIn,dayOf,weekdayOf,validDate,validMonth,validateRule,categories,billRows,calc,norm} from './engine.js';
const uid=()=>crypto.randomUUID(),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Private, versioned budget reconciliation. The data file stays on the device until confirmed.
const normBill=norm;
function matchesBill(r,words){
 const s=' '+normBill(r.name)+' ';
 return words.some(w=>s.includes(' '+w+' '));
}
export function reconcileBudget(input,p){
 if(p.format!=='budget-review-v1'||!validMonth(p.from)||!validMonth(p.through)||shift(p.from,12)!==p.through)throw Error('Choose a private budget review file.');
 if(input.review?.from===p.from)throw Error('This review was already applied.');
 if(!input.bills.length||!input.income.length)throw Error('Load the existing household first.');
 const d=structuredClone(input),log=[],months=Array.from({length:13},(_,i)=>shift(p.from,i));
 d.overrides??={};d.car=0;d.carMonth='';
 const match=(r,w)=>matchesBill(r,w)&&(!/^dave /.test(normBill(r.name))||/advance|payoff|loan|app|repay|subscription|fee/.test(normBill(r.name))||!w.includes('dave'));
 const old=months.flatMap(m=>billRows(m,input));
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
   let a=billRows(m,d).filter(r=>match(r,aliases));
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
  for(let i=p.cutoff+1;i<=daysIn(p.from);i++)if(weekdayOf(dayOf(p.from,i))===5&&!old.some(r=>match(r,p.weekly)&&r.date===p.from+'-'+i))insert(p.weekly[0]+' · estimated',p.from+'-'+i,p.rate,'Debt');
 }
 const final=months.flatMap(m=>billRows(m,d));
 for(const r of old.filter(paid))if(!final.some(x=>x.key===r.key&&x.amount===r.amount&&x.date===r.date))throw Error('Paid history conflict at '+r.date+' '+r.name);
 for(const r of final)if(!paid(r)&&final.some(x=>x.key!==r.key&&x.date===r.date&&normBill(x.name)===normBill(r.name)))log.push('Possible overlap '+r.date+' '+r.name);
 d.review={from:p.from,through:p.through,watch:p.watch.map(String),log};
 return d;
}
/* Review-only cash forecast. Budget envelopes never create bank debits. */
function cashFlowKind(r){
 const n=normBill(r.name);
 if(/^(groceries|grocery|fuel|gas budget|emergency allowance)\b/.test(n))return 'essential';
 if(/^(personal spending|eating out|dining|cannabis|weed essentials|summer activities|extra summer activities|openai credits)\b/.test(n))return 'discretionary';
 if(/\b(flexible reserve|payoff estimate)\b/.test(n)||/\bklarna reserve\b/.test(n))return 'debtReserve';
 return 'bill';
}
export function cashFlow(d,start,end,opening){
 let billCash=round(opening),allCash=billCash,rows=[],goals=0,arrears=[],payTotal=0;
 const group=b=>Object.fromEntries(['bill','essential','discretionary','debtReserve'].map(k=>[k,sum(b.filter(r=>cashFlowKind(r)===k))]));
 for(let m=shift(start.slice(0,7),-1);m<=end.slice(0,7);m=shift(m,1)){
  const c=calc(m,d);
  let monthBillCash=allCash;
  const unpaid=c.bills.filter(r=>!d.paid?.[r.key]);
  arrears.push(...unpaid.filter(r=>r.date<start));
  if(m<start.slice(0,7))continue;
  for(let day=1;day<=daysIn(m);day++){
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
   const goal=day===daysIn(m)?c.goal:0;goals=round(goals+goal);
   rows.push({date,...g,bills:date===start?[...arrears,...bills]:bills,pay,income,before,beforeAll,billCash,monthBefore,monthBillCash,allCash,goal});
  }
 }
 return {rows,arrears,goals,payTotal};
}
export function outlook(d,now){
 const {from,watch,log}=d.review,cash=d.cashSnapshot?.date===now?d.cashSnapshot:(d.review.anchor?.date===now?d.review.anchor:null);
 const known=!!cash&&Number.isFinite(Number(cash.amount)),opening=known?num(cash.amount):0;
 const start=now, end=shift(from,12)+'-'+String(daysIn(shift(from,12))).padStart(2,'0');
 if(start>end)return '<p>This review period has ended. Use the current monthly budget.</p>';
 const f=cashFlow(d,start,end,opening),rows=f.rows;
 const fmt=n=>known?money(n):'Δ '+money(n);
 const line=s=>'<p style="overflow-wrap:anywhere">'+esc(s)+'</p>';
 const low=(key,rs=rows)=>rs.reduce((a,b)=>a[key]<=b[key]?a:b);
 let lowB=low('before'),lowA=low('beforeAll'),endB=low('billCash'),endA=low('allCash'),last=rows.at(-1);
 let html='';
 for(let m=start.slice(0,7);m<=end.slice(0,7);m=shift(m,1)){
  const rs=rows.filter(r=>r.date.startsWith(m)),c=calc(m,d),prev=rows.find(r=>r.date===shift(m,-1)+'-'+String(daysIn(shift(m,-1))).padStart(2,'0'));
  const openingA=prev?.allCash??opening;
  let body=line('Opening carryover after prior planned spending: '+fmt(openingA))+line('Lowest bill-only balance this month before deposits: '+fmt(low('monthBefore',rs).monthBefore)+' · '+low('monthBefore',rs).date)+line('Full month plan: '+money(c.inc)+' income · '+money(c.out)+' expenses · savings target '+money(c.goal)+' (not automatically transferred).');
  let week=[];
  for(const r of rs){
   week.push(r);
   body+='<div style="border-bottom:1px solid currentColor;padding:8px 0"><strong>'+esc(r.date)+'</strong>'+line('Deposits '+money(r.income)+' · bills '+money(r.bill)+' · essential reserves '+money(r.essential)+' · discretionary '+money(r.discretionary)+' · debt reserves '+money(r.debtReserve))+line('End of day: month bills only '+fmt(r.monthBillCash)+' · all spending '+fmt(r.allCash))+
   (r.income?line('If debits post first: month bills only '+fmt(r.monthBefore)+' · all spending '+fmt(r.beforeAll)):'')+
   (r.bills.length?'<small>'+esc(r.bills.map(x=>x.name+' '+money(x.amount)+' ['+cashFlowKind(x)+']'+(x.dueDate?' (original due '+x.dueDate+')':'')).join(' · '))+'</small>':'')+
   (r.goal?line('Monthly savings target '+money(r.goal)+' · transfer not scheduled'):'')+'</div>';
   if(weekdayOf(r.date)===0||r===rs.at(-1)){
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

