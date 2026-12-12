import User from "../Modals/Auth.js";
import { normalizeUsername } from "./usernames.js";

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const findMentionSuggestions = async (query, { userModel = User } = {}) => {
  const normalized = normalizeUsername(query).replace(/^@/, "");
  if (normalized.length < 1) return [];
  const prefix = new RegExp(`^${escapeRegex(normalized)}`, "i");
  const users = await userModel.find({ username: prefix })
    .select("_id username")
    .limit(50)
    .lean();
  const candidates = users.map((user) => ({ userId: String(user._id), username: normalizeUsername(user.username) }))
    .filter((user) => user.username.startsWith(normalized));
  return candidates.slice(0, 10);
};

export const resolveCommentMentions = async (text, { userModel = User } = {}) => {
  const handles = [...String(text || "").matchAll(/(?<![\p{L}\p{M}\p{N}_-])@([\p{L}\p{M}\p{N}_-]{1,40})/gu)]
    .map((match) => match[1]);
  const uniqueHandles = [...new Map(handles.map((handle) => [handle.toLocaleLowerCase(), handle])).values()];
  if (!uniqueHandles.length) return { mentions: [], error: null };

  const candidates = await userModel.find({ username: { $in: uniqueHandles.map((handle) => handle.toLocaleLowerCase()) } })
    .select("_id username").limit(100).lean();
  const mentions = [];
  for (const handle of uniqueHandles) {
    const normalized = normalizeUsername(handle);
    const selected = candidates.filter((user) => normalizeUsername(user.username) === normalized);
    if (selected.length !== 1) return { mentions: [], error: `@${handle} is not a registered username` };
    mentions.push({ userId: selected[0]._id, username: normalized });
  }
  return { mentions, error: null };
};
