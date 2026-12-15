import React, { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { acceptMentorRequest, rejectMentorRequest } from '../utils/mentorMentorship';
import './MentorBoard.css';

interface IncomingRequest {
  id: string;
  menteeNickname: string;
}

interface RejectionNotice {
  id: string;
  reason: string;
  menteeNickname: string;
  mentorNickname: string;
}

const DISMISS_KEY = 'veryus_mentor_reject_seen';

function seenIds() {
  try {
    return new Set<string>(JSON.parse(localStorage.getItem(DISMISS_KEY) || '[]'));
  } catch {
    return new Set<string>();
  }
}

function remember(id: string) {
  const next = seenIds();
  next.add(id);
  localStorage.setItem(DISMISS_KEY, JSON.stringify([...next]));
}

const MentorRequestPopup: React.FC<{ uid: string }> = ({ uid }) => {
  const [incoming, setIncoming] = useState<IncomingRequest[]>([]);
  const [rejection, setRejection] = useState<RejectionNotice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const unsub = onSnapshot(query(collection(db, 'mentorRequests'), where('mentorUid', '==', uid)), (snap) => {
      setIncoming(
        snap.docs
          .filter((item) => item.data().status === 'pending')
          .map((item) => ({ id: item.id, menteeNickname: String(item.data().menteeNickname || '') }))
      );
    });
    return () => unsub();
  }, [uid]);

  useEffect(() => {
    const pick = (docs: { id: string; data: () => Record<string, unknown> }[]) => {
      const seen = seenIds();
      const found = docs.find((item) => {
        const data = item.data();
        return data.status === 'rejected_by_nerae' && String(data.neraeRejectReason || '').trim() && !seen.has(item.id);
      });
      if (!found) return;
      const data = found.data();
      setRejection({
        id: found.id,
        reason: String(data.neraeRejectReason || ''),
        menteeNickname: String(data.menteeNickname || ''),
        mentorNickname: String(data.mentorNickname || ''),
      });
    };
    const unsubMentee = onSnapshot(query(collection(db, 'mentorRequests'), where('menteeUid', '==', uid)), (snap) => {
      pick(snap.docs);
    });
    const unsubMentor = onSnapshot(query(collection(db, 'mentorRequests'), where('mentorUid', '==', uid)), (snap) => {
      pick(snap.docs);
    });
    return () => {
      unsubMentee();
      unsubMentor();
    };
  }, [uid]);

  const current = incoming[0];

  const respond = async (accept: boolean) => {
    if (!current) return;
    setBusy(true);
    setError('');
    try {
      if (accept) await acceptMentorRequest(current.id, uid);
      else await rejectMentorRequest(current.id, uid);
    } catch (err) {
      setError(err instanceof Error ? err.message : '처리하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };

  if (!current && !rejection) return null;

  return (
    <div className="mentor-popup-backdrop">
      <div className="mentor-popup" role="dialog" aria-modal="true">
        {current ? (
          <>
            <p className="mentor-kicker">멘토 요청</p>
            <h2>{current.menteeNickname}</h2>
            <p>멘토가 되어 달라는 요청입니다.</p>
            {incoming.length > 1 && <p className="mentor-hint">이어서 볼 요청 {incoming.length - 1}건</p>}
            {error && <p className="mentor-error">{error}</p>}
            <div className="mentor-popup-actions">
              <button type="button" className="mentor-btn" onClick={() => void respond(true)} disabled={busy}>
                수락
              </button>
              <button type="button" className="mentor-text-btn" onClick={() => void respond(false)} disabled={busy}>
                거절
              </button>
            </div>
          </>
        ) : rejection ? (
          <>
            <p className="mentor-kicker">반려</p>
            <h2>
              {rejection.menteeNickname} · {rejection.mentorNickname}
            </h2>
            <p>{rejection.reason}</p>
            <div className="mentor-popup-actions">
              <button
                type="button"
                className="mentor-btn"
                onClick={() => {
                  remember(rejection.id);
                  setRejection(null);
                }}
              >
                확인
              </button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
};

export default MentorRequestPopup;
