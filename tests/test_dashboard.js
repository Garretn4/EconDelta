"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const project=path.join(__dirname,"..");
const script=fs.readFileSync(path.join(project,"site/app.js"),"utf8").replace(/main\(\)\.catch\([^\n]+\);/,"");
const ctx=vm.createContext({console});vm.runInContext(script,ctx);
const evalIn=s=>vm.runInContext(s,ctx);
assert.equal(evalIn("progressiveTax(75000,TAX_FLOORS.single,BASE_RATES)"),11212);
assert.equal(evalIn("progressiveTax(75000,TAX_FLOORS.joint,BASE_RATES)"),8504);
assert.equal(evalIn("progressiveTax(0,TAX_FLOORS.single,BASE_RATES)"),0);
assert.equal(evalIn("progressiveTax(12400,TAX_FLOORS.single,BASE_RATES)"),1240);
assert.throws(()=>evalIn("progressiveTax(75000,[0,100,99],[10,12,22])"));
assert.throws(()=>evalIn("progressiveTax(75000,[0,100],[10,101])"));
const seed=JSON.parse(fs.readFileSync(path.join(project,"site/data/seed.json")));
ctx.series=seed.series;
// The overview's quarter selector intersects these nine series (see main); other quarterly series may have gaps.
ctx.overviewKeys=["output","hours","productivity","compensation","labor_share","personal_tax","social_insurance","corporate_tax","receipts"];
const count=evalIn("commonDates(series.filter(s=>overviewKeys.includes(s.key))).length");
assert.equal(count,76);
for(const [limit,expected] of [[5,5],[20,20],[40,40],[999,76]]){
 ctx.limit=limit;assert.equal(evalIn("commonDates(series.filter(s=>overviewKeys.includes(s.key))).slice(-limit).length"),expected);
}
assert.equal(evalIn("commonDates(series.filter(s=>['individual_income_tax','corporate_income_tax_annual'].includes(s.key))).length"),5);
console.log("Tax schedule and history data tests passed.");
// Exercise real chart rendering and form handlers using a minimal DOM contract.
// This validates generated SVG paths and live calculation outputs, not browser layout.
const nodes=new Map();
class Node {
 constructor(tag="div",id=""){this.tag=tag;this.id=id;this.children=[];this.style={};this.attrs={};this.listeners={};this.textContent="";this.hidden=false;this.value="";this.validity={rangeUnderflow:false,rangeOverflow:false};this.namespaceURI="http://www.w3.org/2000/svg";if(id)nodes.set(id,this);}
 append(...args){this.children.push(...args);}
 replaceChildren(...args){this.children=args;}
 setAttribute(k,v){this.attrs[k]=v;}
 getAttribute(k){return this.attrs[k];}
 addEventListener(k,f){this.listeners[k]=f;}
 get valueAsNumber(){return this.value===""?NaN:Number(this.value);}
 set innerHTML(html){for(const m of html.matchAll(/<(\w+)[^>]*\bid="([^"]+)"[^>]*>/g)){const child=new Node(m[1],m[2]);const v=m[0].match(/\bvalue="([^"]+)"/);if(v)child.value=v[1];if(m[2]==="taxStatus")child.value="single";} }
 set id(v){this._id=v;if(v)nodes.set(v,this);}
 get id(){return this._id;}
}
const method=new Node("section","method");method.parentNode={insertBefore(){}};
ctx.document={getElementById:id=>nodes.get(id),createElement:t=>new Node(t),createElementNS:(ns,t)=>new Node(t),createTextNode:t=>t,querySelector:()=>null,head:new Node("head")};
evalIn("mountFiscalLab(Object.fromEntries(series.map(x=>[x.key,x])))");
const get=id=>nodes.get(id);
assert.equal(get("hcTotal").textContent,"$5.300T");
assert.equal(get("hcNet").textContent,"$3.657T");
assert.equal(get("ubiGross").textContent,"$3.120T");
assert.equal(get("combinedCost").textContent,"$6.777T");
assert.equal(get("baseTax").textContent,"$11,212.00");
const change=()=>[...nodes.values()].find(n=>n.id==="policy-lab").listeners.input();
get("ubiPayment").value="500";change();assert.equal(get("ubiGross").textContent,"$1.560T");
get("rate2").value="30";change();assert.equal(get("taxDelta").textContent,"$1,968.00");
get("cohortCount2").value="10";change();assert.equal(get("cohortTax").textContent,"$19.7B");
get("floor2").value="100";change();assert.equal(get("labError").hidden,false);
get("taxReset").listeners.click();assert.equal(get("labError").hidden,true);
get("taxStatus").value="joint";get("taxStatus").listeners.change();assert.equal(get("baseTax").textContent,"$8,504.00");
new Node("div","testChart");new Node("div","testLegend");
for(const limit of [5,20,40,999]){
 ctx.limit=limit;evalIn("draw('testChart','testLegend',series.filter(s=>s.key==='output'),{limit})");
 const svg=get("testChart").children[0];const path=svg.children.find(n=>n.tag==="path");
 assert.equal(path.attrs.d.split(/[ML]/).length-1,limit===999?76:limit);
}
console.log("Chart redraw and live fiscal form tests passed (DOM contract).");

ctx.latest={};
const historical=evalIn("historicalMetrics(Object.fromEntries(series.map(x=>[x.key,x])),'2025-07-01',latest)");
assert.equal(historical.labor_share_index,95.254);
// Backfilled monthly history: 2025 Q3 reads September 2025 (BLS, via FRED).
assert.deepEqual([...historical.unemployment],["2025-09-01",4.4]);
assert.deepEqual([...historical.payroll_change],["2025-09-01",76]);
// A missing month must stay missing: drop August 2025 and the September change becomes unavailable.
ctx.gapSeries=seed.series.map(x=>x.key==="payroll"?{...x,observations:x.observations.filter(([d])=>d!=="2025-08-01")}:x);
assert.equal(evalIn("historicalMetrics(Object.fromEntries(gapSeries.map(x=>[x.key,x])),'2025-07-01',latest)").payroll_change[1],null);
const recent=evalIn("historicalMetrics(Object.fromEntries(series.map(x=>[x.key,x])),'2026-07-01',latest)");
assert.equal(recent.unemployment[1],4.2);
assert.equal(recent.labor_share_index,93.279);
assert.notEqual(historical.output_yoy,recent.output_yoy);
assert.equal(evalIn("historicalMetrics(Object.fromEntries(series.map(x=>[x.key,x])),'2007-10-01',latest).output_yoy"),null);
console.log("Historical reference tests passed; unavailable observations remain missing.");
ctx.latest={...recent,unemployment:seed.series.find(s=>s.key==="unemployment").observations.at(-1),
 payroll_change:seed.seed_payroll_change};
ctx.comparisonHost=new Node();
evalIn(`renderComparison(comparisonHost,indicatorRows.filter(row=>!row.fiscal),latest,
 historicalMetrics(Object.fromEntries(series.map(x=>[x.key,x])),"2025-07-01",latest),"latest","2025-07-01")`);
const [,comparisonHead,comparisonBody]=ctx.comparisonHost.children[0].children;
assert.deepEqual(comparisonHead.children[0].children.map(n=>n.textContent),
 ["Indicator","Latest releases","2025 Q3","Change"]);
const outputRow=comparisonBody.children[0].children;
assert.equal(outputRow[1].children[0].textContent,"+2.60%");
assert.equal(outputRow[2].children[0].textContent,"+3.02%");
assert.equal(outputRow[3].textContent,"-0.43 pp");
const payrollRow=comparisonBody.children[5].children;
assert.equal(payrollRow[1].children[1].textContent,"2026-11");
assert.equal(payrollRow[2].children[0].textContent,"+76k jobs");
assert.equal(payrollRow[2].children[1].textContent,"2025-09");
assert.equal(payrollRow[3].textContent,"-82 k jobs");
evalIn("draw('testChart','testLegend',series.filter(s=>s.key==='output'),{limit:5,reference:'2026-07-01',comparison:'2025-07-01'})");
assert.match(get("testChart").children[0].attrs["aria-label"],/Selected at 2026 Q3/);
assert.match(get("testChart").children[0].attrs["aria-label"],/Comparison at 2025 Q3/);
evalIn("draw('testChart','testLegend',series.filter(s=>s.key==='output'),{limit:5,comparison:'2025-04-01'})");
assert.match(get("testChart").children[1].children[0].textContent,/2025 Q2 comparison outside plotted dates/);

const staticCase=evalIn("fundingScenario(35,0,100,37,3120,3657,0,50)");
assert.ok(Math.abs(staticCase.corpDelta-254.2766666667)<1e-8);
assert.equal(staticCase.deductionDelta,37);
assert.ok(Math.abs(staticCase.ubiFund+staticCase.healthFund+staticCase.unallocated-staticCase.available)<1e-8);
const full=evalIn("fundingScenario(50,0,1000,50,10,20,0,50)");
assert.equal(full.ubiFund,10);
assert.equal(full.healthFund,20);
assert.ok(full.unallocated>0);
const low=evalIn("fundingScenario(10,0,0,0,100,100,0,50)");
assert.equal(low.available,0);
assert.equal(low.ubiFund,0);
assert.ok(low.gap>200);
get("interaction").value="0";get("corpRate").value="35";get("deductionBase").value="100";change();
assert.equal(get("corpIncrease").textContent,"$254.3B");
assert.equal(get("deductionIncrease").textContent,"$37.0B");
assert.ok(parseFloat(get("ubiFill").style.width)>0);
get("allocation").value="100";change();
assert.equal(get("healthFill").style.width,"0%");
get("simPayment").value="1500";
nodes.get("policy-lab").listeners.input({target:{id:"simPayment"}});
assert.equal(get("ubiPayment").value,"1500");
assert.equal(get("ubiGross").textContent,"$4.680T");
get("simReset").listeners.click();
assert.equal(get("corpIncrease").textContent,"$0.0B");
assert.equal(get("ubiPayment").value,1000);
get("cohortCount2").value="10";
get("otherExtra").value="100";
get("smaller-rollout").listeners.click();
assert.match(get("labError").textContent,/joint revenue/);get("interaction").value="0";change();
assert.equal(get("simPeople").value,100);
assert.equal(get("hcFederal").value,60);
assert.equal(get("ubiGross").textContent,"$600.0B");
assert.equal(get("deductionIncrease").textContent,"$75.0B");
assert.equal(get("cohortCount2").value,0);
assert.equal(get("otherExtra").value,0);
assert.equal(get("scenarioInfo").open,true);
assert.match(get("scenarioResult").textContent,/funding gap/);
get("diversify-revenue").listeners.click();
assert.match(get("labError").textContent,/joint revenue/);get("interaction").value="0";change();
assert.equal(get("simPeople").value,260);
assert.equal(get("payrollLoss").value,10);
assert.equal(get("smaller-rollout").attrs["aria-pressed"],"false");
get("simReset").listeners.click();
assert.equal(get("scenarioInfo").hidden,true);
assert.equal(get("payrollLoss").value,0);
console.log("Corporate and deduction reform, funding conservation, sliders, and reset tests passed.");
for(const [id,cost,revenue] of [["cash-pilot","$1.042T","$1.117T"],["mixed-plan","$2.137T","$2.323T"],["full-stress","$6.777T","$6.877T"]]){
 get(id).listeners.click();
 assert.match(get("labError").textContent,/taxable base/);
 get("wageBase").value=12000;get("vatBase").value=10000;get("interaction").value=0;change();
 assert.equal(get("combinedCost").textContent,cost);
 assert.equal(get("newRevenue").textContent,revenue);
 assert.match(get("scenarioResult").textContent,/surplus/);
}
assert.match(get("downside").textContent,/649.9B/);
get("simReset").listeners.click();
assert.equal(get("newRevenue").textContent,"$0.0B");

// Integrated plane: render a synthetic plane through the same DOM contract.
for(const id of ["systemFlow","systemSummary","incomeChart","incomeLegend","federalChart","federalLegend","coverage"])new Node("div",id);
const quarters=["2025-04-01","2025-07-01","2025-10-01","2026-01-01","2026-04-01","2026-07-01"];
const line=(key,label,base)=>({key,label,observations:quarters.map((d,i)=>[d,base+i/10])});
const plane={
 stages:[
  {id:"adoption",title:"AI adoption",question:"Q?",nodes:[
   {key:"ai_use",label:"Businesses using AI",status:"ok",format:"percent",frequency:"BW",value:24.6,change:7.3,change_kind:"pp",change_from:"2025-11-16",period:"2026-11-15",spark:[["2026-10-18",24.2],["2026-11-15",24.6]],sources:["ai_use"]},
   {key:"ai_worker_use",label:"Employees using generative AI",status:"ok",format:"percent",frequency:"BW",value:27.9,change:null,change_kind:"pp",change_from:null,period:"2026-11-15",spark:[["2026-11-15",27.9]],sources:["ai_worker_use"]}],
   gaps:[{label:"Announced layoffs",status:"not_collected",source:"State WARN notices",why:"Direct evidence."}]},
  {id:"receipts",title:"Federal receipts",question:"Q?",nodes:[
   {key:"receipts_gdp",label:"Federal current receipts",status:"ok",format:"share_gdp",frequency:"Q",value:18.4443,change:-0.2226,change_kind:"pp",change_from:"2025-07-01",period:"2026-07-01",spark:[["2026-04-01",18.5],["2026-07-01",18.44]],sources:["receipts","gdp"]},
   {key:"treasury_receipts_12m",label:"Treasury cash receipts",status:"ok",format:"billions",frequency:"M",value:5388.874,change:0.79,change_kind:"pct",change_from:"2025-11-01",period:"2026-11-01",spark:[],sources:["mts_total"]},
   {key:"customs_12m",label:"Customs duties",status:"not_collected",format:"billions",frequency:"M",sources:["mts_customs"]}],gaps:[]}
 ],
 charts:{income:[line("labor_comp_gdp","Employee compensation",49),line("profits_gdp","Corporate profits",16)],
         federal:[line("expenditures_gdp","Expenditures",23),line("receipts_gdp","Receipts",18),line("social_benefits_gdp","Social benefits",11)]},
 coverage:[{key:"gdp",label:"GDP",publisher:"BEA",frequency:"Q",stage:"receipts",latest:"2026-07-01",age_days:75,status:"current"},
           {key:"payroll",label:"Payroll",publisher:"BLS",frequency:"M",stage:"context",status:"empty"},
           {key:"ai_use",label:"AI use",publisher:"Census",frequency:"BW",stage:"adoption",latest:"2026-11-15",age_days:29,status:"current"}],
 summary:{nodes:5,with_data:4,gaps:1}
};
const stubInspector={button:item=>{const b=new Node("button");b.textContent=item.label;return b;}};
const stubSeries={ai_use:{label:"AI use"},receipts:{label:"Receipts"},gdp:{label:"GDP"},mts_total:{label:"MTS"}};
ctx.plane=plane;ctx.stubInspector=stubInspector;ctx.stubSeries=stubSeries;
evalIn(`renderSystem(plane,stubSeries,stubInspector,{mode:"verified_seed",as_of:"2026-12-12"})`);
const stages=get("systemFlow").children;
assert.equal(stages.length,2);
const tiles=stage=>stage.children.filter(c=>c.tag==="article");
assert.equal(tiles(stages[1]).length,2,"only indicators are displayed");
const text=node=>node.children.map(c=>typeof c==="string"?c:c.textContent+text(c)).join("");
const [aiTile,workerTile]=tiles(stages[1]);
assert.equal(aiTile.children[1].textContent,"24.6%");
assert.equal(aiTile.children[2].textContent,"▲ +7.3 pp vs 2025-11-16");
assert.equal(workerTile.children[2].textContent,"No observation a year earlier");
assert.doesNotMatch(text(stages[1]),/State WARN notices/);
const [receiptTile,treasuryTile,missingTile]=tiles(stages[0]);
assert.equal(receiptTile.children[1].textContent,"18.4%");
assert.match(text(receiptTile.children[1]),/ of GDP/);
assert.equal(receiptTile.children[2].textContent,"▼ −0.22 pp vs 2025 Q3");
assert.equal(treasuryTile.children[1].textContent,"$5.39T");
assert.equal(missingTile.className,"tile missing");
assert.equal(missingTile.children[1].textContent,"No observation");
const spark=aiTile.children[3];
assert.equal(spark.children.length,2,"sparkline has a path and an accent end point");
assert.equal(spark.children[1].attrs.fill,"#953f20");
assert.equal(get("systemSummary").textContent,"Indicators by topic");
const coverageRows=get("coverage").children;
assert.deepEqual(coverageRows.map(r=>r.children[1].textContent),["AI adoption","Federal receipts","Context only"]);
assert.equal(coverageRows[2].children[6].textContent,"○ No observations");
const federalPaths=get("federalChart").children[0].children.filter(n=>n.tag==="path");
assert.deepEqual(federalPaths.map(p=>p.attrs.stroke),["#202321","#9a401e","#878983"]);
assert.ok(get("federalChart").children[0].children.filter(n=>n.tag==="line").every(l=>!l.attrs["stroke-dasharray"]||l.attrs.y1===24),"gridlines are solid");
console.log("Integrated plane rendering tests passed (DOM contract).");

get("simReset").listeners.click();
get("gainsRate").value=5;change();
assert.match(get("labError").textContent,/realized gains/);
get("gainsBase").value=100;get("divRate").value=10;get("divBase").value=50;change();
assert.match(get("labError").textContent,/joint revenue/);
get("interaction").value=-2;get("guarantee").value=12000;get("nitIncome").value=10000;
get("phaseout").value=50;get("nitCount").value=2;change();
assert.equal(get("newRevenue").textContent,"$8.0B");
assert.match(get("nitResult").textContent,/gross .14.0B/);

get("simReset").listeners.click();
get("laborShock").value=10;change();
assert.match(get("labError").textContent,/exposed/);
get("wageExposure").value=200;change();
assert.match(get("shockResult").textContent,/20.0B/);
vm.runInContext(fs.readFileSync(path.join(project,"site/research.js"),"utf8"),ctx);
assert.equal(evalIn("quarterlyMean([['2020-01-01',3],['2020-03-01',6]]).length"),0);
assert.equal(evalIn("quarterlyMean([['2020-01-01',3],['2020-02-01',6],['2020-03-01',9]])[0][1]"),6);
assert.equal(evalIn("relativeSeries([['a',10],['b',1]],[['a',5]])[0][1]"),200);
assert.equal(evalIn("relativeSeries([['a',10]],[['a',0]]).length"),0);
assert.equal(evalIn("pairedYears([['2020-01-01',1],['2021-01-01',2]],[['2020-01-01',1],['2021-01-01',3]]).ahead"),1);
console.log("Capital taxes, transfers, labor shock and research transforms passed.");
