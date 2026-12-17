'use strict';

const $=i=>document.getElementById(i);
const el=(t,a={},...kids)=>{
  const e=document.createElement(t);
  for(const[k,v]of Object.entries(a)){
    if(v==null||v===false)continue;
    if(k==='class')e.className=v;
    else if(k==='style'&&typeof v==='object')Object.assign(e.style,v);
    else if(k.startsWith('on'))e[k]=v;
    else e.setAttribute(k,v===true?'':v);
  }
  for(const k of kids.flat())if(k!=null)e.append(k);
  return e;
};
const fill=(id,...k)=>$(id).replaceChildren(...k.flat().filter(x=>x!=null));
const esc=s=>String(s).replace(/[<>&]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]));

const TABS={
  overview:'Overview',
  stock:'Stock',
  mood:'Mood',
  news:'News',
  tests:'Model tests',
  audit:'Data audit',
  korean:'Korean model'
};

const A=Object.fromEntries(D.assets.map(a=>[a.symbol,a]));
const ASSET_IDX=Object.fromEntries(D.assets.map((a,i)=>[a.symbol,i]));
const ENG={lexicon:'Word list',xlmr:'XLM-R',finbert:'FinBERT',nli:'NLI',bge:'BGE-M3',forum:'XLM-R + BGE-M3',finetuned:'Fine-tuned'};

const SEG={
  ex:{all:'Both exchanges',HKEX:'Hong Kong',KRX:'Korea'},
  h:{hour:'Next hour',day:'Next close'},
  days:{1:'24 hours',3:'3 days',5:'5 days',10:'All 10 days'},
  range:{'10d':'10 days, hourly','1m':'1M','3m':'3M','6m':'6M','1y':'1Y','2y':'2Y'},
  step:{day:'By day',hour:'By hour'},
  heatKind:{posts:'Forum posts',news:'News'},
  heatWhat:{mood:'Mood',count:'Number'},
  who:{a:'Price only',b:'Price + sentiment'},
  split:{test:'Test posts',dev:'Development posts'},
  cmpMode:{price:'Price change %',mood:'Mood'}
};
const LAB={ex:'Exchange',h:'Predicting',days:'Posts and news from'};

const pct=(v,d=2)=>v==null?'–':sign(v,d)+'%';
const num=v=>v==null?'–':v.toLocaleString('en');
const sign=(v,d=2)=>{
  if(v==null)return'–';
  const t=Math.abs(v).toFixed(d);
  return(+t===0?'':v>0?'+':'−')+t;
};
const krw=s=>A[s].currency==='KRW';
const money=(v,s)=>v==null?'–':v.toLocaleString('en',{minimumFractionDigits:krw(s)?0:2,maximumFractionDigits:krw(s)?0:2});
const cap=s=>s?s[0].toUpperCase()+s.slice(1):'';
const hz=h=>h==='hour'?'next hour':'next close';
const exName=x=>x==='HKEX'?'Hong Kong':'Korea';
const dayName=(d,y)=>new Date(d.slice(0,10)+'T00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:y?'numeric':undefined,timeZone:'UTC'});

const END=D.mood.reduce((m,r)=>r[2]>m?r[2]:m,'');
const shift=(t,d)=>{const x=new Date(t.replace(' ','T')+'Z');x.setUTCDate(x.getUTCDate()-d);return x.toISOString().slice(0,16).replace('T',' ')};
const PERIOD={1:'last 24 hours',3:'last 3 days',5:'last 5 days',10:'all 10 days'};

const S={
  tab:'overview',
  ex:'all',
  h:'hour',
  days:'10',
  stock:D.assets[0].symbol,
  sessionStock:D.assets[0].symbol,
  metric:'sentiment',
  range:'3m',
  step:'day',
  heatKind:'posts',
  heatWhat:'mood',
  signal:'2',
  who:'b',
  run:'now',
  split:'test',
  engMetric:'accuracy',
  engPick:D.engine.ko,
  cmpMode:'price',
  cmp:null,
  sort:['posts',-1]
};

const inEx=x=>S.ex==='all'||S.ex===x;
const assets=()=>D.assets.filter(a=>inEx(a.exchange));
const EX=()=>Object.keys(D.exchanges).filter(inEx);
const FROM=()=>S.days==='10'||!END?'':shift(END,+S.days);

// Same Bayesian shrinkage rule as the model: pull small samples toward zero.
const agg=(kind,sym,toDate)=>{
  let n=0,t=0;
  const f=FROM();
  for(const r of D.mood){
    if(r[0]===kind&&r[1]===sym&&r[2]>f&&(!toDate||r[2].slice(0,10)<=toDate)){
      n+=r[3];
      t+=r[4];
    }
  }
  return{n,mood:n?t/(n+5):null};
};

const overallMood=(sym,toDate)=>{
  const p=agg('posts',sym,toDate);
  if(p.n>0)return{mood:p.mood,n:p.n,src:'posts'};
  const n=agg('news',sym,toDate);
  return{mood:n.mood,n:n.n,src:'news'};
};

const word=m=>m==null?'':m>D.edge?'Bullish':m<-D.edge?'Bearish':'Neutral';

const METRICS={
  sentiment:['Overall mood','Forum mood where posts exist, otherwise news mood (−1 to +1)',a=>overallMood(a.symbol).mood,v=>sign(v),true],
  mood:['Forum mood','Average score of posts, from −1 (bearish) to +1 (bullish)',a=>agg('posts',a.symbol).mood,v=>sign(v),true],
  newsmood:['News mood','Average score of articles, from −1 (bearish) to +1 (bullish)',a=>agg('news',a.symbol).mood,v=>sign(v),true],
  posts:['Forum posts','Number of forum posts',a=>agg('posts',a.symbol).n||null,v=>num(v),false],
  votes:['Reader votes','Share of AAStocks reader votes that are bullish (Hong Kong)',a=>a.bullish_share==null?null:a.bullish_share*100,v=>v.toFixed(0)+'%',false],
  ret:['5-session price change','Price now against 5 sessions ago',a=>a.ret5,v=>pct(v,1),true],
  move:['Predicted move','Predicted move, next hour or next close',a=>a[S.h+'_move_pct'],v=>pct(v),true]
};

const KEEP={tab:TABS,ex:SEG.ex,h:SEG.h,days:SEG.days,stock:A,metric:METRICS,range:SEG.range};
for(const[k,v]of new URLSearchParams(location.hash.slice(1))){
  if(Object.hasOwn(KEEP,k)&&Object.hasOwn(KEEP[k],v))S[k]=v;
}
S.sessionStock=S.stock;

const initials=name=>{
  const parts=String(name).trim().split(/\s+/).filter(Boolean);
  if(parts.length>=2)return(parts[0][0]+parts[1][0]).toUpperCase();
  return String(name).slice(0,2).toUpperCase();
};

function logo(sym,size=36){
  const a=A[sym],src=(D.logos||{})[sym];
  const sty={width:size+'px',height:size+'px',fontSize:Math.round(size*.36)+'px'};
  if(src){
    const img=document.createElement('img');
    img.src=src;
    img.alt=a?a.name:sym;
    return el('span',{class:'stk-badge has-logo',style:sty},img);
  }
  const col=typeof colorOf==='function'?colorOf(sym):'#55FFCC';
  return el('span',{class:'stk-badge',style:{...sty,background:col,color:'#0B0F19'}},initials(a?a.name:sym));
}

const table=(head,rows)=>el('table',{},
  el('thead',{},el('tr',{},head.map(h=>{
    const[t,c,k]=Array.isArray(h)?h:[h];
    return el('th',{class:c,scope:'col','aria-sort':k&&S.sort[0]===k?(S.sort[1]>0?'ascending':'descending'):null},
      k?el('button',{'data-sort':k,onclick:()=>{S.sort=[k,S.sort[0]===k?-S.sort[1]:-1];draw();document.querySelector(`[data-sort=${k}]`)?.focus()}},t):t);
  }))),
  el('tbody',{},rows)
);
const td=(v,c,sm,smc)=>el('td',{class:c},v,sm?el('small',{class:smc},sm):null);
const band=(lo,hi,f)=>lo==null?null:f(lo)+' to '+f(hi);
