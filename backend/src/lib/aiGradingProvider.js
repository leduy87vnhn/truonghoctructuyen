import { gradeAnswers } from './ai.js';

const plain = value => value && typeof value === 'object' && 'text' in value ? value.text : value;
export function deterministicGrade(items) {
  return items.map(item => {
    const expected=JSON.stringify(plain(item.answerKey)??null),actual=JSON.stringify(plain(item.answer)??null);
    const matched=expected!=='null'&&expected===actual;
    return { id:item.id,score:matched?Number(item.maxPoints||0):0,feedback:matched?'Đáp án phù hợp.':'Cần giáo viên xem lại đáp án.',confidence:expected==='null'?0.2:0.95,evidence:{answer:item.answer} };
  });
}
export async function runGradingProvider({provider,items}) {
  if(provider==='LOCAL')return deterministicGrade(items);
  const results=await gradeAnswers({items:items.map(x=>({id:x.id,type:'essay',content:plain(x.content)||'',points:Number(x.maxPoints||0),correct_answer:plain(x.answerKey),rubric:x.rubric||'',answerText:plain(x.answer)})),locale:'vi'});
  return results.map(x=>({...x,evidence:{extractedAnswer:x.extracted_answer}}));
}
