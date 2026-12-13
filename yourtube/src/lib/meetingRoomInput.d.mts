export type MeetingRoomInput = { roomId: string; inviteToken: string };
export function parseMeetingRoomInput(value: unknown): MeetingRoomInput | null;
