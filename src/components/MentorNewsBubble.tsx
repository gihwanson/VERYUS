import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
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

type ListedMember = {
  uid: string;
  nickname: string;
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

function listedMembers(
  docs: Array<{ id: string; data: () => Record<string, unknown> }>
): ListedMember[] {
  return docs
    .map((item) => ({
      uid: item.id,
      nickname: String(item.data().nickname || '').trim(),
    }))
    .filter((item) => item.nickname)
    .sort((a, b) => a.nickname.localeCompare(b.nickname, 'ko'));
}

function memberNames(members: ListedMember[]) {
  if (members.length === 0) return '아직 없습니다';
  const names = members.map((item) => item.nickname);
  if (names.length <= 4) return names.join(', ');
  return `${names.slice(0, 3).join(', ')} 외 ${names.length - 3}명`;
}

const MentorNewsBubble: React.FC = () => {
  const [latest, setLatest] = useState<LatestActivity | null>(null);
  const [seeking, setSeeking] = useState<ListedMember[]>([]);
  const [offering, setOffering] = useState<ListedMember[]>([]);

  useEffect(() => {
    return onSnapshot(
      collection(db, MENTOR_ACTIVITIES),
      (snap) => setLatest(latestPublicActivity(snap.docs)),
      () => setLatest(null)
    );
  }, []);

  useEffect(() => {
    const unsubSeeking = onSnapshot(
      query(collection(db, 'users'), where('mentorSeeking', '==', true)),
      (snap) => setSeeking(listedMembers(snap.docs)),
      () => setSeeking([])
    );
    const unsubOffering = onSnapshot(
      query(collection(db, 'users'), where('mentorOffering', '==', true)),
      (snap) => setOffering(listedMembers(snap.docs)),
      () => setOffering([])
    );
    return () => {
      unsubSeeking();
      unsubOffering();
    };
  }, []);

  const dateLabel = latest ? shortActivityDate(latest.date) : '';
  const showingActivity = Boolean(latest && dateLabel);

  return (
    <div className="mentor-news-bubble">
      <div className="mentor-news-bubble__content">
        <Link
          className="mentor-news-bubble__row"
          to={showingActivity && latest ? `/mentors/activity/${latest.pairId}` : '/mentors'}
        >
          <span className="mentor-news-bubble__label">멘토&멘티 활동기록</span>
          <span className="mentor-news-bubble__text">
            {showingActivity && latest
              ? `${latest.mentorNickname} · ${latest.menteeNickname}, ${dateLabel} 기록`
              : '아직 공개된 기록이 없습니다'}
          </span>
        </Link>
        <Link className="mentor-news-bubble__row" to="/mentors">
          <span className="mentor-news-bubble__label">
            멘토를 찾는 멤버
            {seeking.length > 0 ? ` · ${seeking.length}명` : ''}
          </span>
          <span className="mentor-news-bubble__text">{memberNames(seeking)}</span>
        </Link>
        <Link className="mentor-news-bubble__row" to="/mentors">
          <span className="mentor-news-bubble__label">
            멘티를 찾는 멤버
            {offering.length > 0 ? ` · ${offering.length}명` : ''}
          </span>
          <span className="mentor-news-bubble__text">{memberNames(offering)}</span>
        </Link>
        <span className="mentor-news-bubble__hint">눌러서 멘토·멘티 보기</span>
      </div>
      <span className="mentor-news-bubble__tail" aria-hidden />
    </div>
  );
};

export default MentorNewsBubble;
