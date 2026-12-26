import { plainMathText, tidyMath } from './mathtex.js';

export const readableAssignmentText = (value) => typeof value === 'string' ? plainMathText(tidyMath(value)) : value;

// Assignment drafts use plain text fields, so keep formulas readable while editing.
export function readableAssignmentQuestion(question) {
  return {
    ...question,
    content: readableAssignmentText(question.content),
    options: question.options?.map((option) => ({ ...option, text: readableAssignmentText(option.text) })) || [],
    correct_answer: Array.isArray(question.correct_answer)
      ? question.correct_answer.map(readableAssignmentText)
      : readableAssignmentText(question.correct_answer),
    explanation: readableAssignmentText(question.explanation),
    rubric: readableAssignmentText(question.rubric),
  };
}

export function readableDraftQuestion(question) {
  return {
    ...question,
    content: { ...question.content, text: readableAssignmentText(question.content?.text) },
    answer_key: question.answer_key?.text === undefined ? question.answer_key
      : { ...question.answer_key, text: readableAssignmentText(question.answer_key.text) },
    rubric: readableAssignmentText(question.rubric),
  };
}
