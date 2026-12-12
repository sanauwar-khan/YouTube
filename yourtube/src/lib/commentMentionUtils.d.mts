export function getMentionQuery(value: string, caret: number): string | null;
export function insertMention(value: string, caret: number, username: string): { value: string; caret: number };
export function normalizeMentionHandle(value: string): string;
