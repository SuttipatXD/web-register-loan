import { test } from '@playwright/test';

export interface CaseDescription {
  /** Short case code, e.g. 'TC05' — kept out of the test title, shown as an annotation instead. */
  id?: string;
  /** The rule / condition being tested, in plain words. */
  rule: string;
  /** What the test does, step by step. */
  steps: string;
  /** What should happen. */
  expected: string;
  /** Test data worth knowing (IDs, dates, ...). */
  data?: string;
  /** Anything to prepare or watch out for before running. */
  prerequisite?: string;
}

/**
 * Puts what a non-technical reader needs to know about the case into the HTML report
 * (shown under the test as annotations): condition, steps and expected result.
 */
export function describeCase(info: CaseDescription): void {
  const notes = test.info().annotations;
  if (info.id) notes.push({ type: 'รหัสเคส', description: info.id });
  notes.push({ type: 'เงื่อนไข', description: info.rule });
  if (info.prerequisite) notes.push({ type: 'ต้องเตรียม', description: info.prerequisite });
  notes.push({ type: 'ขั้นตอน', description: info.steps });
  notes.push({ type: 'ผลที่คาดหวัง', description: info.expected });
  if (info.data) notes.push({ type: 'ข้อมูลที่ใช้', description: info.data });
}
