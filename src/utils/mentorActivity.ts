import {
  collection,
  doc,
  getDocs,
  query,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';

export const MENTOR_ACTIVITIES = 'mentorActivities';
export const NERAE_TEST_PAIR_ID = 'nerae-test';

export const MENTOR_ACTIVITY_MEMO_MAX = 2000;

export function todayActivityDate() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export function activityDateToMs(isoDate: string) {
  const [year, month, day] = isoDate.split('-').map((part) => Number(part));
  if (!year || !month || !day) return 0;
  return new Date(year, month - 1, day, 12, 0, 0, 0).getTime();
}

export function formatActivityDate(isoDate: string) {
  const [year, month, day] = isoDate.split('-').map((part) => Number(part));
  if (!year || !month || !day) return isoDate;
  return `${year}년 ${month}월 ${day}일`;
}

export async function renameMentorActivityNicknames(uid: string, nickname: string) {
  const next = nickname.trim();
  if (!uid || !next) return;
  const fields = [
    ['mentorUid', 'mentorNickname'],
    ['menteeUid', 'menteeNickname'],
    ['authorUid', 'authorNickname'],
  ] as const;
  const patches = new Map<string, Record<string, string>>();
  for (const [uidField, nickField] of fields) {
    const snap = await getDocs(query(collection(db, MENTOR_ACTIVITIES), where(uidField, '==', uid)));
    snap.docs.forEach((item) => {
      if (item.data()[nickField] === next) return;
      const patch = patches.get(item.id) || {};
      patch[nickField] = next;
      patches.set(item.id, patch);
    });
  }
  const entries = [...patches.entries()];
  const CHUNK = 8;
  for (let i = 0; i < entries.length; i += CHUNK) {
    const batch = writeBatch(db);
    entries.slice(i, i + CHUNK).forEach(([id, patch]) => {
      batch.update(doc(db, MENTOR_ACTIVITIES, id), patch);
    });
    await batch.commit();
  }
}
