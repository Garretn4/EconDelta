"use strict";
const $ = id => document.getElementById(id);
const colors = ["#202321","#626560","#9a401e","#878983"];
const n = (value,d=1) => value == null ? "—" : Number(value).toLocaleString("en-US",{maximumFractionDigits:d,minimumFractionDigits:d});
const pct = (value,d=1) => value == null ? "—" : (value>0?"+":"")+n(value,d)+"%";
const pp = (value,d=1) => value == null ? "—" : (value>0?"+":"")+n(value,d)+" pp";
const quarter = date => date ? date.slice(0,4)+" Q"+(Math.floor((Number(date.slice(5,7))-1)/3)+1) : "Unavailable";
const month = date => date ? date.slice(0,7) : "Unavailable";
function el(tag,text,cls){const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;}
function commonDates(series){const maps=series.map(s=>new Map(s.observations));return [...maps[0].keys()].filter(d=>maps.every(m=>m.has(d))).sort();}
const DASHES=["none","7 3","none","2 3"];
function swatch(color,dash){
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("width","18");svg.setAttribute("height","6");svg.setAttribute("aria-hidden","true");
  const line=document.createElementNS("http://www.w3.org/2000/svg","line");
  for(const [k,v] of Object.entries({x1:0,x2:18,y1:3,y2:3,stroke:color,"stroke-width":2,"stroke-dasharray":dash}))line.setAttribute(k,String(v));
  svg.append(line);
  return svg;
}
function draw(id,legend,series,{rebase=false,limit=999,format=v=>n(v,0),readoutFormat=v=>n(v,2),dateLabel=quarter,comparison="",reference="",inspect:inspectOnly=false,gapDays=Infinity,palette=colors,dashes=DASHES}={}){
  const host=$(id),leg=$(legend); host.replaceChildren();leg.replaceChildren();
  const maps=series.map(s=>new Map(s.observations));
  const dates=commonDates(series).slice(-limit);
  if(dates.length<2){host.append(el("p","Not enough comparable observations."));return;}
  if(rebase&&maps.some(map=>map.get(dates[0])===0)){
    host.append(el("p","Cannot rebase a series starting at zero."));
    return;
  }
  const values=maps.map(m=>dates.map(d=>rebase?100*m.get(d)/m.get(dates[0]):m.get(d)));
  const flat=values.flat(),min=Math.min(...flat),max=Math.max(...flat),padding=Math.max((max-min)*.12,Math.abs(max)*.008,0.01),lo=min-padding,hi=max+padding;
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("viewBox","0 0 620 250");svg.setAttribute("role","img");svg.setAttribute("aria-label",series.map(s=>s.label).join(", ")+" time series");
  const create=(tag,attrs,txt)=>{const e=document.createElementNS(svg.namespaceURI,tag);Object.entries(attrs).forEach(([k,v])=>e.setAttribute(k,String(v)));if(txt)e.textContent=txt;svg.append(e);return e;};
  const times=dates.map(date=>Date.parse(date)),span=times.at(-1)-times[0];
  const x=i=>57+(times[i]-times[0])*545/span, y=v=>220-(v-lo)/(hi-lo)*190;
  for(let i=0;i<=4;i++){const v=lo+i*(hi-lo)/4;create("line",{x1:57,x2:602,y1:y(v),y2:y(v),stroke:"#dcddd6","stroke-width":1});create("text",{x:49,y:y(v)+4,fill:"#535651","font-size":10,"text-anchor":"end"},format(v));}
  let points=dates.length<6?dates.map((_,i)=>i):[0,Math.floor((dates.length-1)/2),dates.length-1];
  for(const i of points)create("text",{x:x(i),y:240,fill:"#535651","font-size":10,"text-anchor":i===0?"start":i===dates.length-1?"end":"middle"},dateLabel(dates[i]));
  const markers=[];
  if(comparison){
    const sameQuarter=reference===comparison;
    const periods=sameQuarter?[[reference,"Both periods","#953f20","none"]]:[[reference,"Selected","#953f20","none"],[comparison,"Comparison","#555852","5 4"]];
    for(const [date,label,color,dash] of periods){
      if(!date)continue;
      const index=dates.indexOf(date);
      const markerClass=dash==="none"?"reference-marker":"comparison-marker";
      const marker=el("span",label+" "+dateLabel(date),index>=0?"chart-marker "+markerClass:"chart-marker");
      if(index>=0){
        marker.style.color=color;
        create("line",{x1:x(index),x2:x(index),y1:22,y2:220,stroke:color,"stroke-width":1.5,"stroke-dasharray":dash});
      }else{
        marker.textContent=dateLabel(date)+" "+label.toLowerCase()+" outside plotted dates";
      }
      svg.setAttribute("aria-label",svg.getAttribute("aria-label")+". "+label+" at "+dateLabel(date)+(index<0?", outside plotted dates":""));
      markers.push(marker);
    }
  }
  values.forEach((v,j)=>{let d=v.map((p,i)=>(i&&times[i]-times[i-1]<=gapDays*86400000?"L":"M")+x(i)+" "+y(p)).join(" ");create("path",{d,"data-series":series[j].key,stroke:palette[j],fill:"none","stroke-dasharray":dashes[j],"stroke-width":2,"stroke-linejoin":"round"});v.forEach((p,i)=>{if(v.length<=40||dates[i]===reference||dates[i]===comparison){let c=create("circle",{cx:x(i),cy:y(p),r:2.8,fill:palette[j]});const tip=document.createElementNS(svg.namespaceURI,"title");tip.textContent=dateLabel(dates[i])+": "+readoutFormat(p);c.append(tip);}});let l=el("span");l.setAttribute("data-series",series[j].key);l.append(swatch(palette[j],dashes[j]),document.createTextNode(series[j].label));leg.append(l);});
  const range=dateLabel(dates[0])+" – "+dateLabel(dates.at(-1))+" · "+dates.length+" observations";
  const datesNote=el("p",range,"tag chart-dates");
  datesNote.append(...markers);
  if(reference||inspectOnly){
    const readout=el("output",reference?"Inspect with pointer or arrow keys. Click or press Enter to select.":"Inspect with pointer or arrow keys.","plot-readout");
    const cursor=create("line",{y1:24,y2:220,stroke:"#393c38",visibility:"hidden"});
    function locate(event){
      const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.getScreenCTM().inverse());
      return dates.reduce((best,_,i)=>Math.abs(x(i)-point.x)<Math.abs(x(best)-point.x)?i:best,0);
    }
    let activeIndex=dates.indexOf(reference);
    if(activeIndex<0)activeIndex=dates.length-1;
    svg.setAttribute("tabindex","0");
    svg.setAttribute("role","slider");
    svg.setAttribute("aria-valuemin","0");
    svg.setAttribute("aria-valuemax",dates.length-1);
    svg.setAttribute("aria-valuenow",activeIndex);
    svg.setAttribute("aria-valuetext",dateLabel(dates[activeIndex]));
    function inspect(i){
      activeIndex=i;
      svg.setAttribute("aria-valuenow",i);
      svg.setAttribute("aria-valuetext",dateLabel(dates[i]));
      cursor.setAttribute("x1",x(i));
      cursor.setAttribute("x2",x(i));
      cursor.setAttribute("visibility","visible");
      readout.textContent=dateLabel(dates[i])+" / "+series.map((item,j)=>item.label+" "+readoutFormat(values[j][i])).join(" · ");
    }
    svg.addEventListener("pointermove",event=>inspect(locate(event)));
    svg.addEventListener("focus",()=>inspect(activeIndex));
    svg.addEventListener("pointerleave",()=>cursor.setAttribute("visibility","hidden"));
    function selectPoint(index){
      const date=dates[index];
      if([...$("reference").options].some(option=>option.value===date)){
        $("reference").value=date;
        $("reference").dispatchEvent(new Event("change"));
      }else readout.textContent=quarter(date)+" lacks a matching observation across all indicators.";
    }
    svg.addEventListener("click",event=>reference?selectPoint(locate(event)):inspect(locate(event)));
    svg.addEventListener("keydown",event=>{
      const movement={ArrowLeft:-1,ArrowRight:1,ArrowUp:1,ArrowDown:-1,Home:-dates.length,End:dates.length};
      if(event.key==="Enter"&&reference){
        selectPoint(activeIndex);
        host.querySelector("svg")?.focus();
      }else if(Object.hasOwn(movement,event.key)){
        event.preventDefault();
        inspect(Math.max(0,Math.min(dates.length-1,activeIndex+movement[event.key])));
      }
    });
    host.append(svg,datesNote,readout);
  }else host.append(svg,datesNote);
}
function historicalMetrics(s, q, latestMetrics, publishedChange){
 if(q==="latest")return latestMetrics;
 const quarterEnd=new Date(Date.UTC(+q.slice(0,4),+q.slice(5,7)+1,1)).toISOString().slice(0,10);
 const val=(k,d)=>new Map(s[k]?.observations||[]).get(d)??null;
 const prior=(+q.slice(0,4)-1)+q.slice(4);
 const growth=k=>{const a=val(k,q),b=val(k,prior);return a===null||b===null||b===0?null:100*(a/b-1)};
 const latestMonth=k=>(s[k]?.observations||[]).filter(([d])=>d>=q&&d<=quarterEnd).at(-1)||[null,null];
 const unemployment=latestMonth("unemployment"),pay=latestMonth("payroll");
 const pm=pay[0]?new Date(Date.UTC(+pay[0].slice(0,4),+pay[0].slice(5,7)-2,1)).toISOString().slice(0,10):null;
 const before=pm?val("payroll",pm):null;
 const payroll_change=[pay[0],pay[1]===null||before===null?null:pay[1]-before];
 const canUsePublishedChange=payroll_change[1]===null&&publishedChange?.[0]>=q&&publishedChange[0]<=quarterEnd&&publishedChange[0]>=(pay[0]??"");
 const a=val("personal_tax",q),b=val("social_insurance",q),r=val("receipts",q),p=growth("productivity"),c=growth("compensation");
 return {production_period:q,fiscal_period:q,output_yoy:growth("output"),hours_yoy:growth("hours"),productivity_pay_gap:p===null||c===null?null:p-c,labor_share_index:val("labor_share",q),unemployment,payroll_change:canUsePublishedChange?publishedChange:payroll_change,social_insurance_yoy:growth("social_insurance"),receipt_dependency_pct:a===null||b===null||!r?null:100*(a+b)/r};
}
const indicatorRows=[
 {key:"output_yoy",label:"Real output · YoY",format:pct,unit:"pp"},
 {key:"hours_yoy",label:"Human labor hours · YoY",format:pct,unit:"pp"},
 {key:"productivity_pay_gap",label:"Productivity / pay gap",format:pp,unit:"pp"},
 {key:"labor_share_index",label:"Labor share · 2017 = 100",format:v=>n(v,2),unit:"index pts"},
 {key:"unemployment",label:"Unemployment",format:(v,d)=>v==null?"—":n(v,d)+"%",unit:"pp",monthly:true},
 {key:"payroll_change",label:"Monthly payroll change",format:v=>v==null?"—":(v>0?"+":"")+n(v,0)+"k jobs",unit:"k jobs",monthly:true},
 {key:"social_insurance_yoy",label:"Social insurance · nominal YoY",format:pct,unit:"pp",fiscal:true},
 {key:"receipt_dependency_pct",label:"Personal taxes + social insurance share",format:v=>v==null?"—":n(v,2)+"%",unit:"pp",fiscal:true},
 {key:"corporate_receipt_share",label:"Corporate income tax share",format:v=>v==null?"—":n(v,2)+"%",unit:"pp",fiscal:true}
];
function indicatorReading(row,metrics,precision){
 const period=metrics[row.fiscal?"fiscal_period":"production_period"];
 const [date,value]=row.monthly?metrics[row.key]:[period,metrics[row.key]];
 return {value,date:date?(row.monthly?month(date):quarter(date)):"",display:row.format(value,precision)};
}
function renderComparison(host,rows,current,baseline,reference,comparison){
 const table=el("table",null,"period-comparison");
 const caption=el("caption",baseline?"Indicator comparison":"Indicators");
 if(baseline)caption.append(el("small","Change = selected value minus comparison value. pp = percentage points.","comparison-note"));
 const head=el("thead"),headRow=el("tr"),body=el("tbody");
 const periodName=period=>period==="latest"?"Latest releases":quarter(period);
 for(const label of baseline?["Indicator",periodName(reference),periodName(comparison),"Change"]:["Indicator",periodName(reference)]){
  const cell=el("th",label);cell.scope="col";headRow.append(cell);
 }
 head.append(headRow);table.append(caption,head,body);
 for(const row of rows){
  const digits=row.key==="payroll_change"?0:2;
  const a=indicatorReading(row,current,digits),b=baseline?indicatorReading(row,baseline,digits):null,tr=el("tr");
  const title=el("th",row.label);title.scope="row";tr.append(title);
  for(const reading of baseline?[a,b]:[a]){
   const cell=el("td");
   cell.append(el("strong",reading.display),el("small",reading.date||(row.monthly?"No monthly observation":"Unavailable")));
   tr.append(cell);
  }
  if(!baseline){body.append(tr);continue;}
  const delta=a.value==null||b.value==null?null:a.value-b.value;
  const shown=delta==null?null:Number(delta.toFixed(digits));
  tr.append(el("td",shown==null?"Unavailable":(shown>0?"+":"")+n(shown||0,digits)+" "+row.unit,"comparison-change"));
  body.append(tr);
 }
 host.replaceChildren(table);
}
const definitions={
 output_yoy:["Real output growth","Change from the same quarter one year earlier.",["output"]],
 hours_yoy:["Hours worked","Change in hours from the same quarter one year earlier.",["hours"]],
 productivity_pay_gap:["Productivity and pay","Annual productivity growth minus annual real hourly compensation growth, in percentage points.",["productivity","compensation"]],
 labor_share_index:["Labor share","Index relative to 2017. A value below 100 means a lower share than in 2017.",["labor_share"]],
 unemployment:["Unemployment","Percent of the labor force unemployed in the indicated month.",["unemployment"]],
 payroll_change:["Payroll change","Change from the prior month in thousands of jobs.",["payroll"]],
 social_insurance_yoy:["Social insurance contributions","Nominal change from the same quarter one year earlier.",["social_insurance"]],
 receipt_dependency_pct:["Revenue concentration","Personal current taxes plus social insurance contributions, divided by federal current receipts.",["personal_tax","social_insurance","receipts"]],
 corporate_receipt_share:["Corporate tax share","Corporate income taxes divided by total federal current receipts.",["corporate_tax","receipts"]]
};
function installInspector(series,dataset){
 const selected={overview:"productivity_pay_gap",fiscal:"receipt_dependency_pct"};
 let current,comparison;
 function button(item){
  const open=el("button",item.label,"record-link");
  open.addEventListener("click",()=>{
   const payroll=item.key==="payroll"&&!item.observations.length&&dataset.seed_payroll_change;
   const rows=payroll?[payroll]:item.observations;
   $("recordTitle").textContent=payroll?"Published payroll change":item.label;
   $("recordMeta").textContent=[item.publisher,payroll?"Thousands of jobs, monthly change":item.units,item.sa,rows.length+" observations",item.vintage||dataset.as_of].join(" · ");
   const link=el("a",payroll?"BLS employment release":item.id+" ↗");
   link.href=payroll?dataset.seed_payroll_source:item.source_url;
   link.target="_blank";
   link.rel="noopener";
   $("recordLinks").replaceChildren(link);
   $("recordRows").replaceChildren(...[...rows].reverse().map(([date,value])=>{
    const row=el("tr");
    row.append(el("td",date),el("td",String(value)));
    return row;
   }));
   $("records").showModal();
   $("recordRows").closest(".table-wrap").scrollTop=0;
  });
  return open;
 }
 function render(){
  const view=document.body.dataset.view;
  if(!selected[view]||!current)return;
  const key=selected[view];
  const [name,formula,keys]=definitions[key];
  $("detailTitle").textContent=name;
  $("formula").textContent=formula;
  const host=view==="overview"?$("metrics"):$("fiscalComparison");
  for(const control of host.querySelectorAll("button")){
   control.setAttribute("aria-pressed",String(control.dataset.key===key));
  }
  const plot=view==="overview"?$("productionChart"):$("fiscalChart");
  const legend=view==="overview"?$("productionLegend"):$("fiscalLegend");
  for(const node of [...plot.querySelectorAll("path"),...legend.querySelectorAll("span")]){
   node.classList.toggle("emphasized",keys.includes(node.dataset.series));
  }
  const rows=keys.map(id=>{
   const item=series[id],values=new Map(item.observations);
   const line=el("div",null,"component");
   line.append(button(item),el("small",id==="payroll"&&!values.size?"Change, thousands of jobs":item.units));
   for(const reading of [current,comparison].filter(Boolean)){
    const date=item.frequency==="M"?reading[key][0]:item.publisher==="BEA"?reading.fiscal_period:reading.production_period;
    const dateLabel=item.frequency==="M"?month:quarter;
    const published=id==="payroll"&&!values.size&&date===dataset.seed_payroll_change?.[0];
    const value=published?dataset.seed_payroll_change[1]:values.get(date);
    const cell=el("span",value==null?"—":n(value,3));
    cell.append(el("small",dateLabel(date)));
    line.append(cell);
   }
   return line;
  });
  $("components").replaceChildren(...rows);
 }
 document.addEventListener("analysisview",render);
 function update(metrics,prior){
  current=metrics;
  comparison=prior;
  for(const view of Object.keys(selected)){
   const host=view==="overview"?$("metrics"):$("fiscalComparison");
   const rows=indicatorRows.filter(row=>view==="overview"?row.key!=="corporate_receipt_share":row.fiscal);
   host.querySelectorAll("tbody th").forEach((cell,i)=>{
    const row=rows[i],control=el("button",row.label);
    control.dataset.key=row.key;
    control.setAttribute("aria-controls","detail");
    control.addEventListener("click",()=>{
     selected[view]=row.key;
     render();
     $("detail").scrollIntoView({block:"nearest"});
    });
    cell.replaceChildren(control);
   });
  }
  render();
 }
 return {update,button};
}
// The integrated plane: descriptive groups, computed by src/collect.py.
const tileFormats={
 percent:v=>n(v,1)+"%",
 share_gdp:v=>n(v,1)+"%",
 growth:v=>pct(v,1),
 points:v=>pp(v,1),
 dollars:v=>"$"+n(v,0),
 billions:v=>Math.abs(v)>=1000?"$"+n(v/1000,2)+"T":"$"+n(v,0)+"B",
 thousands:v=>Math.abs(v)>=1000?n(v/1000,2)+"M":n(v,0)+"K",
 count:v=>Math.abs(v)>=1e6?n(v/1e6,2)+"M":n(v/1000,0)+"K",
 jobs_change:v=>(v>0?"+":v<0?"−":"")+n(Math.abs(v),0)+"K jobs"
};
const periodLabel=(date,frequency)=>!date?"Unavailable":frequency==="Q"?quarter(date):frequency==="M"?month(date):frequency==="A"?date.slice(0,4):date;
function changeText(node){
 if(!node.change_kind)return "Change from the previous month";
 if(node.change==null)return "No observation a year earlier";
 const size=Math.abs(node.change),digits=size<1?2:1;
 const arrow=node.change>0?"▲":node.change<0?"▼":"■",sign=node.change>0?"+":node.change<0?"−":"";
 return arrow+" "+sign+n(size,digits)+(node.change_kind==="pp"?" pp":"%")+" vs "+periodLabel(node.change_from,node.frequency);
}
function sparkline(node){
 const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),points=node.spark||[];
 svg.setAttribute("viewBox","0 0 120 30");svg.setAttribute("class","spark");svg.setAttribute("role","img");
 if(points.length<2){svg.setAttribute("aria-label","Not enough history for a trend");return svg;}
 const values=points.map(p=>p[1]),lo=Math.min(...values),hi=Math.max(...values),range=hi-lo||1;
 const x=i=>5+i*110/(points.length-1),y=v=>hi===lo?15:25-(v-lo)/range*20;
 const fmt=tileFormats[node.format]||(v=>n(v,1));
 svg.setAttribute("aria-label",points.length+"-period trend from "+fmt(values[0])+" ("+periodLabel(points[0][0],node.frequency)+") to "+fmt(values.at(-1)));
 const path=document.createElementNS(ns,"path");
 for(const [k,v] of Object.entries({d:values.map((v,i)=>(i?"L":"M")+x(i).toFixed(1)+" "+y(v).toFixed(1)).join(" "),fill:"none",stroke:"#878983","stroke-width":1.5,"stroke-linejoin":"round"}))path.setAttribute(k,String(v));
 const dot=document.createElementNS(ns,"circle");
 for(const [k,v] of Object.entries({cx:x(values.length-1),cy:y(values.at(-1)),r:4,fill:"#953f20",stroke:"#fff","stroke-width":2}))dot.setAttribute(k,String(v));
 svg.append(path,dot);
 return svg;
}
function renderSystem(plane,series,inspector,dataset){
 const flow=$("systemFlow");flow.replaceChildren();
 const titles=Object.fromEntries(plane.stages.map(stage=>[stage.id,stage.title]));
 [...plane.stages].sort((a,b)=>Number(a.id==="adoption")-Number(b.id==="adoption")).forEach((stage,index)=>{
  const column=el("section",null,"stage");column.setAttribute("aria-labelledby","stage-"+stage.id);
  const head=el("div",null,"stage-head"),title=el("h2",stage.title);title.id="stage-"+stage.id;
  head.append(title,el("p",stage.question));
  column.append(head);
  for(const node of stage.nodes){
   const card=el("article",null,node.status==="ok"?"tile":"tile missing");
   card.append(el("h3",node.label));
   if(node.status!=="ok"){
    card.append(el("strong","No observation","tile-value"));
    column.append(card);continue;
   }
   const value=el("strong",tileFormats[node.format](node.value),"tile-value");
   if(node.format==="share_gdp")value.append(el("span"," of GDP","tile-unit"));
   const meta=el("p",null,"tile-meta");
   meta.append(document.createTextNode(periodLabel(node.period,node.frequency)+" · "));
   node.sources.filter(key=>series[key]).forEach((key,i)=>{if(i)meta.append(document.createTextNode(" / "));meta.append(inspector.button(series[key]));});
   card.append(value,el("p",changeText(node),"tile-change"),sparkline(node),meta);
   if(node.note)card.append(el("p",node.note,"tile-note"));
   column.append(card);
  }
  flow.append(column);
 });
 $("systemSummary").textContent="Indicators by topic";
 const shareFormat={format:v=>n(v,0)+"%",readoutFormat:v=>n(v,1)+"%",inspect:true};
 draw("incomeChart","incomeLegend",plane.charts.income,{...shareFormat,palette:["#9a401e","#202321"],dashes:["none","7 3"]});
 draw("federalChart","federalLegend",plane.charts.federal,{...shareFormat,palette:["#202321","#9a401e","#878983"],dashes:["none","none","2 3"]});
 const stageOrder=plane.stages.map(stage=>stage.id).concat("context");
 const rows=[...plane.coverage].sort((a,b)=>stageOrder.indexOf(a.stage)-stageOrder.indexOf(b.stage));
 const frequencyName={Q:"Quarterly",A:"Annual",M:"Monthly",W:"Weekly",BW:"Biweekly"};
 const statusText={current:"● Current",lagging:"◐ Behind usual schedule",empty:"○ No observations"};
 $("coverage").replaceChildren(...rows.map(row=>{
  const tr=el("tr"),name=el("td");
  name.append(series[row.key]?inspector.button(series[row.key]):document.createTextNode(row.label));
  tr.append(name,el("td",titles[row.stage]||"Context only"),el("td",row.publisher),el("td",frequencyName[row.frequency]||row.frequency),
   el("td",row.latest?periodLabel(row.latest,row.frequency):"—"),el("td",row.age_days==null?"—":String(row.age_days)),el("td",statusText[row.status],"status-"+row.status));
  return tr;
 }));
}
function installWorkspace(){
 const sections=["corporate","wealth","costs","system","overview","analysis","detail","fiscal","policy-lab","method"];
 const buttons=[...document.querySelectorAll("#workspaceNav button")];
 const positions={};
 function select(view){
  const main=document.querySelector("main");
  positions[document.body.dataset.view]=main.scrollTop;
  for(const id of sections)$(id).hidden=!(id===view||id==="analysis"&&view==="overview"||id==="detail"&&["overview","fiscal"].includes(view));
  document.body.dataset.view=view;
  $("sharePanel").hidden=view==="fiscal";
  document.querySelector(".reference-bar").hidden=["corporate","wealth","costs"].includes(view)||view==="method"||view==="system"||view==="policy-lab"&&$("lab-annual").hidden;
  main.scrollTop=positions[view]??0;
  if(["overview","fiscal"].includes(view))document.dispatchEvent(new Event("analysisview"));
  buttons.forEach(b=>{const active=b.dataset.view===view;b.classList.toggle("active",active);b.setAttribute("aria-pressed",String(active));});
 }
 buttons.forEach(b=>b.addEventListener("click",()=>select(b.dataset.view)));
 select("system");
}
async function main(){
 const res=await fetch("./data/latest.json",{cache:"no-cache"}); if(!res.ok)throw Error("Data unavailable");const d=await res.json();if(d.schema_version!==1)throw Error("Unsupported schema");
 const s=Object.fromEntries(d.series.map(x=>[x.key,x]));
 const age=Math.floor((Date.now()-Date.parse(d.as_of))/86400000);
 const stale=age>7;
 $("status").textContent=stale?"Refresh overdue":"United States";$("vintage").textContent="Data as of "+d.as_of;
 const reference=$("reference"), comparison=$("comparison"), period=$("period"), qs=commonDates(["output","hours","productivity","compensation","labor_share","personal_tax","social_insurance","corporate_tax","receipts"].map(k=>s[k]));
 [...qs].reverse().forEach(q=>{const o=el("option",quarter(q));o.value=q;reference.append(o);const c=el("option",quarter(q));c.value=q;comparison.append(c);});
 const lastCommon=qs.at(-1);
 const yearBefore=lastCommon?(Number(lastCommon.slice(0,4))-1)+lastCommon.slice(4):"";
 $("compareYear").disabled=!qs.includes(yearBefore);
 function selectedSeries(k,cutoff){return {...s[k],observations:s[k].observations.filter(([date])=>date<=cutoff)}}
 function readings(ref){
  const metrics=historicalMetrics(s,ref,d.metrics,d.seed_payroll_change);
  const date=metrics.fiscal_period;
  const corporate=new Map(s.corporate_tax.observations).get(date);
  const total=new Map(s.receipts.observations).get(date);
  return {...metrics,corporate_receipt_share:corporate!=null&&total>0?100*corporate/total:null};
 }
 const inspector=installInspector(s,d);
 if(d.plane)renderSystem(d.plane,s,inspector,d);
 else $("systemFlow").textContent="Overview unavailable.";
 function redraw(){
  const ref=reference.value,base=comparison.value,m=readings(ref),limit=Number(period.value);
  const prior=base?readings(base):null;
  const note=ref==="latest"||base==="latest"?"Latest uses each indicator’s most recent observation. ":"";
  $("referenceNote").textContent=note+(ref!=="latest"||base&&base!=="latest"?"Historical quarters use revised data. Monthly rows use the last available month in the quarter.":"");
  const overview=$("metrics"),fiscal=$("fiscalComparison");
  const overviewRows=indicatorRows.filter(row=>row.key!=="corporate_receipt_share");
  renderComparison(overview,overviewRows,m,prior,ref,base);
  renderComparison(fiscal,indicatorRows.filter(row=>row.fiscal),m,prior,ref,base);

  const productionEnd=[m.production_period,prior?.production_period??""].sort().at(-1);
  const fiscalEnd=[m.fiscal_period,prior?.fiscal_period??""].sort().at(-1);
  const production=["output","hours","productivity","compensation"].map(k=>selectedSeries(k,productionEnd));
  const fiscalSeries=["personal_tax","social_insurance","corporate_tax"].map(k=>selectedSeries(k,fiscalEnd));
  const productionMarkers={reference:m.production_period,comparison:prior?.production_period};
  draw("productionChart","productionLegend",production,{rebase:true,limit,...productionMarkers});
  draw("shareChart","shareLegend",[selectedSeries("labor_share",productionEnd)],{limit,...productionMarkers,format:v=>n(v,1)});
  draw("fiscalChart","fiscalLegend",fiscalSeries,{limit,reference:m.fiscal_period,comparison:prior?.fiscal_period});
  inspector.update(m,prior);
  const dep=$("dependency"),bar=el("div",null,"bar"),fill=el("span");
  fill.style.width=Math.min(100,Math.max(0,m.receipt_dependency_pct??0))+"%";
  bar.append(fill);
  dep.replaceChildren(el("h3","Personal taxes and social insurance / total receipts"),el("strong",m.receipt_dependency_pct==null?"—":n(m.receipt_dependency_pct,2)+"%"),bar,el("small",quarter(m.fiscal_period)+" · BEA national accounts"));
  dep.append(el("p",m.corporate_receipt_share==null?"Corporate receipt share unavailable.":"Corporate income taxes account for "+n(m.corporate_receipt_share,2)+"% of federal current receipts."));

  if(typeof refreshAnnualTax==="function")refreshAnnualTax(ref);
 }
 mountFiscalLab(s);
 function changeComparison(){
  if(reference.value===comparison.value)comparison.value="";
  for(const option of comparison.options)option.disabled=option.value===reference.value;
  if(comparison.value){
   const a=readings(reference.value),b=readings(comparison.value);
   const dates=[a.production_period,a.fiscal_period,b.production_period,b.fiscal_period].sort();
   const quarterNumber=date=>Number(date.slice(0,4))*4+Math.floor((Number(date.slice(5,7))-1)/3);
   const required=quarterNumber(dates.at(-1))-quarterNumber(dates[0])+1;
   if(required>Number(period.value)){
    period.value=[...period.options].find(option=>Number(option.value)>=required)?.value??"999";
   }
  }
  redraw();
 }
 $("compareYear").addEventListener("click",()=>{reference.value="latest";comparison.value=yearBefore;changeComparison();});
 reference.addEventListener("change",changeComparison);
 comparison.addEventListener("change",changeComparison);
 period.addEventListener("change",redraw);
 if(qs.includes(yearBefore))comparison.value=yearBefore;
 changeComparison();
 $("provenance").textContent="Data as of "+d.as_of+" · "+d.series.length+" series · "+(d.mode==="api"?"FRED API (current vintage), Treasury Fiscal Data and Census BTOS retrieval.":"Dated observations from agency releases, FRED, Treasury and Census files. See individual series for vintage dates.");
 d.series.forEach(x=>{
  const tr=el("tr"),last=x.observations.at(-1);
  const frequency={Q:"Quarterly",A:"Annual",M:"Monthly",W:"Weekly",BW:"Biweekly"}[x.frequency]||x.frequency;
  const formatDate=date=>periodLabel(date,x.frequency);
  const name=el("td"),source=el("td"),link=el("a",x.id+" ↗");
  name.append(inspector.button(x));
  link.href=x.source_url;
  source.append(link);
  tr.append(name,el("td",x.publisher),el("td",frequency),el("td",last?formatDate(last[0]):"See release"),
   el("td",last?n(last[1],2):"—"),el("td",x.units),source);
  tr.cells[4].dataset.amount=last?last[1]:"";
  $("sources").append(tr);});
 const sourceTable=$("sources").closest("table");
 for(const [index,header] of [...sourceTable.tHead.rows[0].cells].entries()){
  const sort=el("button",header.textContent);
  sort.addEventListener("click",()=>{
   const ascending=header.getAttribute("aria-sort")!=="ascending";
   for(const column of sourceTable.tHead.rows[0].cells)column.removeAttribute("aria-sort");
   header.setAttribute("aria-sort",ascending?"ascending":"descending");
   const rows=[...$("sources").rows];
   rows.sort((left,right)=>{
    const a=left.cells[index].textContent,b=right.cells[index].textContent;
    const missing=value=>value==="—"||value==="See release";
    if(missing(a)||missing(b))return Number(missing(a))-Number(missing(b));
    const diff=index===4?Number(left.cells[index].dataset.amount)-Number(right.cells[index].dataset.amount):a.localeCompare(b);
    return ascending?diff:-diff;
   });
   $("sources").replaceChildren(...rows);
  });
  header.replaceChildren(sort);
 }
 $("sourceSearch").addEventListener("input",event=>{
  const term=event.target.value.trim().toLowerCase();
  for(const row of $("sources").rows)row.hidden=!row.textContent.toLowerCase().includes(term);
 });
 installWorkspace();
 mountResearch(s);
}
let refreshAnnualTax;
main().catch(e=>{$("status").textContent="Data unavailable";$("error").hidden=false;$("error").textContent="Unable to load the economic data. "+e.message;});

// Scenario calculations are deliberately separate from reported observations.
const BASE_RATES=[10,12,22,24,32,35,37];
const TAX_FLOORS={single:[0,12400,50400,105700,201775,256225,640600],joint:[0,24800,100800,211400,403550,512450,768700]};
function progressiveTax(income,floors,rates){
 if(!Number.isFinite(income)||income<0||floors.length!==rates.length||floors[0]!==0||floors.some((v,i)=>!Number.isFinite(v)||v<0||(i&&v<=floors[i-1]))||rates.some(v=>!Number.isFinite(v)||v<0||v>100))throw Error("Use nonnegative taxable income, increasing bracket thresholds and rates from 0 to 100.");
 return floors.reduce((sum,low,i)=>sum+Math.max(0,Math.min(income,floors[i+1]??Infinity)-low)*rates[i]/100,0);
}
// Net receipts calibration, not measured taxable profits or a behavioral forecast.
const CORP_RECEIPTS=381.415,CORP_RATE=21;
const SIM_DEFAULTS={
 corpRate:CORP_RATE,corpBaseChange:0,deductionBase:0,deductionRate:37,allocation:50,
 laborShock:0,wageExposure:0,payrollLoss:0,simPayment:1000,simPeople:260,simHealthChange:0,simHealthShare:100,
 wageBase:"",vatBase:"",gainsBase:"",divBase:"",gainsRate:0,divRate:0,interaction:"",guarantee:0,phaseout:0,nitIncome:0,nitCount:0,nitOffset:0,wageRate:0,vatRate:0,realization:90,hcBase:5300,hcOffset:1643,ubiOffset:0,otherExtra:0
};
const POLICY_SCENARIOS=[
 {
  id:"cash-pilot",title:"Targeted cash benefit",summary:"$250/month for 100M people · 45% federal healthcare",
  inputs:{corpRate:28,wageRate:5,vatRate:5,simPayment:250,simPeople:100,simHealthShare:45,allocation:30},
  assumptions:"Add a 5% wage levy and 5% VAT, raise corporate tax to 28% and collect 90% of modeled wage and VAT revenue.",
  tradeoff:"Eligibility would need a cutoff. Other payers still cover 55% of care. Even people outside the program could pay both taxes."
 },
 {
  id:"mixed-plan",title:"Expand health coverage",summary:"$500/month for 100M people · 60% federal healthcare",
  inputs:{corpRate:28,wageRate:12,vatRate:10,simPayment:500,simPeople:100,simHealthShare:60,allocation:30},
  assumptions:"Add a 12% wage levy and 10% VAT with 90% realization, plus a 28% corporate rate.",
  tradeoff:"Employers could redirect some premium spending toward the levy. Actual premium relief depends on which services move to federal coverage. No premium savings count as federal revenue."
 },
 {
  id:"full-stress",title:"Full program stress test",summary:"$1,000/month for 260M people · 100% federal healthcare",
  inputs:{corpRate:28,wageRate:30,vatRate:39,allocation:46},
  assumptions:"Model a $6.777T annual funding requirement with a 30% wage levy, 39% VAT, 90% realization and 28% corporate tax.",
  tradeoff:"These rates illustrate a high-tax scenario. Wage cuts, lower consumption and tax avoidance could reopen the gap. Try 80% realization. Supply post-reform bases to test the gap."
 },
 {
  id:"corporate-rate",title:"Raise the corporate rate",summary:"Test one revenue source against both programs.",
  inputs:{corpRate:28},
  assumptions:"Raise the statutory corporate rate from 21% to 28% and hold the modeled tax base constant. Keep the proposed UBI and healthcare programs at their starting sizes.",
  tradeoff:"This isolates the rate change. Changes in taxable profits, timing, and collections could alter the result."
 },
 {
  id:"diversify-revenue",title:"Broaden the tax base",summary:"Combine two revenue sources under payroll pressure.",
  inputs:{corpRate:28,deductionBase:250,deductionRate:30,payrollLoss:10},
  assumptions:"Use a 28% corporate rate, assume a 30% tax yield on $250B of newly taxable income from high earners, and reduce the social insurance receipts baseline by 10%.",
  tradeoff:"Compare the extra revenue with the assumed payroll loss. The deduction base and payroll loss are adjustable assumptions. Eligibility, overlap, and taxpayer responses would affect collections."
 },
 {
  id:"smaller-rollout",title:"Start with a smaller rollout",summary:"Pair new revenue with a narrower initial commitment.",
  inputs:{corpRate:28,deductionBase:250,deductionRate:30,simPayment:500,simPeople:100,simHealthShare:60},
  assumptions:"Use a 28% corporate rate and a 30% yield on $250B of newly taxable income. Start with a $500 monthly payment for 100 million recipients and a 60% federal share of national healthcare spending.",
  tradeoff:"The smaller program lowers the federal funding requirement. A 60% federal share leaves the rest to other payers, and the cash benefit reaches fewer people."
 }
];
function fundingScenario(rate,baseChange,deductionBase,deductionYield,ubi,health,other,allocation){
 const values=[rate,baseChange,deductionBase,deductionYield,ubi,health,other,allocation];
 if(values.some(v=>!Number.isFinite(v))||rate<0||rate>100||baseChange<-100||deductionBase<0||deductionYield<0||deductionYield>100||allocation<0||allocation>100)throw Error("Invalid fiscal scenario");
 const corporate=CORP_RECEIPTS*(rate/CORP_RATE)*(1+baseChange/100),corpDelta=corporate-CORP_RECEIPTS;
 const deductionDelta=deductionBase*deductionYield/100,additional=corpDelta+deductionDelta+other;
 const savings=Math.max(0,-ubi)+Math.max(0,-health),available=Math.max(0,additional+savings);
 const ubiNeed=Math.max(0,ubi),healthNeed=Math.max(0,health);
 const ubiFund=Math.min(ubiNeed,available*allocation/100),healthFund=Math.min(healthNeed,available*(100-allocation)/100);
 return {corporate,corpDelta,deductionDelta,additional,savings,available,ubiNeed,healthNeed,ubiFund,healthFund,unallocated:available-ubiFund-healthFund,gap:ubi+health-additional};
}
function mountFiscalLab(s){
 const section=el("section",null,"section");section.id="policy-lab";
 section.innerHTML=`
 <div class="section-head"><div><span class="eyebrow">Illustrative scenarios</span><h2>Policy lab</h2></div><span class="tag">Historical reference affects revenue history only · 2024 healthcare and 2026 tax assumptions stay fixed</span></div>
 <div id="labSummary" aria-live="polite"></div>
 <p id="labError" class="lab-error" role="alert" hidden></p>
 <div id="labNav" class="lab-tabs"><button data-lab="sim" class="active">Funding simulator</button><button data-lab="annual">Revenue history</button><button data-lab="health">Healthcare</button><button data-lab="ubi">UBI</button><button data-lab="brackets">Tax brackets</button><button data-lab="funding">Funding gap</button></div><div class="lab-grid lab-pages">
 <article id="lab-sim" class="panel lab-wide">
 <div class="sim-heading"><div><h3>How much would higher taxes fund?</h3><p>Annual changes in federal revenue and spending. Existing receipts already finance existing obligations; the existing deficit is not funded here.</p></div><button id="simReset" class="lab-button" type="button">Reset scenario</button></div>
  <div class="scenario-picker">
    <h4>Try a funding scenario</h4>
    <p>Presets replace current inputs. Enter your own taxable amounts and joint adjustment where requested. These are static annual scenarios with no modeled behavioral response.</p>
    <div id="scenarioOptions" class="scenario-options" aria-label="Funding scenarios"></div>
    <details id="scenarioInfo" class="scenario-info" hidden>
      <summary id="scenarioTitle"></summary>
      <p id="scenarioAssumptions"></p>
      <p id="scenarioTradeoff"></p>
      <p id="scenarioResult" role="status"></p>
    </details>
  </div>
 <div class="sim-grid">
 <div class="sim-col"><h4>Labor, consumption and capital</h4><p>Static annual sensitivity. Enter your own taxable amounts in billions of dollars after exclusions. No national taxable bases are supplied. Wage and VAT collection factors apply only to those two levies.</p>
 <label>Covered payroll after exclusions ($B)<input type="number" id="wageBase" min="0" step="any"></label>
 <label>Taxable purchases before VAT ($B)<input type="number" id="vatBase" min="0" step="any"></label>
 <label>Taxable realized gains ($B)<input type="number" id="gainsBase" min="0" step="any"></label><label>Rate change (percentage points)<input type="number" id="gainsRate" min="-100" max="100" value="0" step="any"></label>
 <label>Taxable dividends ($B)<input type="number" id="divBase" min="0" step="any"></label><label>Rate change (percentage points)<input type="number" id="divRate" min="-100" max="100" value="0" step="any"></label>
 <label>Joint revenue adjustment ($B, signed)<input id="interaction" type="number" step="any"></label>
 <p>Required for multiple revenue changes. Subtract double counting, shared bases and timing effects here. Enter zero only to test independent effects. Use payroll and purchase bases after any income shock.</p>
 <p id="capitalYield"></p>
 <details><summary>Negative income tax instead of UBI</summary>
 <p>Separate annual illustration for one group with equal earnings. Payment per return equals the guarantee less earnings times the phaseout rate, floored at zero. Replace UBI in the gap calculation only for this comparison.</p><label>Guarantee ($)<input id="guarantee" type="number" min="0" step="any" value="0"></label><label>Phaseout (%)<input id="phaseout" type="number" min="0" step="any" value="0"></label><label>Annual earnings per return ($)<input id="nitIncome" type="number" min="0" step="any" value="0"></label><label>Returns (millions)<input id="nitCount" type="number" min="0" step="any" value="0"></label><label>Separate existing program offset ($B)<input id="nitOffset" type="number" min="0" step="any" value="0"></label><p id="nitResult"></p></details>
 <label>Additional wage levy (%) <input type="number" id="wageRate" min="0" max="100" value="0" step="0.1"></label>
 <label>Value-added tax (%) <input type="number" id="vatRate" min="0" max="100" value="0" step="0.1"></label>
 <label>Share of modeled receipts collected (%) <input type="number" id="realization" min="0" max="100" value="90"></label>
 <div class="sim-result" aria-live="polite"><small>Annual wage levy / VAT</small><strong id="broadYield"></strong><small id="downside"></small></div>
 <details><summary>Tax bases and uncertainty</summary>
 <p>Each yield equals base × rate × collection share. Lower the share to test behavioral changes and compliance losses. Payroll erosion below affects existing receipts only. Wage and spending changes are not modeled jointly. No VAT rebates or transition costs are included.</p></details>
 <h4>Corporate income tax</h4>
 <label class="sim-control">Federal statutory rate <output id="corpRateLabel"></output><input type="range" id="corpRate" min="0" max="50" step="1" value="21"></label>
 <label class="sim-control">Receipts adjustment <output id="corpBaseLabel"></output><input type="range" id="corpBaseChange" min="-50" max="30" step="5" value="0"></label>
 <p>FY 2026 collected $381.415B at a 21% statutory reference rate. Scenario = receipts × new rate ÷ 21% × (1 + base change). Not a measured corporate profit base. <a href="https://www.irs.gov/instructions/i1120">IRS rate</a> · <a href="https://fiscaldata.treasury.gov/static-data/published-reports/combined-statements/cs2026/2026_cs-final.pdf#page=16">Treasury receipts</a></p>
 <div class="sim-result"><small>Additional corporate receipts / year</small><strong id="corpIncrease">—</strong><small>Scenario total corporate receipts: <span id="corpTotal">—</span></small></div>
 <h4>Deductions and exemptions</h4>
 <label class="sim-control">Newly taxable income ($B/year) <output id="deductionBaseLabel"></output><input type="range" id="deductionBase" min="0" max="1000" step="25" value="0"></label>
 <label class="sim-control">Net incremental rate on that income <output id="deductionRateLabel"></output><input type="range" id="deductionRate" min="0" max="50" step="1" value="37"></label>
 <p>Hypothetical additional taxable income after deduction limits; not the measured value of write-offs. Rate is a net revenue assumption. Ordinary business costs, capital gains and unrealized wealth are not automatically taxable.</p>
 <div class="sim-result"><small>Additional high-income receipts / year</small><strong id="deductionIncrease">—</strong></div></div>
 <div class="sim-col"><h4>Program assumptions</h4>
 <label class="sim-control">Monthly UBI per person <output id="simPaymentLabel"></output><input type="range" id="simPayment" min="0" max="2500" step="50" value="1000"></label>
 <label class="sim-control">Eligible recipients (millions) <output id="simPeopleLabel"></output><input type="range" id="simPeople" min="0" max="350" step="5" value="260"></label>
 <div class="sim-result"><small>Additional annual UBI funding</small><strong id="simUbiCost">—</strong></div>
 <label class="sim-control">Healthcare total cost change <output id="simHealthChangeLabel"></output><input type="range" id="simHealthChange" min="-50" max="100" step="5" value="0"></label>
 <label class="sim-control">Federal healthcare financing share <output id="simHealthShareLabel"></output><input type="range" id="simHealthShare" min="0" max="100" step="1" value="100"></label>
 <div class="sim-result"><small>Additional annual federal healthcare funding</small><strong id="simHealthCost">—</strong></div>
 <p>Sliders link to UBI and Healthcare tabs. Other offsets remain editable there. Baselines are illustrative and mixed-vintage, not a budget score.</p></div>
 <div class="sim-col"><h4>Labor income sensitivity</h4>
 <label>Labor income decline (%)<input id="laborShock" type="number" value="0" min="0" max="100"></label>
 <label>Exposed FY 2026 receipts ($B)<input id="wageExposure" type="number" value="0" min="0"></label>
 <p>Enter the portion of receipts assumed to move proportionally with labor income. Exclude any losses counted in the social insurance slider. No automatic capital income replacement.</p>
 <p id="shockResult"></p>
 <h4>Allocate additional revenue</h4><label class="sim-control">Social insurance receipts lost to payroll erosion <output id="payrollLossLabel"></output><input type="range" id="payrollLoss" min="0" max="50" step="5" value="0"></label><p>FY 2026 social insurance and retirement receipts reference: $1.812T. Loss reduces revenue available; not a measured forecast.</p>
 <label class="sim-control">Share allocated to UBI <output id="allocationLabel"></output><input type="range" id="allocation" min="0" max="100" step="1" value="50"></label>
 <p>Remaining share goes to healthcare. Excess above a bucket's cost stays unallocated. Existing revenue is not counted again.</p>
 <div class="sim-result"><small>Net additional revenue / year (after payroll loss)</small><strong id="simAdditional">—</strong><small>Available incl. modeled program savings: <span id="simAvailable">—</span></small></div>
 <div class="bucket"><div><strong>UBI</strong><span id="ubiCoverage">—</span></div><div class="bucket-track"><div id="ubiFill" class="bucket-fill"></div></div><small id="ubiBucket">—</small></div>
 <div class="bucket"><div><strong>Healthcare</strong><span id="healthCoverage">—</span></div><div class="bucket-track"><div id="healthFill" class="bucket-fill health-fill"></div></div><small id="healthBucket">—</small></div>
 <div class="sim-result"><small>Unallocated additional funds</small><strong id="simUnused">—</strong><small>Combined net funding gap: <span id="simGap">—</span></small></div>
 <p>Includes cohort tax changes and other net revenue from Funding Gap. Do not include the same deduction base in cohorts or other revenue.</p><p id="simError" role="alert" class="lab-error" hidden></p>
 </div></div></article>
 <article id="lab-annual" class="panel lab-wide"><h3>Federal tax receipts: two different denominators</h3><p><strong>FY 2026 Treasury cash receipts:</strong> $5.403T total; $381.4B corporate income taxes (7.1% of ALL receipts), $2.846T individual income taxes, $1.812T social insurance and retirement. <a href="https://fiscaldata.treasury.gov/static-data/published-reports/combined-statements/cs2026/2026_cs-final.pdf#page=16">Treasury source</a>. Fixed FY 2026 reference, independent of historical selection.</p><p><strong>BEA chart below:</strong> only individual and corporate income taxes, calendar years, nominal $ billions. The percentage here is a share of these TWO categories only; it excludes payroll taxes and other receipts and is not a share of all federal receipts.</p><div id="annualTaxSummary" class="lab-readout"></div><div id="annualTaxBar" class="lab-bar"></div><div id="annualTaxChart" class="chart"></div><div id="annualTaxLegend" class="legend"></div><p><a href="https://fred.stlouisfed.org/series/B231RC1A027NBEA">Individual income taxes (BEA)</a> · <a href="https://fred.stlouisfed.org/series/FCTAX">Corporate income taxes (BEA)</a></p></article>
 <article id="lab-health" class="panel"><h3>Universal healthcare</h3><p>Illustrative national financing model. CMS 2024 baseline: $5.3 trillion total health spending, 31% federally sponsored. Actual program design, utilization and prices could differ.</p>
 <p><a href="https://www.cbo.gov/system/files/2020-12/56811-Single-Payer.pdf#page=14">CBO, December 2020, options 2 and 5</a> estimated increases in 2030 federal health subsidies of $1.5T and $3.0T relative to then-current law. These benchmarks use different benefits, provider payments and baseline years. They are excluded from the calculation.</p>
 <label class="lab-input">US health spending, CMS 2024 (annual $ billions; 5,300 = $5.3T)<input id="hcBase" type="number" min="0" step="100" value="5300"></label>
 <label class="lab-input">Scenario total spending change vs current system (%)<input id="hcChange" type="number" min="-100" max="200" step="1" value="0"></label>
 <label class="lab-input">Portion paid by federal government (%)<input id="hcFederal" type="number" min="0" max="100" step="1" value="100"></label>
 <label class="lab-input">Already-funded federal spending credited (annual $ billions; CMS 2024 estimate)<input id="hcOffset" type="number" min="0" step="10" value="1643"></label>
 <div class="lab-readout"><div><small>Total nationwide spending / year</small><strong id="hcTotal">—</strong></div><div><small>Federal funding required / year</small><strong id="hcFederalCost">—</strong></div><div><small>Existing federal funding credited</small><strong id="hcCredit">—</strong></div><div><small>Additional federal funding / year</small><strong id="hcNet">—</strong></div></div><p>Costs include current national spending; the incremental amount subtracts only the specified federal offset. Not a new cost on top of the entire economy’s current spending: additional federal funding = scenario federal funding minus already-funded federal amount. Private premiums and state spending are not automatically federal offsets. <a href="https://www.cms.gov/data-research/statistics-trends-and-reports/national-health-expenditure-data/nhe-fact-sheet">CMS source</a></p></article>
 <article id="lab-ubi" class="panel"><h3>Universal basic income</h3><p>Illustrative cash benefit for a user-defined eligible population; defaults are assumptions, not an official eligibility estimate.</p>
 <label class="lab-input">Eligible recipients (millions)<input id="ubiPeople" type="number" min="0" step="1" value="260"></label>
 <label class="lab-input">Monthly benefit per recipient ($)<input id="ubiPayment" type="number" min="0" step="50" value="1000"></label>
 <label class="lab-input">Annual program offsets ($ billions)<input id="ubiOffset" type="number" min="0" step="10" value="0"></label>
 <div class="lab-readout"><div><small>Gross cost / year</small><strong id="ubiGross">—</strong></div><div><small>Incremental funding / year</small><strong id="ubiNet">—</strong></div></div><p>Offsets are assumptions; no automatic replacement of existing benefits, taxes on UBI, administration cost or behavior changes.</p></article>
 <article id="lab-brackets" class="panel lab-wide"><h3>Experiment with marginal tax brackets</h3><p>2026 IRS ordinary-income schedule. Each rate applies ONLY to dollars inside that bracket, not the whole income. Taxable income is after deductions. Edit thresholds and rates to test a policy. No credits, payroll taxes, capital gains, AMT or behavioral effects.</p>
 <div class="lab-grid"><label class="lab-input">Filing status<select id="taxStatus"><option value="single">Single</option><option value="joint">Married filing jointly</option></select></label><label class="lab-input">Example taxable income AFTER deductions ($ per return / year; not gross salary)<input id="taxIncome" type="number" min="0" step="1000" value="75000"></label></div>
 <table class="lab-table"><thead><tr><th>Income from ($)</th><th>Up to, excluding ($)</th><th>Marginal rate (%)</th></tr></thead><tbody id="taxBrackets"></tbody></table>
 <button type="button" id="taxReset" class="lab-button">Reset to 2026 brackets</button>
 <div class="lab-readout"><div><small>Baseline income tax</small><strong id="baseTax">—</strong></div><div><small>Scenario income tax</small><strong id="newTax">—</strong></div><div><small>Annual tax change</small><strong id="taxDelta">—</strong></div><div><small>Scenario effective rate</small><strong id="taxEffective">—</strong></div></div><p><a href="https://www.irs.gov/irb/2025-45_IRB">IRS Revenue Procedure 2025-32</a></p></article>
 <article id="lab-funding" class="panel lab-wide"><h3>Funding the programs</h3><p>Static scenario, not a revenue forecast. Each row = taxable income per return × number of returns in millions, converted to billions. All cohorts use the filing status above; zero counts are the default. This is not an IRS population model or a revenue forecast.</p>
 <table class="lab-table"><thead><tr><th>Representative taxable income ($)</th><th>Tax returns (millions; 10 = 10M)</th><th>Change in annual tax revenue ($B / $T)</th></tr></thead><tbody id="taxCohorts"></tbody></table>
 <div class="lab-grid"><label class="lab-input">Additional corporate tax revenue (from simulator)<strong id="corpExtra">—</strong></label><label class="lab-input">Other additional net revenue assumption ($ billions / year; negative allowed)<input id="otherExtra" type="number" step="10" value="0"></label></div>
 <div class="lab-readout"><div><small>Healthcare + UBI incremental cost</small><strong id="combinedCost">—</strong></div><div><small>Simulated additional individual tax receipts</small><strong id="cohortTax">—</strong></div><div><small>Total additional revenue assumptions</small><strong id="newRevenue">—</strong></div><div><small>Annual funding gap (negative = surplus)</small><strong id="fundingGap">—</strong></div></div>
 <p>Units: $B = billion dollars; $T = trillion dollars. $1,000B = $1T. Large results display in trillions. Dollar amounts are nominal annual scenario inputs. Historical healthcare spending (2024), tax receipts (annual) and current brackets (2026) have distinct vintages; this is not a same-year budget score or personal tax advice. Avoid double-counting offsets and revenue.</p></article>
 </div>`;
 const method=$("method");method.parentNode.insertBefore(section,method);
 const tabs=section.querySelectorAll?.("#labNav button")||[];
 function showLab(view){
  $("labSummary").hidden=view==="annual";
  const controls=document.querySelector(".reference-bar");
  if(controls&&document.body.dataset.view==="policy-lab")controls.hidden=view!=="annual";
  for(const key of ["sim","annual","health","ubi","brackets","funding"]){const p=$("lab-"+key);if(p)p.hidden=key!==view;}for(const b of tabs){b.classList.toggle("active",b.dataset.lab===view);b.setAttribute("aria-pressed",String(b.dataset.lab===view));}}
 for(const b of tabs)b.addEventListener("click",()=>showLab(b.dataset.lab));showLab("sim");
 refreshAnnualTax=(ref="latest")=>{
 $("annualTaxSummary").replaceChildren();$("annualTaxBar").replaceChildren();$("annualTaxChart").replaceChildren();$("annualTaxLegend").replaceChildren();
 const annual=[s.individual_income_tax,s.corporate_income_tax_annual].map(x=>x?{...x,observations:x.observations.filter(([date])=>ref==="latest"||+date.slice(0,4)<+ref.slice(0,4))}:null);
 if(annual.every(Boolean)){
  const dates=commonDates(annual),last=dates.at(-1);
  if(last){const vals=annual.map(x=>new Map(x.observations).get(last)),total=vals[0]+vals[1];
   annual.forEach((x,i)=>{let div=el("div");div.append(el("small",x.label+" · "+last.slice(0,4)),el("strong","$"+n(vals[i],1)+"B"),el("small",total>0?n(100*vals[i]/total)+"% of individual + corporate taxes ONLY":"No positive total"));$("annualTaxSummary").append(div);if(total>0&&vals.every(v=>v>=0)){let sw=el("span");sw.style.width=100*vals[i]/total+"%";sw.style.background=colors[i];$("annualTaxBar").append(sw);}});
   draw("annualTaxChart","annualTaxLegend",annual,{dateLabel:d=>d.slice(0,4)});
  }else $("annualTaxChart").textContent="No common annual observations.";
 }else $("annualTaxChart").textContent="No annual income tax observations available.";
 };
 refreshAnnualTax();
 const input=(id,value,min,max,step)=>{const e=el("input");e.id=id;e.type="number";e.value=value;if(min!=null)e.min=min;if(max!=null)e.max=max;e.step=step;return e;};
 function resetBrackets(){const b=$("taxBrackets");b.replaceChildren();TAX_FLOORS[$("taxStatus").value].forEach((f,i)=>{const tr=el("tr"),td=el("td"),upper=el("td"),rd=el("td"),a=input("floor"+i,f,0,null,100),r=input("rate"+i,BASE_RATES[i],0,100,.1);a.setAttribute("aria-label","Bracket "+(i+1)+" threshold");r.setAttribute("aria-label","Bracket "+(i+1)+" rate");if(i===0)a.readOnly=true;upper.id="upper"+i;td.append(a);rd.append(r);tr.append(td,upper,rd);b.append(tr);});}
 const cohorts=[15000,35000,75000,150000,300000,750000,2000000];
 cohorts.forEach((inc,i)=>{let tr=el("tr"),a=el("td"),b=el("td"),c=el("td"),x=input("cohortIncome"+i,inc,0,null,1000),y=input("cohortCount"+i,0,0,null,.1);x.setAttribute("aria-label","Cohort "+(i+1)+" taxable income");y.setAttribute("aria-label","Cohort "+(i+1)+" return count in millions");c.id="cohortDelta"+i;a.append(x);b.append(y);tr.append(a,b,c);$("taxCohorts").append(tr);});
 const read=id=>{const e=$(id),v=e.valueAsNumber;if(!Number.isFinite(v)||e.validity.rangeUnderflow||e.validity.rangeOverflow)throw Error("Check the value for "+(e.getAttribute("aria-label")||e.labels?.[0]?.textContent||id)+".");return v;};
 const billion=v=>(v<0?"−":"")+"$"+(Math.abs(v)>=1000?n(Math.abs(v)/1000,3)+"T":n(Math.abs(v),1)+"B");
 const dollars=v=>(v<0?"−":"")+"$"+n(Math.abs(v),2);
 const resultIds=["shockResult","capitalYield","nitResult","hcTotal","hcFederalCost","hcCredit","hcNet","ubiGross","ubiNet","baseTax","newTax","taxDelta","taxEffective","combinedCost","cohortTax","newRevenue","fundingGap",...cohorts.map((_,i)=>"cohortDelta"+i)];
 function calculate(){try{
   const hc=read("hcBase")*(1+read("hcChange")/100),hcNet=hc*read("hcFederal")/100-read("hcOffset"),ubi=read("ubiPeople")*read("ubiPayment")*12/1000,ubiNet=ubi-read("ubiOffset");
   const floors=BASE_RATES.map((_,i)=>read("floor"+i)),rates=BASE_RATES.map((_,i)=>read("rate"+i)),base=TAX_FLOORS[$("taxStatus").value],income=read("taxIncome");
   floors.forEach((_,i)=>{$("upper"+i).textContent=i===floors.length-1?"No upper limit":n(floors[i+1],0);});
   const old=progressiveTax(income,base,BASE_RATES),next=progressiveTax(income,floors,rates);let extra=0;
   cohorts.forEach((_,i)=>{let inc=read("cohortIncome"+i),count=read("cohortCount"+i),delta=(progressiveTax(inc,floors,rates)-progressiveTax(inc,base,BASE_RATES))*count/1000;extra+=delta;$("cohortDelta"+i).textContent=billion(delta);});
   function yieldFor(base,rate){
    const points=read(rate);
    if(!points)return 0;
    if($(base).value==="")throw Error("Enter the taxable base for "+({wageBase:"payroll",vatBase:"VAT",gainsBase:"realized gains",divBase:"dividends"})[base]+".");
    return read(base)*points/100;
   }
   const wage=yieldFor("wageBase","wageRate"),vat=yieldFor("vatBase","vatRate"),share=read("realization")/100;
   const gains=yieldFor("gainsBase","gainsRate"),dividends=yieldFor("divBase","divRate");
   const loss=read("laborShock")*read("wageExposure")/100;
   if(read("laborShock")&&!read("wageExposure"))throw Error("Specify receipts exposed to the labor income decline.");
   $("shockResult").textContent="Annual receipts lost "+billion(loss);
   const active=[loss,wage,vat,gains,dividends,extra,read("otherExtra"),read("payrollLoss"),read("deductionBase")*read("deductionRate"),read("corpRate")!==CORP_RATE||read("corpBaseChange")].filter(Boolean).length;
   if(active>1&&$("interaction").value==="")throw Error("Enter a joint revenue adjustment for overlapping reforms.");
   const joint=active>1?read("interaction"):0;
   if(read("phaseout")>100)throw Error("Phaseout cannot exceed 100%.");
   const payment=Math.max(0,read("guarantee")-read("nitIncome")*read("phaseout")/100);
   const nit=payment*read("nitCount")/1000;
   if(read("nitOffset")>nit)throw Error("Negative income tax offset exceeds gross payments.");
   const sim=fundingScenario(read("corpRate"),read("corpBaseChange"),read("deductionBase"),read("deductionRate"),ubiNet,hcNet,(wage+vat)*share-loss+gains+dividends+joint+extra+read("otherExtra")-1811.795*read("payrollLoss")/100,read("allocation"));
   $("capitalYield").textContent="Annual gains tax "+billion(gains)+" / dividend tax "+billion(dividends)+" / joint adjustment "+billion(joint);
   $("nitResult").textContent="Per return "+dollars(payment)+" / gross "+billion(nit)+" / offset "+billion(read("nitOffset"))+" / incremental "+billion(nit-read("nitOffset"))+" / gap including healthcare after revenue "+billion(nit-read("nitOffset")+hcNet-sim.additional);
   const added=sim.additional,cost=hcNet+ubiNet;
    $("labSummary").textContent="Annual program cost "+billion(cost)+"   /   Net revenue change "+billion(added)+"   /   "+(sim.gap<0?"Surplus ":"Funding gap ")+billion(Math.abs(sim.gap));
   const sliderLabels={payrollLossLabel:read("payrollLoss")+"% · "+billion(1811.795*read("payrollLoss")/100),corpRateLabel:read("corpRate")+"%",corpBaseLabel:read("corpBaseChange")+"%",deductionBaseLabel:billion(read("deductionBase")),deductionRateLabel:read("deductionRate")+"%",simPaymentLabel:"$"+n(read("ubiPayment"),0),simPeopleLabel:n(read("ubiPeople"),1)+"M",simHealthChangeLabel:read("hcChange")+"%",simHealthShareLabel:read("hcFederal")+"%",allocationLabel:read("allocation")+"% UBI / "+(100-read("allocation"))+"% health"};
   Object.entries(sliderLabels).forEach(([id,v])=>$(id).textContent=v);
   const coverage=(fund,need)=>need===0?100:100*fund/need;
   const uc=coverage(sim.ubiFund,sim.ubiNeed),hcPct=coverage(sim.healthFund,sim.healthNeed);
   $("ubiFill").style.width=uc+"%";$("healthFill").style.width=hcPct+"%";
   $("ubiCoverage").textContent=n(uc,1)+"% funded";$("healthCoverage").textContent=n(hcPct,1)+"% funded";
   $("ubiBucket").textContent=billion(sim.ubiFund)+" / "+billion(sim.ubiNeed)+" needed";$("healthBucket").textContent=billion(sim.healthFund)+" / "+billion(sim.healthNeed)+" needed";
   $("simError").hidden=true;
   const downside=sim.gap+(wage+vat)*Math.min(.1,share);
   $("downside").textContent=wage+vat?"At "+n(Math.max(0,share*100-10),1)+"% collection, annual "+(downside<0?"surplus ":"gap ")+billion(Math.abs(downside)):"";
   const simResults={broadYield:billion(wage*share)+" / "+billion(vat*share),corpExtra:billion(sim.corpDelta),corpIncrease:billion(sim.corpDelta),corpTotal:billion(sim.corporate),deductionIncrease:billion(sim.deductionDelta),simUbiCost:billion(ubiNet),simHealthCost:billion(hcNet),simAdditional:billion(sim.additional),simAvailable:billion(sim.available),simUnused:billion(sim.unallocated),simGap:billion(sim.gap)};
   Object.entries(simResults).forEach(([id,v])=>$(id).textContent=v);
    $("scenarioResult").textContent="With the current inputs, net annual revenue changes by "+billion(sim.additional)+". The annual "+(sim.gap<0?"surplus is ":"funding gap is ")+billion(Math.abs(sim.gap))+".";
   const results={hcTotal:billion(hc),hcFederalCost:billion(hc*read("hcFederal")/100),hcCredit:billion(read("hcOffset")),hcNet:billion(hcNet),ubiGross:billion(ubi),ubiNet:billion(ubiNet),baseTax:dollars(old),newTax:dollars(next),taxDelta:dollars(next-old),taxEffective:income?n(100*next/income,2)+"%":"0.00%",combinedCost:billion(cost),cohortTax:billion(extra),newRevenue:billion(added),fundingGap:billion(cost-added)};
   Object.entries(results).forEach(([id,v])=>$(id).textContent=v);$("labError").hidden=true;
  }catch(e){$("labSummary").textContent="Calculation unavailable";resultIds.forEach(id=>$(id).textContent="—");$("labError").textContent=e.message;$("labError").hidden=false;$("simError").textContent=e.message;$("simError").hidden=false;$("scenarioResult").textContent=e.message;for(const id of ["downside","broadYield","corpExtra","corpIncrease","corpTotal","deductionIncrease","simUbiCost","simHealthCost","simAdditional","simAvailable","simUnused","simGap","ubiCoverage","healthCoverage","ubiBucket","healthBucket"])$(id).textContent="—";$("ubiFill").style.width="0%";$("healthFill").style.width="0%";}}
 const linked={simPayment:"ubiPayment",simPeople:"ubiPeople",simHealthChange:"hcChange",simHealthShare:"hcFederal"};
 function sync(source,target){const a=$(source),b=$(target);if(b.type==="range"&&Number.isFinite(Number(a.value))&&a.value!==""){if(Number(a.value)>Number(b.max))b.max=a.value;if(Number(a.value)<Number(b.min))b.min=a.value;}b.value=a.value;}
 function onInput(e){const id=e?.target?.id;if(linked[id])sync(id,linked[id]);else for(const [slider,field] of Object.entries(linked))if(id===field)sync(field,slider);calculate();}
 const scenarioButtons=POLICY_SCENARIOS.map(scenario=>{
  const button=el("button",null,"scenario-option");
  button.id=scenario.id;
  button.type="button";
  button.setAttribute("aria-controls","scenarioInfo");
  button.setAttribute("aria-pressed","false");
  button.append(el("strong",scenario.title),el("span",scenario.summary));
  button.addEventListener("click",()=>loadScenario(scenario));
  $("scenarioOptions").append(button);
  return button;
 });
 function loadScenario(scenario){
  const values={...SIM_DEFAULTS,...scenario?.inputs};
  for(const [id,value] of Object.entries(values)){
   $(id).value=value;
   if(linked[id])sync(id,linked[id]);
  }
  $("taxStatus").value="single";
  $("taxIncome").value=75000;
  resetBrackets();
  cohorts.forEach((income,i)=>{
   $("cohortIncome"+i).value=income;
   $("cohortCount"+i).value=0;
  });
  for(const button of scenarioButtons)button.setAttribute("aria-pressed",String(button.id===scenario?.id));
  const info=$("scenarioInfo");
  info.hidden=!scenario;
  info.open=Boolean(scenario);
  if(scenario){
   $("scenarioTitle").textContent=scenario.title+" · Starting assumptions";
   $("scenarioAssumptions").textContent=scenario.assumptions;
   $("scenarioTradeoff").textContent=scenario.tradeoff;
  }
  calculate();
 }
 $("simReset").addEventListener("click",()=>loadScenario(null));
 resetBrackets();section.addEventListener("input",onInput);$("taxStatus").addEventListener("change",()=>{resetBrackets();calculate();});$("taxReset").addEventListener("click",()=>{resetBrackets();calculate();});calculate();
}
