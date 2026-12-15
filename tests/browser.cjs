const {chromium}=require("playwright"),fs=require("fs"),assert=require("node:assert/strict");
(async()=>{
 const browser=await chromium.launch(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{});
 try{
 const page=await browser.newPage();
 const errors=[];
 page.on("console",m=>{if(m.type()==="error")errors.push(m.text())});
 page.on("pageerror",e=>errors.push(e.message));
 await page.route("http://localhost/**",route=>{
  const path=new URL(route.request().url()).pathname;
  return route.fulfill({path:(process.env.SITE_DIR||"site")+(path==="/"?"/index.html":path)});
 });
 await page.goto("http://localhost/");
 await page.waitForSelector("#livingPlot svg");
 console.log(await page.locator("#error").textContent(),errors);
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:860});
  for(const view of ["system","overview","corporate","wealth","costs","fiscal","policy-lab","method"]){
   await page.click('[data-view="'+view+'"]',{timeout:2500});
   assert(await page.locator("#"+view).isVisible());
   assert.doesNotMatch(await page.locator("body").innerText(),/snapshot|links still need|not collected yet/i);
   assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth && document.querySelector("main").scrollWidth<=innerWidth));
   if(view==="costs"){
    const controls=page.locator("#costs select");
    await controls.nth(0).selectOption("education");
    await controls.nth(1).selectOption("nominal");
    await controls.nth(2).selectOption("2010-01-01");
    assert(await page.locator("#basketPlot svg").isVisible());
    await page.locator("#costs summary").click();
    assert.match(await page.locator("#costs details a").first().getAttribute("href"),/^data:text\/csv/);
    assert.equal(await page.locator("#costs tr").nth(1).locator("td").first().textContent(),"2010 Q1");
   }
  }
 }
 console.log(await page.locator("#outcomes .period-controls+p").textContent());
 assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
