const ROOM_ID_PATTERN = /^[a-f\d]{32}$/i;

export function parseMeetingRoomInput(value) {
  if (typeof value !== "string") return null;
  const input = value.trim();
  if (ROOM_ID_PATTERN.test(input)) {
    return { roomId: input.toLowerCase(), inviteToken: "" };
  }

  let invitation;
  try {
    invitation = new URL(input);
  } catch {
    return null;
  }

  if (invitation.protocol !== "https:" && invitation.protocol !== "http:") return null;
  const roomId = (invitation.searchParams.get("room") || "").trim().toLowerCase();
  if (!ROOM_ID_PATTERN.test(roomId)) return null;

  return {
    roomId,
    inviteToken: (invitation.searchParams.get("invite") || "").trim(),
  };
}
