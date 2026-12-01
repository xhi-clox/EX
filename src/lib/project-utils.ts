/**
 * Helpers shared by the API routes and the client-side dashboard.
 * Kept free of Prisma imports so it can safely run in the browser too.
 */

const QUESTION_TYPES = new Set([
  'passage',
  'fill-in-the-blanks',
  'short',
  'mcq',
  'essay',
  'table',
  'creative',
]);

const STANDARD_MARKS = [5, 8, 10, 15, 20, 25, 30, 40, 50];

const QUESTION_BASE_MARKS: Record<string, number> = {
  passage: 5,
  'fill-in-the-blanks': 1,
  short: 2,
  mcq: 1,
  essay: 5,
  table: 5,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asNumber = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.replace(/[^\d.-]/g, ''));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

/** Counts every actual question, including nested sub-questions. */
export function countQuestions(questions: unknown): number {
  let count = 0;

  const walk = (node: unknown) => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!isRecord(node)) return;

    if (typeof node.type === 'string' && QUESTION_TYPES.has(node.type)) {
      count += 1;
    }

    if (Array.isArray(node.subQuestions)) walk(node.subQuestions);
  };

  walk(questions);
  return count;
}

/** Sums the marks that are actually printed on the paper. */
export function sumQuestionMarks(questions: unknown): number {
  if (!Array.isArray(questions)) return 0;

  let marks = 0;

  for (const node of questions) {
    if (!isRecord(node) || typeof node.type !== 'string') continue;

    if (node.type === 'creative') {
      if (!Array.isArray(node.subQuestions)) continue;
      for (const subQuestion of node.subQuestions) {
        if (!isRecord(subQuestion) || typeof subQuestion.type !== 'string') continue;
        if (!QUESTION_TYPES.has(subQuestion.type) || subQuestion.type === 'creative') continue;
        const value = asNumber(subQuestion.marks);
        if (value !== null) marks += value;
      }
      continue;
    }

    if (!QUESTION_TYPES.has(node.type)) continue;
    const value = asNumber(node.marks);
    if (value !== null) marks += value;
  }

  return Math.round(marks);
}

const positiveMarks = (value: unknown): number => {
  const parsed = asNumber(value);
  return parsed !== null && parsed > 0 ? parsed : 0;
};

const questionWeight = (node: Record<string, unknown>): number => {
  const existing = positiveMarks(node.marks);
  if (existing > 0) return existing;

  const type = typeof node.type === 'string' ? node.type : '';
  if (Array.isArray(node.subQuestions) && node.subQuestions.length > 0) {
    const nested = node.subQuestions.reduce<number>((sum, subQuestion) => {
      if (!isRecord(subQuestion) || typeof subQuestion.type !== 'string') return sum;
      if (!QUESTION_TYPES.has(subQuestion.type) || subQuestion.type === 'creative') return sum;
      return sum + (QUESTION_BASE_MARKS[subQuestion.type] ?? 1);
    }, 0);
    if (nested > 0) return nested;
  }

  return QUESTION_BASE_MARKS[type] ?? 1;
};

const clearNestedQuestionMarks = (node: unknown) => {
  if (Array.isArray(node)) {
    node.forEach(clearNestedQuestionMarks);
    return;
  }
  if (!isRecord(node)) return;

  if (typeof node.type === 'string' && node.type !== 'creative') {
    delete node.marks;
  }
  if (Array.isArray(node.subQuestions)) {
    node.subQuestions.forEach(clearNestedQuestionMarks);
  }
};

const allocateStandardMarks = (weights: number[]): number[] | null => {
  const count = weights.length;
  if (count === 0) return [];

  const values = count === 1 ? [100] : STANDARD_MARKS;
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0) || count;
  const ideal = weights.map((weight) => (weight / totalWeight) * 100);
  const costs = Array.from({ length: count + 1 }, () => Array<number>(101).fill(Number.POSITIVE_INFINITY));
  const choices = Array.from({ length: count + 1 }, () => Array<number | null>(101).fill(null));
  costs[0][0] = 0;

  for (let index = 0; index < count; index += 1) {
    for (let sum = 0; sum <= 100; sum += 1) {
      if (!Number.isFinite(costs[index][sum])) continue;

      for (const value of values) {
        const nextSum = sum + value;
        if (nextSum > 100) continue;

        const cost = costs[index][sum] + (value - ideal[index]) ** 2;
        if (cost < costs[index + 1][nextSum]) {
          costs[index + 1][nextSum] = cost;
          choices[index + 1][nextSum] = value;
        }
      }
    }
  }

  if (!Number.isFinite(costs[count][100])) return null;

  const marks = Array<number>(count).fill(0);
  let sum = 100;
  for (let index = count; index > 0; index -= 1) {
    const value = choices[index][sum];
    if (value === null) return null;
    marks[index - 1] = value;
    sum -= value;
  }
  return marks;
};

const toEnglishDigits = (value: string) =>
  value.replace(/[০-৯]/g, (digit) => String('০১২৩৪৫৬৭৮৯'.indexOf(digit)));

export const isEnglishSubject = (subject: unknown): boolean => {
  if (typeof subject !== 'string') return false;
  const normalized = subject.trim().toLowerCase();
  return normalized === 'english' || normalized.includes('english') || normalized.includes('ইংরেজি');
};

export const stripOptionPrefix = (text: string): string =>
  text.replace(
    /^\s*(?:\(\s*(?:[ivxlcdm]+|[a-z]|[ক-হ])\s*\)|(?:[ivxlcdm]+|[a-z]|[ক-হ])\s*[.)।])\s*/i,
    ''
  );

const cleanNumberingLabel = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.replace(/^[([{]+/, '').replace(/[)\]}।:]+$/, '').trim();
  return cleaned || undefined;
};

const normalizeQuestionOptions = (question: Record<string, unknown>) => {
  if (Array.isArray(question.options)) {
    for (const option of question.options) {
      if (!isRecord(option) || typeof option.text !== 'string') continue;
      option.text = stripOptionPrefix(option.text);
    }
  }

  if (typeof question.numberingLabel === 'string') {
    const cleaned = cleanNumberingLabel(question.numberingLabel);
    if (cleaned) {
      question.numberingLabel = cleaned;
    } else {
      delete question.numberingLabel;
    }
  }

  if (Array.isArray(question.subQuestions)) {
    for (const subQuestion of question.subQuestions) {
      if (isRecord(subQuestion)) normalizeQuestionOptions(subQuestion);
    }
  }
};

/** Keeps saved papers at 100 marks using standard mark values. */
export function normalizePaperMarks(paper: unknown): unknown {
  if (!isRecord(paper)) return paper;

  const next = JSON.parse(JSON.stringify(paper)) as Record<string, unknown>;
  const questions = Array.isArray(next.questions) ? next.questions : [];
  const slots: { node: Record<string, unknown>; weight: number }[] = [];

  for (const question of questions) {
    if (!isRecord(question) || typeof question.type !== 'string') continue;
    normalizeQuestionOptions(question);

    if (question.type === 'creative') {
      const subQuestions = Array.isArray(question.subQuestions) ? question.subQuestions : [];
      for (const subQuestion of subQuestions) {
        if (!isRecord(subQuestion) || typeof subQuestion.type !== 'string') continue;
        if (!QUESTION_TYPES.has(subQuestion.type) || subQuestion.type === 'creative') continue;

        slots.push({ node: subQuestion, weight: questionWeight(subQuestion) });
        if (Array.isArray(subQuestion.subQuestions)) {
          subQuestion.subQuestions.forEach(clearNestedQuestionMarks);
        }
      }
      continue;
    }

    if (!QUESTION_TYPES.has(question.type)) continue;

    slots.push({ node: question, weight: questionWeight(question) });
    if (Array.isArray(question.subQuestions)) {
      question.subQuestions.forEach(clearNestedQuestionMarks);
    }
  }

  const marks = allocateStandardMarks(slots.map((slot) => slot.weight));
  if (marks) {
    slots.forEach((slot, index) => {
      slot.node.marks = marks[index];
    });
  }

  next.totalMarks = 100;

  const isEnglish = isEnglishSubject(next.subject);
  next.marksFormat = isEnglish ? 'english-numeric' : 'bangla-numeric';

  if (isEnglish) {
    for (const question of questions) {
      if (!isRecord(question)) continue;
      if (!Array.isArray(question.subQuestions) || question.subQuestions.length === 0) continue;
      question.numberingFormat = question.type === 'mcq' ? 'roman' : 'english-alpha';
    }
  }

  if (isEnglish && Array.isArray(next.headerTemplate)) {
    for (const row of next.headerTemplate) {
      if (!isRecord(row) || !Array.isArray(row.cells)) continue;
      for (const cell of row.cells) {
        if (!isRecord(cell) || typeof cell.text !== 'string') continue;
        if (cell.text.includes('পূর্ণমান')) {
          cell.text = toEnglishDigits(cell.text);
        }
      }
    }
  }

  return next;
}

export interface PaperStats {
  questionCount: number;
  totalMarks: number;
  hasPaper: boolean;
}

export function getPaperStats(paper: unknown): PaperStats {
  if (!isRecord(paper)) {
    return { questionCount: 0, totalMarks: 0, hasPaper: false };
  }

  const questions = paper.questions;
  const computedMarks = sumQuestionMarks(questions);
  const paperMarks = asNumber(paper.totalMarks);

  return {
    questionCount: countQuestions(questions),
    totalMarks: computedMarks > 0 ? computedMarks : paperMarks ?? 0,
    hasPaper: true,
  };
}

/** A tiny, deterministic colour token for a subject badge. */
export function subjectTone(subject: string): {
  badge: string;
  dot: string;
  bar: string;
} {
  const palettes = [
    { badge: 'bg-[#e3f2ee] text-[#397d73]', dot: 'bg-[#4ca783]', bar: 'bg-[#75bdb0]' },
    { badge: 'bg-[#e8eefb] text-[#3d5f9a]', dot: 'bg-[#5f83c7]', bar: 'bg-[#8aa6d8]' },
    { badge: 'bg-[#fbe8e4] text-[#a65346]', dot: 'bg-[#d97766]', bar: 'bg-[#e5a294]' },
    { badge: 'bg-[#fff1dc] text-[#a66b1d]', dot: 'bg-[#d9912e]', bar: 'bg-[#e8b56f]' },
    { badge: 'bg-[#f0e9fb] text-[#6d4fa3]', dot: 'bg-[#9270c8]', bar: 'bg-[#b7a0db]' },
  ];

  let hash = 0;
  for (let index = 0; index < subject.length; index += 1) {
    hash = (hash * 31 + subject.charCodeAt(index)) >>> 0;
  }

  return palettes[hash % palettes.length];
}

export function formatMarks(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}
