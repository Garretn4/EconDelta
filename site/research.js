"use strict";
// CPI-U quarterly means require all three published monthly index levels.
function quarterlyMean(rows){
 const map=new Map(rows),out=[];
 for(const [date] of rows){
  const m=Number(date.slice(5,7));
  if(m%3!==1)continue;
  const values=[0,1,2].map(i=>map.get(date.slice(0,5)+String(m+i).padStart(2,"0")+"-01"));
  if(values.every(Number.isFinite))out.push([date,values.reduce((a,b)=>a+b)/3]);
 }
 return out;
}
function relativeSeries(rows,base){
 const denominator=new Map(base);
 return rows.filter(([d])=>denominator.get(d)>0).map(([d,v])=>[d,100*v/denominator.get(d)]);
}
function pairedYears(a,b){
 const left=new Map(a),right=new Map(b);
 let total=0,ahead=0;
 for(const [d,v] of a){
  const prior=(Number(d.slice(0,4))-1)+d.slice(4);
  if(left.get(prior)>0&&right.get(prior)>0&&right.has(d)){
   total++;
   if(right.get(d)/right.get(prior)>v/left.get(prior))ahead++;
  }
 }
 return {total,ahead};
}
function mountResearch(s){
 const mean=k=>quarterlyMean(s[k].observations);
 const priceKeys=["shelter","food","medical","education","energy"];
 function panel(host,id,title,keys,note,mode="index"){
  const parent=$(host),box=el("article",null,"study");
  parent.append(box);
  box.append(el("h2",title),el("p",note));
  if(!keys.every(k=>s[k])||mode==="cost"&&!s.all){
   box.append(el("p","Required series unavailable."));return;
  }
  const controls=el("div",null,"period-controls"),summary=el("p"),chart=el("div",null,"chart"),legend=el("div",null,"legend");
  chart.id=id+"Plot";legend.id=id+"Key";
  const inspect=el("details"),table=el("div",null,"table-wrap"),download=el("a","Download comparison CSV");
  inspect.append(el("summary","Observations and sources"),download,table);
  box.append(controls,summary,chart,legend,inspect);
  function select(label,options){
   const wrap=el("label",label+" "),input=el("select");
   for(const [value,text] of options)input.add(new Option(text,value));
   wrap.append(input);controls.append(wrap);return input;
  }
  const cost=mode==="cost",annual=keys.length===1&&s[keys[0]].frequency==="A",indexed=cost||mode==="index";
  const category=cost&&select("Essential",priceKeys.map(k=>[k,s[k].label]));
  const basis=cost&&select("Basis",[["real","Relative to all-items CPI-U"],["nominal","Current prices"]]);
  const start=select("From",[]),end=select("Through",[]);
  const label=d=>annual?d.slice(0,4):quarter(d);
  function refresh(reset){
   const selected=cost?["weekly",category.value]:keys;
   const real=cost&&basis.value==="real";
   const series=selected.map(k=>{
    const x=s[k],rows=x.frequency==="M"?mean(k):x.observations;
    return {...x,observations:real?relativeSeries(rows,mean("all")):rows};
   });
   const dates=commonDates(series);
   if(reset){
    for(const field of [start,end]){
     field.replaceChildren();
     for(const d of dates)field.add(new Option(label(d),d));
    }
    end.value=dates.at(-1);
   }
   const period=dates.filter(d=>d>=start.value&&d<=end.value);
   chart.replaceChildren();legend.replaceChildren();inspect.hidden=true;
   if(period.length<2){summary.textContent="Select two distinct periods in chronological order.";return;}
   const data=series.map(x=>({...x,observations:x.observations.filter(([d])=>period.includes(d))}));
   if(indexed&&data.some(x=>x.observations[0][1]<=0)){summary.textContent="Index needs a positive starting value.";return;}
   const measure=indexed?"Index, "+label(period[0])+" = 100":mode==="gini"?"Gini ratio, 0 to 1":"Percent of each aggregate";
   const changes=data.map(x=>{
    const first=x.observations[0][1],last=x.observations.at(-1)[1];
    return x.label+" "+(indexed?pct(100*(last/first-1),2):mode==="gini"?n(last-first,3):pp(last-first,2));
   });
   summary.textContent=measure+" · "+changes.join("   /   ");
   if(indexed&&data.length>1){
    const {ahead,total}=pairedYears(data[0].observations,data[1].observations);
    if(total)summary.textContent+=". "+data[1].label+" grew faster than "+data[0].label+" in "+ahead+" of "+total+" matched year-over-year quarters. Windows overlap.";
   }
   draw(chart.id,legend.id,data,{rebase:indexed,dateLabel:label,gapDays:annual?366:92,format:v=>n(v,annual?3:1),readoutFormat:v=>n(v,annual?3:2)});
   inspect.hidden=false;
   const grid=el("table"),head=el("tr"),sources=el("p");
   const lines=[["period",...data.map(x=>x.id+" "+x.label+" "+x.publisher+" "+x.vintage+" "+x.units+" "+x.sa+" "+x.source_url+" "+measure+(real?" CPIAUCSL adjusted":""))]];
   head.append(el("th","Period"),...data.map(x=>el("th",x.label)));grid.append(head);
   for(const x of [...data,...(real?[s.all]:[])]){
    const link=el("a",x.publisher+" "+x.id);link.href=x.source_url;
    sources.append(link," · "+x.units+" · "+x.sa+" · vintage "+x.vintage,el("br"));
   }
   period.forEach((d,i)=>{
    const row=el("tr"),values=data.map(x=>indexed?100*x.observations[i][1]/x.observations[0][1]:x.observations[i][1]);
    row.append(el("td",label(d)),...values.map(v=>el("td",n(v,3))));
    grid.append(row);lines.push([d,...values]);
   });
   table.replaceChildren(sources,grid);
   download.download=id+".csv";
   download.href="data:text/csv;charset=utf-8,"+encodeURIComponent(lines.map(line=>line.map(v=>'"'+v+'"').join(",")).join("\r\n"));
  }
  controls.addEventListener("change",e=>refresh(e.target===category||e.target===basis));
  refresh(true);
 }
 for(const [id,title] of [["corporate","Corporate economics"],["wealth","Income and wealth"],["costs","Cost of living"]])
  $(id).append(el("div","United States / Historical comparisons","eyebrow"),el("h1",title));
 panel("outcomes","living","How often did pay outpace productivity?",["productivity","compensation","median_weekly_earnings"],"Nonfarm business output per hour and real hourly compensation alongside real median weekly earnings of full-time wage and salary workers. Different populations, hours and benefits limit comparisons. These measures cannot establish household welfare.");
 panel("corporate","profits","Profits and employee compensation",["corporate_profits","compensation_dollars"],"Nominal annual rates. National pretax profits exclude inventory and capital consumption adjustments. Compensation includes noncorporate employers. Growth rates cannot establish a transfer between workers and shareholders.");
 panel("corporate","allocation","Dividends and undistributed profits",["dividends","retained"],"Nominal annual rates. These national account series track payouts and saving. Retained profits can finance many uses. These flows alone cannot identify buybacks or firm margins.");
 panel("corporate","capital","Fixed investment",["investment"],"Nonfinancial corporate spending on structures, equipment and intellectual property at nominal annual rates. This narrower sector cannot be added to the profit series or used to infer how investment was financed.");
 panel("corporate","concentration","Market structure / banking",["banks"],"Historical World Bank GFDD series based on Bankscope. The five largest banks as a share of US commercial bank assets. Coverage ends in 2021. This measure cannot establish local competition, consolidation causes or pricing power.","shares");
 panel("wealth","earnings","Weekly earnings across the distribution",["p25","p75"],"Nominal earnings of full-time wage and salary workers age 16 and older. Compare like quarters because these data are seasonal. The percentiles describe workers, not household income.");
 panel("wealth","shares","Shares by household wealth rank",["top","bottom","equity"],"Net worth shares use total household net worth. The ownership series uses all corporate equities and mutual fund shares. Groups overlap across measures. Do not sum them.","shares");
 panel("wealth","inequality","Household income inequality",["gini"],"Census annual household income distribution. Higher Gini values indicate more unequal incomes. Survey redesigns can affect comparisons. Income rank differs from wealth rank.","gini");
 panel("costs","basket","What could a weekly paycheck buy?",["weekly",...priceKeys],"Full-time wage and salary workers age 16 and older. Each price uses three monthly CPI-U observations per quarter. Real mode divides both earnings and category prices by the same all-items index before rebasing. Faster price growth means reduced purchasing power for that category. Shelter excludes home purchase prices.","cost");
 panel("spending","outlays","Federal spending trends",["social_benefits","federal_interest","defense"],"Independent date range · BEA nominal annual rates. Defense consumption excludes investment. Selected components do not exhaust spending.");
}

