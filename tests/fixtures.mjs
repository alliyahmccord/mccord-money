/* Made-up household. No value here is a real record. */
export const household=()=>({
 bills:[
  {id:'rent',name:'Example mortgage',amount:1000,freq:'monthly',day:1,start:'2026-10',end:'',cat:'Housing'},
  {id:'care',name:'Example daycare',amount:100,freq:'weekly',day:5,start:'2026-10',end:'',cat:'Childcare'},
  {id:'food',name:'Groceries',amount:310,freq:'monthly',day:1,start:'2026-10',end:'',cat:'Groceries'},
  {id:'plan13',name:'Example court plan',amount:400,freq:'monthly',day:12,start:'2026-10',end:'2027-02',cat:'Debt'},
  {id:'zip1',name:'Zip',amount:25,freq:'once',day:7,start:'2027-01',end:'2027-01',cat:'Debt'},
  {id:'gym',name:'Example gym',amount:33.33,freq:'monthly',day:31,start:'2026-10',end:'',cat:'Health'}],
 income:[
  {id:'teach',name:'Example teaching',amount:1500,freq:'twice',day:1,start:'2026-10',end:''},
  {id:'week',name:'Example rail',amount:300,freq:'weekly',day:3,start:'2026-10',end:''}],
 paid:{'rent-2026-11-1':true,'rent-2026-12-1':true,'plan13-2026-12-12':true,'care-2026-12-4':true},
 overrides:{'care-2026-12-4':{amount:95},'food-2026-11-1':{amount:290}},
 goal:500,opening:1000,openingMonth:'2026-10',refund:4321,refundMonth:'2027-11',car:0,carMonth:'',exit:'2027-05-14',
 received:{'week-2026-12-2':true},receivedDates:{'week-2026-12-2':'2026-12-01'},
 buckets:[{name:'Example console',amount:20,target:120}],debts:[{name:'Example loan',amount:900,target:1200}],assets:[{name:'Example savings',amount:700}]});
