import { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import {
  getPracticeRoomActivityDays,
  PRACTICE_ROOM_MIN_ACTIVITY_DAYS,
  practiceRoomActivityBlockMessage,
} from '../utils/practiceRoomBookingRules';

/** 가입일 기준 활동기간이 100일 이하이면 연습실 예약을 막는다. 너래(무제한)는 제외 */
export function usePracticeRoomActivityGate(uid: string | undefined, isUnlimitedUser: boolean) {
  const [activityDays, setActivityDays] = useState<number | null>(null);
  const [checkFailed, setCheckFailed] = useState(false);

  useEffect(() => {
    if (!uid || isUnlimitedUser) {
      setActivityDays(null);
      setCheckFailed(false);
      return;
    }

    let cancelled = false;
    setActivityDays(null);
    setCheckFailed(false);

    getDoc(doc(db, 'users', uid))
      .then((snap) => {
        if (cancelled) return;
        setActivityDays(getPracticeRoomActivityDays(snap.exists() ? snap.data()?.createdAt : null));
      })
      .catch(() => {
        if (!cancelled) setCheckFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, [uid, isUnlimitedUser]);

  const blockMessage = (): string | null => {
    if (isUnlimitedUser) return null;
    if (checkFailed) {
      return '활동기간을 확인하지 못했습니다. 네트워크를 확인한 뒤 다시 시도해 주세요.';
    }
    if (activityDays == null) {
      return '활동기간을 확인하는 중입니다. 잠시 후 다시 시도해 주세요.';
    }
    if (activityDays <= PRACTICE_ROOM_MIN_ACTIVITY_DAYS) {
      return practiceRoomActivityBlockMessage(activityDays);
    }
    return null;
  };

  const noticeText =
    !isUnlimitedUser && activityDays != null && activityDays <= PRACTICE_ROOM_MIN_ACTIVITY_DAYS
      ? `활동기간이 100일 이하인 멤버는 연습실을 예약할 수 없습니다. 현재 ${activityDays}일이며, 101일부터 예약할 수 있습니다.`
      : null;

  return { blockMessage, noticeText };
}
