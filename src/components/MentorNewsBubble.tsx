import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { MENTOR_ACTIVITIES, NERAE_TEST_PAIR_ID } from '../utils/mentorActivity';
import './MentorNewsBubble.css';

const HIDDEN_PAIR_IDS = new Set(['example', NERAE_TEST_PAIR_ID]);

type LatestActivity = {
  pairId: string;
  mentorNickname: string;
  menteeNickname: string;
  date: string;
  createdAtMs: number;
};

function shortActivityDate(isoDate: string) {
  const [, month, day] = isoDate.split('-').map((part) => Number(part));
  if (!month || !day) return '';
  return `${month}월 ${day}일`;
}

function latestPublicActivity(
  docs: Array<{ data: () => Record<string, unknown> }>
): LatestActivity | null {
  let best: LatestActivity | null = null;
  for (const item of docs) {
    const data = item.data();
    const pairId = String(data.pairId || '');
    if (!pairId || HIDDEN_PAIR_IDS.has(pairId)) continue;
    const mentorNickname = String(data.mentorNickname || '').trim();
    const menteeNickname = String(data.menteeNickname || '').trim();
    const date = String(data.date || '');
    if (!mentorNickname || !menteeNickname || !date) continue;
    const createdAtMs = Number(data.createdAtMs || 0);
    if (
      !best ||
      date > best.date ||
      (date === best.date && createdAtMs > best.createdAtMs)
    ) {
      best = { pairId, mentorNickname, menteeNickname, date, createdAtMs };
    }
  }
  return best;
}

const MentorNewsBubble: React.FC = () => {
  const [latest, setLatest] = useState<LatestActivity | null>(null);

  useEffect(() => {
    return onSnapshot(
      collection(db, MENTOR_ACTIVITIES),
      (snap) => setLatest(latestPublicActivity(snap.docs)),
      () => setLatest(null)
    );
  }, []);

  const dateLabel = latest ? shortActivityDate(latest.date) : '';
  const showingActivity = Boolean(latest && dateLabel);

  return (
    <Link
      className="mentor-news-bubble"
      to={showingActivity && latest ? `/mentors/activity/${latest.pairId}` : '/mentors'}
    >
      <span className="mentor-news-bubble__content">
        <span className="mentor-news-bubble__label">
          {showingActivity ? '활동 기록' : '새 기능'}
        </span>
        <span className="mentor-news-bubble__text">
          {showingActivity && latest
            ? `${latest.mentorNickname} · ${latest.menteeNickname}, ${dateLabel} 기록`
            : '멘토·멘티가 열렸어요'}
        </span>
        <span className="mentor-news-bubble__hint">
          {showingActivity ? '눌러서 기록 보기' : '클릭해서 바로가기'}
        </span>
      </span>
      <span className="mentor-news-bubble__tail" aria-hidden />
    </Link>
  );
};

export default MentorNewsBubble;
