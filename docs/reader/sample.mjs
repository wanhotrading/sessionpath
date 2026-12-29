// Illustrative session for layout review only. No publisher claims or links.
export function sampleSession(){
 const clock=Date.parse('2026-04-15T12:34:00Z');
 const rows=[
  [4,'financialjuice','US core inflation rises 0.2% in March, below the 0.3% forecast','Macro','US CORE CPI MoM ACTUAL 0.2% (FORECAST 0.3%, PREVIOUS 0.4%)',true],
  [4,'financialjuice','US headline CPI rises 2.6% year over year, in line with expectations','Macro','US CPI YoY ACTUAL 2.6% (FORECAST 2.6%, PREVIOUS 2.7%)'],
  [6,'cnbc','Treasury yields drift lower ahead of the US inflation report','Rates','Traders are watching short-dated Treasury yields for changes in the expected path of interest rates.'],
  [10,'wallstreetcn','European stocks advance as technology shares lead morning gains','US indices','Technology stocks lead the move, while energy shares trail the broader market.'],
  [14,'financialjuice','OPEC keeps its global oil demand growth forecast unchanged','Crude oil','The monthly outlook leaves the demand forecast unchanged. Supply figures are due later in the session.'],
  [21,'official','Central bank announces an unscheduled interest rate cut','Rates','An unscheduled quarter-point cut brings the policy rate to 3.50%. The statement points to weakening domestic demand.',true],
  [26,'cnbc','Dollar steady against the yen as US traders await price data','FX','The dollar trades in a narrow range against the yen before the next US data release.'],
  [29,'financialjuice','UK manufacturing output increases for the second month','Macro','UK MANUFACTURING MoM ACTUAL 0.5% (FORECAST 0.3%, PREVIOUS 0.1%)'],
  [37,'abcnews','Port operators resume overnight freight service after weather delays','Shipping','Freight services have restarted. Some outbound shipments still face delays.'],
  [39,'financialjuice','Gold holds near the previous close as real yields ease','Gold','Trading activity remains light ahead of the US session.'],
  [42,'cnbc','US stock futures edge up ahead of the inflation release','US indices','Nasdaq futures led a modest advance in early trading.'],
  [53,'wallstreetcn','Brent futures slip as traders assess the latest oil demand outlook','Crude oil','Attention turns to weekly inventory figures and the next supply update.'],
  [55,'official','Treasury confirms the size of this week’s note auctions','Rates','The Treasury kept its scheduled auction sizes steady.'],
  [70,'financialjuice','Japan industrial output revised higher in final reading','Macro','INDUSTRIAL OUTPUT MoM ACTUAL 0.7% (FORECAST 0.6%, PREVIOUS 0.6%)']
 ];
 const items=rows.map(([ago,source,title,category,detail,urgent],i)=>({id:'sample-'+i,source,title,categories:[category],detail,urgent:!!urgent,publishedAt:new Date(clock-ago*60000).toISOString()}));
 const impact=(index,brief)=>({status:'ready',items:[items[index]],at:Date.parse(items[index].publishedAt),brief});
 return {clock,items,hour:{end:Date.parse('2026-04-15T12:00:00Z'),status:'ready',brief:{summary:'Gold was steady as real yields eased. US stock futures edged higher ahead of inflation data, while Brent slipped on a softer demand outlook.'}},
 impacts:[impact(0,{summary:'Core prices rose more slowly than expected. Headline inflation matched the annual forecast.',markets:'Lower rate expectations could support Nasdaq futures and gold if real yields fall.',currencies:'The dollar could weaken against the euro and yen if US yields decline faster than their counterparts.',headwinds:'Dollar strength and bank margins could come under pressure.',tailwinds:'Lower borrowing costs could support growth stocks.',uncertainty:'Watch for revisions and whether services inflation also cools.'}),
 impact(5,{summary:'An unexpected rate cut followed signs of weaker domestic demand.',markets:'Short-term yields could fall as the market adjusts to an earlier easing cycle.',currencies:'Lower local yields may reduce demand for the currency.',headwinds:'Currency weakness could lift import costs.',tailwinds:'Lower rates could help borrowers refinance.',uncertainty:'Further cuts depend on domestic activity and prices.'})]};
}
