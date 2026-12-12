export function getMentionQuery(value, caret) {
  const match = String(value).slice(0, caret).match(/(?:^|\s)@([\p{L}\p{M}\p{N}_-]{0,40})$/u);
  return match ? match[1] : null;
}

export function insertMention(value, caret, username) {
  const suffix = String(value).slice(caret);
  const space = suffix.startsWith(" ") ? "" : " ";
  const before = String(value).slice(0, caret).replace(/(?:^|\s)@[\p{L}\p{M}\p{N}_-]{0,40}$/u, (token) => `${token.startsWith(" ") ? " " : ""}@${username}${space}`);
  return { value: before + String(value).slice(caret), caret: before.length };
}

export function normalizeMentionHandle(value) {
  return String(value || "").normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}_-]/gu, "").slice(0, 40);
}
