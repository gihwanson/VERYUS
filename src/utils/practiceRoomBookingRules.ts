/** 본인 포함 예약 인원에 따른 최대 연습 시간(시간) */
export function getMaxHoursByParticipantCount(participantCount: number): number {
  // 2~3명 → 최대 2시간, 4명 이상 → 최대 3시간
  if (participantCount >= 4) return 3;
  return 2;
}

/** 연습실 화면에서 입실 현황·입퇴실 기록 UI 표시 여부 */
export const SHOW_PRACTICE_ROOM_CHECK_IN_UI = false;

/** 가입일 기준 활동기간이 이 일수 이하면 연습실 예약 불가. 101일부터 예약 가능 */
export const PRACTICE_ROOM_MIN_ACTIVITY_DAYS = 100;

const DAY_MS = 24 * 60 * 60 * 1000;

function createdAtToMillis(createdAt: unknown): number | null {
  if (createdAt == null) return null;
  if (typeof createdAt === 'number' && Number.isFinite(createdAt)) return createdAt;
  if (createdAt instanceof Date) {
    const ms = createdAt.getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof createdAt === 'string') {
    const parsed = Date.parse(createdAt);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (typeof createdAt === 'object') {
    const value = createdAt as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof value.toDate === 'function') {
      const date = value.toDate();
      const ms = date?.getTime?.();
      return typeof ms === 'number' && !Number.isNaN(ms) ? ms : null;
    }
    const seconds = typeof value.seconds === 'number' ? value.seconds : value._seconds;
    if (typeof seconds === 'number' && Number.isFinite(seconds)) return seconds * 1000;
  }
  return null;
}

/** 가입일(createdAt)부터 오늘까지 지난 일수. 가입일이 없으면 0일 */
export function getPracticeRoomActivityDays(createdAt: unknown, now = new Date()): number {
  const createdMs = createdAtToMillis(createdAt);
  if (createdMs == null) return 0;
  return Math.floor((now.getTime() - createdMs) / DAY_MS);
}

export function canReservePracticeRoomByActivity(createdAt: unknown, now = new Date()): boolean {
  return getPracticeRoomActivityDays(createdAt, now) > PRACTICE_ROOM_MIN_ACTIVITY_DAYS;
}

export function practiceRoomActivityBlockMessage(activityDays: number): string {
  return (
    '활동기간이 100일 이하인 멤버는 연습실을 예약할 수 없습니다.\n\n' +
    `현재 활동기간은 ${activityDays}일이며, 101일부터 예약할 수 있습니다.`
  );
}
