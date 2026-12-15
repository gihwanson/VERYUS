import { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import {
  PRACTICE_ROOM_STRAWBERRY_BLOCK_MESSAGE,
  PRACTICE_ROOM_STRAWBERRY_NOTICE,
  userHasStrawberryGrade,
} from '../utils/strawberryGrade';

/** 딸기 등급이 없으면 연습실 예약을 막는다. 너래(무제한)는 제외 */
export function usePracticeRoomActivityGate(uid: string | undefined, isUnlimitedUser: boolean) {
  const [hasStrawberry, setHasStrawberry] = useState<boolean | null>(null);
  const [checkFailed, setCheckFailed] = useState(false);

  useEffect(() => {
    if (!uid || isUnlimitedUser) {
      setHasStrawberry(null);
      setCheckFailed(false);
      return;
    }

    let cancelled = false;
    setHasStrawberry(null);
    setCheckFailed(false);

    getDoc(doc(db, 'users', uid))
      .then((snap) => {
        if (cancelled) return;
        const data = snap.exists() ? snap.data() : null;
        setHasStrawberry(
          userHasStrawberryGrade({
            grade: typeof data?.grade === 'string' ? data.grade : null,
            hasStrawberryGrade: data?.hasStrawberryGrade === true,
          })
        );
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
      return '딸기 등급을 확인하지 못했습니다. 네트워크를 확인한 뒤 다시 시도해 주세요.';
    }
    if (hasStrawberry == null) {
      return '딸기 등급을 확인하는 중입니다. 잠시 후 다시 시도해 주세요.';
    }
    if (!hasStrawberry) return PRACTICE_ROOM_STRAWBERRY_BLOCK_MESSAGE;
    return null;
  };

  const noticeText = !isUnlimitedUser && hasStrawberry === false ? PRACTICE_ROOM_STRAWBERRY_NOTICE : null;

  return { blockMessage, noticeText };
}
