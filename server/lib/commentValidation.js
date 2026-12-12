const configuredProfanity = (process.env.PROFANITY_WORDS || "fuck,shit,bitch,asshole")
  .split(",")
  .map((word) => word.trim().toLocaleLowerCase())
  .filter(Boolean);

export function validateComment(value) {
  if (typeof value !== "string") {
    return { text: "", error: "Comment must be 1–1000 characters" };
  }
  const text = value.normalize("NFKC").replace(/[\u200B-\u200F\uFEFF]/g, "").trim();
  if (!text || text.length > 1000) return { text, error: "Comment must be 1–1000 characters" };
  const scan = text.toLocaleLowerCase().replace(/hxxps?/g, "https").replace(/\[\.\]|\(dot\)|\s+dot\s+/g, ".");
  if (/(?:https?|ftp|javascript|data|vbscript)\s*:|www\s*\.|(?:^|\s)\[[^\]]+\]\([^)]+\)/i.test(scan) ||
      /\b[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com|net|org|io|co|app|dev|info|biz|ru|cn|xyz|top)(?:\b|\/)/i.test(scan)) {
    return { text, error: "Links are not allowed in comments" };
  }
  const compact = scan.replace(/[^\p{L}\p{N}]+/gu, "");
  const blocked = configuredProfanity.some((word) => {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`, "iu").test(scan) ||
      (word.length >= 4 && compact.includes(word.replace(/[^\p{L}\p{N}]/gu, "")));
  });
  if (blocked) return { text, error: "Comment contains blocked language" };
  if (/(.)\1{9,}/u.test(text) || /^[\p{Extended_Pictographic}\p{P}\s]+$/u.test(text)) {
    return { text, error: "Please post a meaningful comment" };
  }
  return { text, error: null };
}
