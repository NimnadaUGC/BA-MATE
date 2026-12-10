import type { Project } from './types';

type AuditCriterionDraft = {
  source_ids: string[];
  acceptance_criteria: string[];
  title?: string;
  statement?: string;
  goal?: string;
};

const auditLanguage = /\baudit\b|\b(?:logs?|logging|logged)\b(?!\s+(?:in|into|out)\b)/i;

function normalized(value: string): string {
  const words = value.normalize('NFKC').toLowerCase().replace(/\btime[\s-]+stamp\b/g, 'timestamp').match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.map(word => {
    if (word.endsWith('ies') && word.length > 4) return word.slice(0, -3) + 'y';
    if (word.endsWith('s') && word.length > 3 && !word.endsWith('ss') && !word.endsWith('us')) return word.slice(0, -1);
    return word;
  }).join(' ');
}

function mentions(text: string, field: string): boolean {
  return ` ${text} `.includes(` ${normalized(field)} `);
}

/** Recognize explicitly enumerated audit fields in a recorded answer. Free-form decisions still need human review. */
function enumeratedFields(answer: string): string[] {
  const sentences = answer.split(/[.!?\n]+/);
  for (const sentence of sentences) {
    const list = sentence.trim().match(/^(?:(?:required )?audit fields\s*:\s*|(?:keep|record|capture|include|log)\s+)(.+?)(?=\s+(?:for (?:each|every|all)|in (?:the|an?) (?:audit record|audit trail|log)|when|per)\b|$)/i)?.[1];
    if (!list?.includes(',')) continue;
    const fields = list.split(/,\s*(?:and\s+)?|\s+and\s+/i)
      .map(field => field.trim().replace(/^(?:the|an?)\s+/i, ''))
      .filter(Boolean);
    if (fields.length >= 3 && fields.every(field => /^[\p{L}\p{N} -]{2,48}$/u.test(field))) return [...new Set(fields)];
  }
  return [];
}

export function auditFieldCoverage(project: Project, draft: AuditCriterionDraft) {
  const cited = new Set(draft.source_ids);
  const criteria = draft.acceptance_criteria.map(normalized);
  const itemText = [draft.title, draft.statement, draft.goal, ...draft.acceptance_criteria].filter(Boolean).join(' ');
  const auditItem = auditLanguage.test(itemText);
  return project.clarifications
    .filter(answer => answer.status === 'Answered' && cited.has(answer.id)
      && (!answer.goalId || answer.goalId === project.activeGoalId))
    .flatMap(answer => {
      const answerText = answer.answer ?? '';
      if (!auditItem && !auditLanguage.test(`${answer.question} ${answerText}`)) return [];
      const fields = enumeratedFields(answerText);
      const checked = fields.map(field => ({
        field,
        criterionNumbers: criteria.flatMap((criterion, index) => mentions(criterion, field) ? [index + 1] : []),
      }));
      // A shared answer can also support a non-audit item. Only review items that describe auditing or list audit fields.
      if (!checked.length || (!auditItem && checked.filter(field => field.criterionNumbers.length > 0).length < 2)) return [];
      return [{ answerId: answer.id, fields: checked }];
    });
}
