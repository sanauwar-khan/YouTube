export const normalizeUsername = (value) => String(value || "")
  .normalize("NFKC")
  .toLocaleLowerCase()
  .replace(/[^\p{L}\p{M}\p{N}_-]/gu, "")
  .slice(0, 40);

export const createUsername = (displayName, userId) => {
  const base = normalizeUsername(displayName).slice(0, 23) || "user";
  const suffix = String(userId || "").replace(/[^a-f\d]/gi, "").slice(-8).toLocaleLowerCase();
  return `${base}_${suffix}`.slice(0, 32);
};
