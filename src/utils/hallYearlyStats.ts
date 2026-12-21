import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { normalizeApprovedSongTitleKey } from './approvedSongMilestone';

type DocLike = QueryDocumentSnapshot<DocumentData> | { data: () => DocumentData };

function timestampToDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === 'object' && value !== null) {
    const maybe = value as { toDate?: () => Date; toMillis?: () => number; seconds?: number };
    if (typeof maybe.toDate === 'function') {
      const date = maybe.toDate();
      return date instanceof Date && !Number.isNaN(date.getTime()) ? date : null;
    }
    if (typeof maybe.toMillis === 'function') {
      const date = new Date(maybe.toMillis());
      return Number.isNaN(date.getTime()) ? null : date;
    }
    if (typeof maybe.seconds === 'number') {
      const date = new Date(maybe.seconds * 1000);
      return Number.isNaN(date.getTime()) ? null : date;
    }
  }
  return null;
}

/** 로컬 달력 기준 연도. 날짜가 없으면 null */
export function timestampToLocalYear(value: unknown): number | null {
  const date = timestampToDate(value);
  if (!date) return null;
  return date.getFullYear();
}

function memberNickname(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim();
  if (raw && typeof raw === 'object' && 'nickname' in raw) {
    return String((raw as { nickname?: unknown }).nickname || '').trim();
  }
  return '';
}

function bump(counter: Map<string, number>, uid: string) {
  if (!uid) return;
  counter.set(uid, (counter.get(uid) || 0) + 1);
}

function yearBucket(map: Map<number, Map<string, number>>, year: number): Map<string, number> {
  let bucket = map.get(year);
  if (!bucket) {
    bucket = new Map();
    map.set(year, bucket);
  }
  return bucket;
}

/** 평가게시판 버스킹·재심사 중, 작성자 외에 멤버가 있으면 듀엣·합창이다. */
function isEvaluationDuetOrChorus(data: Record<string, unknown>): boolean {
  const type = String(data.type || '').trim();
  const category = String(data.category || '').trim();
  if (type !== 'evaluation') return false;
  if (category !== 'busking' && category !== 'rejudge') return false;

  const writerNick = String(data.writerNickname || '').trim();
  const members = Array.isArray(data.members) ? data.members : [];
  for (const raw of members) {
    const nick = memberNickname(raw);
    if (!nick || nick === writerNick) continue;
    return true;
  }
  return false;
}

/**
 * 평가게시판에 올린 듀엣·합창곡을 연도별로 센다.
 * 솔로는 제외하고, 글을 올린 작성자만 1곡으로 집계한다.
 */
export function countEvaluationDuetPostsByMemberYear(
  docs: DocLike[],
  nicknameToUid: Map<string, string>
): Map<number, Map<string, number>> {
  const byYear = new Map<number, Map<string, number>>();

  for (const docSnap of docs) {
    const data = docSnap.data() as Record<string, unknown>;
    if (!isEvaluationDuetOrChorus(data)) continue;
    const year = timestampToLocalYear(data.createdAt);
    if (!year) continue;

    const writerUid = String(data.writerUid || '').trim();
    const writerNick = String(data.writerNickname || '').trim();
    const uid = writerUid || nicknameToUid.get(writerNick) || '';
    bump(yearBucket(byYear, year), uid);
  }

  return byYear;
}

/**
 * 그해 등록된 합격곡. 같은 제목은 멤버당 1곡.
 * 등록 시각이 없으면 그 해 집계에 넣지 않는다.
 */
export function countApprovedSongsByMemberYear(
  docs: DocLike[],
  nicknameToUid: Map<string, string>
): Map<number, Map<string, number>> {
  const byYear = new Map<number, Map<string, number>>();
  const seen = new Set<string>();

  for (const docSnap of docs) {
    const data = docSnap.data() as Record<string, unknown>;
    const year = timestampToLocalYear(data.createdAt);
    if (!year) continue;
    const titleKey = normalizeApprovedSongTitleKey(data);
    if (!titleKey) continue;

    const members = Array.isArray(data.members) ? data.members : [];
    const seenInDoc = new Set<string>();
    const bucket = yearBucket(byYear, year);

    for (const raw of members) {
      const nick = memberNickname(raw);
      if (!nick || seenInDoc.has(nick)) continue;
      seenInDoc.add(nick);
      const dedupeKey = `${year}\0${titleKey}\0${nick}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      const uid = nicknameToUid.get(nick);
      if (!uid) continue;
      bump(bucket, uid);
    }
  }

  return byYear;
}
