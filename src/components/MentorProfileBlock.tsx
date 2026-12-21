import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { formatMentorDate, pairFromDoc, type MentorPairView } from '../utils/mentorMentorship';
import { MentorLiveGrade } from './MentorGradeMark';
import './MentorBoard.css';

interface MentorProfileBlockProps {
  uid?: string;
  variant: 'classic' | 'notebook';
}

const MentorProfileBlock: React.FC<MentorProfileBlockProps> = ({ uid, variant }) => {
  const [pairs, setPairs] = useState<MentorPairView[]>([]);

  useEffect(() => {
    if (!uid) return;
    let menteePairs: MentorPairView[] = [];
    let mentorPairs: MentorPairView[] = [];
    const publish = () => {
      const map = new Map<string, MentorPairView>();
      [...menteePairs, ...mentorPairs].forEach((item) => map.set(item.id, item));
      setPairs([...map.values()]);
    };
    const unsubMentee = onSnapshot(query(collection(db, 'mentorPairs'), where('menteeUid', '==', uid)), (snap) => {
      menteePairs = snap.docs.map((item) => pairFromDoc(item.id, item.data()));
      publish();
    });
    const unsubMentor = onSnapshot(query(collection(db, 'mentorPairs'), where('mentorUid', '==', uid)), (snap) => {
      mentorPairs = snap.docs.map((item) => pairFromDoc(item.id, item.data()));
      publish();
    });
    return () => {
      unsubMentee();
      unsubMentor();
    };
  }, [uid]);

  if (!uid) return null;

  const asMentee = pairs.filter((item) => item.menteeUid === uid);
  const asMentor = pairs.filter((item) => item.mentorUid === uid);
  const currentMentor = asMentee.find((item) => item.status === 'active');
  const currentMentees = asMentor.filter((item) => item.status === 'active');
  const past = [...asMentee, ...asMentor]
    .filter((item) => item.status === 'ended')
    .sort((a, b) => (b.endedAtMs || 0) - (a.endedAtMs || 0));

  const period = (item: MentorPairView) =>
    `${formatMentorDate(item.startedAtMs)} ~ ${item.endedAtMs ? formatMentorDate(item.endedAtMs) : ''}`;

  return (
    <section className={`mentor-profile mentor-profile--${variant}`}>
      <div className="mentor-profile-row">
        <span>멘토</span>
        <strong>
          {currentMentor ? (
            <>
              <Link to={`/mypage/${currentMentor.mentorUid}`}>
                {currentMentor.mentorNickname}
                <MentorLiveGrade uid={currentMentor.mentorUid} />
              </Link>
              <Link className="mentor-text-link" to={`/mentors/activity/${currentMentor.id}`}>활동</Link>
            </>
          ) : (
            '없음'
          )}
        </strong>
      </div>
      <div className="mentor-profile-block">
        <span className="mentor-profile-label">멘티</span>
        {currentMentees.length === 0 ? (
          <strong>없음</strong>
        ) : (
          <ul className="mentor-profile-list">
            {currentMentees.map((item) => (
              <li key={item.id}>
                <Link to={`/mypage/${item.menteeUid}`}>
                  {item.menteeNickname}
                  <MentorLiveGrade uid={item.menteeUid} />
                </Link>
                <Link className="mentor-text-link" to={`/mentors/activity/${item.id}`}>활동</Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      {past.length > 0 && (
        <div className="mentor-profile-block mentor-profile-past">
          <span className="mentor-profile-label">지난 관계</span>
          <ul className="mentor-profile-list">
            {past.map((item) => {
              const otherUid = item.menteeUid === uid ? item.mentorUid : item.menteeUid;
              const otherName = item.menteeUid === uid ? item.mentorNickname : item.menteeNickname;
              const role = item.menteeUid === uid ? '멘토' : '멘티';
              return (
                <li key={item.id}>
                  <span className="mentor-profile-past-main">
                    <em>{role}</em>
                    <Link to={`/mypage/${otherUid}`}>
                      {otherName}
                      <MentorLiveGrade uid={otherUid} />
                    </Link>
                    <Link className="mentor-text-link" to={`/mentors/activity/${item.id}`}>활동</Link>
                  </span>
                  <time>{period(item)}</time>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
};

export default MentorProfileBlock;
