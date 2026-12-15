import React, { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { displayGradeEmoji, showsStrawberryBesideGrade } from '../utils/strawberryGrade';

export interface GradeCarrier {
  grade?: string | null;
  hasStrawberryGrade?: boolean | null;
}

export function gradeBesideName(user: GradeCarrier | null | undefined) {
  if (!user) return '';
  const emoji = displayGradeEmoji(user);
  const berry = showsStrawberryBesideGrade(user) ? '🍓' : '';
  return [emoji, berry].filter(Boolean).join('');
}

export const MentorGradeMark: React.FC<{ user?: GradeCarrier | null }> = ({ user }) => {
  const mark = gradeBesideName(user);
  if (!mark) return null;
  return <span className="mentor-grade"> {mark}</span>;
};

export const MentorLiveGrade: React.FC<{ uid?: string }> = ({ uid }) => {
  const [user, setUser] = useState<GradeCarrier | null>(null);

  useEffect(() => {
    if (!uid) return;
    return onSnapshot(doc(db, 'users', uid), (snap) => {
      setUser(snap.exists() ? (snap.data() as GradeCarrier) : null);
    });
  }, [uid]);

  return <MentorGradeMark user={user} />;
};
