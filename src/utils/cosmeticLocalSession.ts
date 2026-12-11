/**
 * 스킨 해금·장착은 브라우저 공용 칸에 남는다.
 * 계정마다 주인이 다르므로, 다른 계정의 기록을 현재 계정으로 옮기지 않기 위해 uid를 같이 둔다.
 */

const OWNER_KEY = 'veryus_cosmetic_local_owner';

const LOCAL_KEYS = [
  'veryus_nickname_skin_unlocks',
  'veryus_nickname_skin_equipped',
  'veryus_badge_skin_unlocks',
  'veryus_badge_skin_equipped',
  'veryus_post_title_skin_unlocks',
  'veryus_post_title_skin_equipped',
  'veryus_post_body_skin_unlocks',
  'veryus_post_body_skin_equipped',
  'veryus_grade_fx_unlocks',
  'veryus_grade_fx_equipped',
] as const;

export function readCosmeticLocalOwnerUid(): string | null {
  try {
    const uid = localStorage.getItem(OWNER_KEY);
    return uid && uid.trim() ? uid : null;
  } catch {
    return null;
  }
}

export function localCosmeticStateBelongsTo(uid: string | null | undefined): boolean {
  if (!uid) return false;
  return readCosmeticLocalOwnerUid() === uid;
}

export function markCosmeticLocalOwner(uid: string): void {
  if (!uid) return;
  try {
    localStorage.setItem(OWNER_KEY, uid);
  } catch {
    /* ignore */
  }
}

/** 로그아웃·계정 전환 시 이전 계정의 스킨 해금/장착을 지운다. */
export function clearLocalCosmeticState(): void {
  try {
    LOCAL_KEYS.forEach((key) => localStorage.removeItem(key));
    localStorage.removeItem(OWNER_KEY);
  } catch {
    /* ignore */
  }
}
