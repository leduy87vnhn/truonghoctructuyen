const DAY=86400000;
export function expandRecurrence(event,recurrence,from,to,{limit=500}={}){
  const start=new Date(event.starts_at),end=new Date(event.ends_at),rangeStart=new Date(from),rangeEnd=new Date(to),duration=end-start;
  const occurrence=at=>({...event,occurrence_key:at.toISOString(),starts_at:at.toISOString(),ends_at:new Date(at.getTime()+duration).toISOString()});
  if(!recurrence)return start<rangeEnd&&end>rangeStart?[occurrence(start)]:[];
  const rule=recurrence.rule||{},frequency=rule.frequency||'DAILY',interval=Math.max(1,Number(rule.interval||1));
  const weekdays=rule.byWeekday?.length?rule.byWeekday:[start.getUTCDay()],until=recurrence.until_at?new Date(recurrence.until_at):null,maxCount=recurrence.count?Number(recurrence.count):Infinity,out=[];
  let cursor=new Date(start),generated=0,guard=0;
  while(cursor<rangeEnd&&generated<maxCount&&out.length<limit&&guard++<10000){
    const days=Math.floor((cursor-start)/DAY),eligible=frequency==='DAILY'?days%interval===0:Math.floor(days/7)%interval===0&&weekdays.includes(cursor.getUTCDay());
    if(eligible){if(until&&cursor>until)break;generated++;const item=occurrence(cursor);if(cursor<rangeEnd&&new Date(item.ends_at)>rangeStart)out.push(item);}
    cursor=new Date(cursor.getTime()+DAY);
  }
  return out;
}
