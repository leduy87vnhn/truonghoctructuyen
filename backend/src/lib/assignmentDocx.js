import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { plainMathText } from './mathtex.js';

// Công thức LaTeX ($...$) → chữ đọc được (x², √2, 3/4) vì bản này dựng bằng thư viện docx không có phương trình
function text(value) {
  return plainMathText(rawText(value));
}

function rawText(value) {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(rawText).join('\n');
  return value.text || value.value || value.prompt || JSON.stringify(value);
}

function blockNodes(block) {
  if (block.type === 'table' && Array.isArray(block.data?.rows)) return [new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: block.data.rows.map(row => new TableRow({ children: row.map(cell => new TableCell({ children: [new Paragraph(text(cell))] })) })) })];
  return [new Paragraph({ children: [new TextRun(text(block.data))] })];
}

export async function buildAssignmentDocx({ assignment, version, questions, includePrivate = false }) {
  const content = version.content || {};
  const children = [new Paragraph({ text: assignment.title, heading: HeadingLevel.TITLE }), new Paragraph({ text: `${assignment.class_name} · ${assignment.subject_name}` }), ...(content.instructions ? [new Paragraph({ text: content.instructions, heading: HeadingLevel.HEADING_2 })] : []), ...(content.blocks || []).flatMap(blockNodes)];
  questions.forEach((q, index) => {
    children.push(new Paragraph({ children: [new TextRun({ text: `Câu ${index + 1}. `, bold: true }), new TextRun(text(q.content))] }));
    if (q.max_points != null) children.push(new Paragraph(`Điểm tối đa: ${q.max_points}`));
    if (includePrivate && q.answer_key) children.push(new Paragraph({ children: [new TextRun({ text: 'Đáp án: ', bold: true }), new TextRun(text(q.answer_key))] }));
    if (includePrivate && q.rubric) children.push(new Paragraph({ children: [new TextRun({ text: 'Rubric: ', bold: true }), new TextRun(text(q.rubric))] }));
  });
  return Packer.toBuffer(new Document({ sections: [{ properties: {}, children }] }));
}
