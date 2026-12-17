'use strict';

let shown=[];

function newsTable(rows,withStock=true){
  if(!rows.length)return el('p',{class:'sub'},'No articles match.');
  return table(
    [withStock?'Stock':null,'Headline','Date',['Mood','n']].filter(Boolean),
    rows.map(r=>el('tr',{},
      withStock?td(el('div',{class:'cell-stk'},logo(r.s,24),el('span',{},A[r.s].name)),'w'):null,
      td(r.url?el('a',{href:r.url,target:'_blank',rel:'noopener noreferrer'},r.title):r.title,'wide',r.site),
      td(r.timed?r.at:r.at.slice(0,10),'w'),
      td(el('span',{class:r.score>D.edge?'up':r.score<-D.edge?'down':'none'},word(r.score)),'n',sign(r.score))
    ))
  );
}

function news(){
  const q=$('q').value.trim().toLowerCase(),f=FROM(),st=$('newsStock').value,m=$('newsMood').value;

  // Instant single-letter stock matches pill strip when typing in News search
  const qh=$('newsQuickHits');
  if(qh){
    if(q){
      const matched=assets().filter(a=>{
        const name=a.name.toLowerCase(),code=a.code.toLowerCase(),local=(a.local||'').toLowerCase(),sym=a.symbol.toLowerCase();
        return name.startsWith(q)||code.startsWith(q)||local.startsWith(q)||name.split(/\s+/).some(w=>w.startsWith(q))||`${name} ${code} ${local} ${sym}`.includes(q);
      }).sort((x,y)=>{
        const xs=x.name.toLowerCase().startsWith(q)||x.code.toLowerCase().startsWith(q)?0:1;
        const ys=y.name.toLowerCase().startsWith(q)||y.code.toLowerCase().startsWith(q)?0:1;
        return xs-ys||x.name.localeCompare(y.name);
      });
      if(matched.length){
        qh.hidden=false;
        qh.replaceChildren(
          el('span',{class:'news-quick-label'},'Matching stocks:'),
          ...matched.map(a=>el('button',{
            type:'button',
            class:'strip-pill',
            'aria-current':st===a.symbol?'true':null,
            onclick:()=>{
              $('newsStock').value=st===a.symbol?'':a.symbol;
              if(typeof syncSelect==='function')syncSelect('newsStock');
              news();
            }
          },logo(a.symbol,18),el('span',{},a.name)))
        );
      }else{
        qh.hidden=true;
        qh.replaceChildren();
      }
    }else{
      qh.hidden=true;
      qh.replaceChildren();
    }
  }

  const baseRows=D.news.filter(r=>{
    const a=A[r.s];
    if(!inEx(a.exchange)||r.at<=f)return false;
    if(st&&r.s!==st)return false;
    if(!q)return true;
    return`${r.title} ${r.site} ${a.name} ${a.code} ${a.local} ${r.s}`.toLowerCase().includes(q);
  });

  const bullN=baseRows.filter(r=>word(r.score)==='Bullish').length;
  const neutN=baseRows.filter(r=>word(r.score)==='Neutral').length;
  const bearN=baseRows.filter(r=>word(r.score)==='Bearish').length;
  const total=baseRows.length;

  const kpi=(label,val,moodVal,valCls,sub)=>el('button',{
    type:'button',
    class:'kpi-card',
    'aria-pressed':String(m===moodVal),
    onclick:()=>{
      $('newsMood').value=m===moodVal?'':moodVal;
      if(typeof syncSelect==='function')syncSelect('newsMood');
      news();
    }
  },
    el('span',{class:'kpi-card-label'},label),
    el('span',{class:'kpi-card-val '+valCls},num(val)),
    el('span',{class:'kpi-card-sub'},sub)
  );
  fill('newsKpis',
    kpi('All matching',total,'','',PERIOD[S.days]),
    kpi('Bullish',bullN,'Bullish','up',total?Math.round(bullN/total*100)+'% of matching':'–'),
    kpi('Neutral',neutN,'Neutral','none',total?Math.round(neutN/total*100)+'% of matching':'–'),
    kpi('Bearish',bearN,'Bearish','down',total?Math.round(bearN/total*100)+'% of matching':'–')
  );

  shown=m?baseRows.filter(r=>word(r.score)===m):baseRows;
  $('newsCount').textContent=`${shown.length} of ${D.news.length} articles. Search matches stock name, code, headline, or site.`;
  fill('newsTable',newsTable(shown));
}
