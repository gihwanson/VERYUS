import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { collection, doc, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import {
  MENTOR_LOG_LABEL,
  cancelMyMentorRequest,
  createPairByNerae,
  approveMentorRequest,
  rejectMentorRequestByNerae,
  requestMentor,
  setMentorOffering,
  setMentorSeeking,
  withdrawMentorAcceptance,
  endMentorPair,
  pairFromDoc,
  type MentorLogType,
  type MentorPairView,
} from '../utils/mentorMentorship';
import { MentorGradeMark, MentorLiveGrade, type GradeCarrier } from './MentorGradeMark';
import './MentorBoard.css';

interface ListedUser extends GradeCarrier {
  uid: string;
  nickname: string;
}

interface OpenRequest {
  id: string;
  status: string;
  mentorNickname: string;
  mentorUid: string;
  menteeNickname: string;
  menteeUid: string;
  neraeRejectReason?: string;
}

interface LogRow {
  id: string;
  type: MentorLogType;
  menteeNickname: string;
  mentorNickname: string;
  atMs: number;
}

function memberFromUser(uid: string, data: Record<string, unknown>): ListedUser {
  return {
    uid,
    nickname: String(data.nickname || ''),
    grade: typeof data.grade === 'string' ? data.grade : null,
    hasStrawberryGrade: typeof data.hasStrawberryGrade === 'boolean' ? data.hasStrawberryGrade : null,
  };
}

const MentorBoard: React.FC = () => {
  const location = useLocation();
  const historyMode = location.pathname.endsWith('/history');
  const [me, setMe] = useState<{ uid: string; nickname: string; seeking: boolean; offering: boolean } | null>(null);
  const [seeking, setSeeking] = useState<ListedUser[]>([]);
  const [offering, setOffering] = useState<ListedUser[]>([]);
  const [nickname, setNickname] = useState('');
  const [myRequests, setMyRequests] = useState<OpenRequest[]>([]);
  const [incomingAccepted, setIncomingAccepted] = useState<OpenRequest[]>([]);
  const [queue, setQueue] = useState<OpenRequest[]>([]);
  const [pairs, setPairs] = useState<MentorPairView[]>([]);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [directMentee, setDirectMentee] = useState('');
  const [directMentor, setDirectMentor] = useState('');
  const [rejectReason, setRejectReason] = useState<Record<string, string>>({});

  useEffect(() => {
    const raw = localStorage.getItem('veryus_user');
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as { uid?: string };
      if (!parsed.uid) return;
      return onSnapshot(doc(db, 'users', parsed.uid), (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        setMe({
          uid: snap.id,
          nickname: String(data.nickname || ''),
          seeking: data.mentorSeeking === true,
          offering: data.mentorOffering === true,
        });
      });
    } catch {
      return;
    }
  }, []);

  useEffect(() => {
    const unsubSeeking = onSnapshot(query(collection(db, 'users'), where('mentorSeeking', '==', true)), (snap) => {
      setSeeking(snap.docs.map((item) => memberFromUser(item.id, item.data())));
    });
    const unsubOffering = onSnapshot(query(collection(db, 'users'), where('mentorOffering', '==', true)), (snap) => {
      setOffering(snap.docs.map((item) => memberFromUser(item.id, item.data())));
    });
    return () => {
      unsubSeeking();
      unsubOffering();
    };
  }, []);

  useEffect(() => {
    if (!me) return;
    const unsubOut = onSnapshot(query(collection(db, 'mentorRequests'), where('menteeUid', '==', me.uid)), (snap) => {
      setMyRequests(snap.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<OpenRequest, 'id'>) })));
    });
    const unsubIn = onSnapshot(query(collection(db, 'mentorRequests'), where('mentorUid', '==', me.uid)), (snap) => {
      setIncomingAccepted(
        snap.docs
          .filter((item) => item.data().status === 'accepted')
          .map((item) => ({ id: item.id, ...(item.data() as Omit<OpenRequest, 'id'>) }))
      );
    });
    const unsubMenteePairs = onSnapshot(query(collection(db, 'mentorPairs'), where('menteeUid', '==', me.uid)), (snap) => {
      setPairs((prev) => {
        const map = new Map(prev.filter((item) => item.menteeUid !== me.uid).map((item) => [item.id, item]));
        snap.docs.forEach((item) => map.set(item.id, pairFromDoc(item.id, item.data())));
        return [...map.values()];
      });
    });
    const unsubMentorPairs = onSnapshot(query(collection(db, 'mentorPairs'), where('mentorUid', '==', me.uid)), (snap) => {
      setPairs((prev) => {
        const map = new Map(prev.filter((item) => item.mentorUid !== me.uid).map((item) => [item.id, item]));
        snap.docs.forEach((item) => map.set(item.id, pairFromDoc(item.id, item.data())));
        return [...map.values()];
      });
    });
    return () => {
      unsubOut();
      unsubIn();
      unsubMenteePairs();
      unsubMentorPairs();
    };
  }, [me]);

  useEffect(() => {
    if (!me || me.nickname !== '너래') return;
    const unsub = onSnapshot(collection(db, 'mentorRequests'), (snap) => {
      setQueue(
        snap.docs
          .filter((item) => item.data().status === 'accepted')
          .map((item) => ({ id: item.id, ...(item.data() as Omit<OpenRequest, 'id'>) }))
      );
    });
    return () => unsub();
  }, [me]);

  useEffect(() => {
    if (!historyMode) return;
    const unsub = onSnapshot(query(collection(db, 'mentorLogs'), orderBy('atMs', 'desc')), (snap) => {
      setLogs(
        snap.docs.map((item) => ({
          id: item.id,
          type: item.data().type as MentorLogType,
          menteeNickname: String(item.data().menteeNickname || ''),
          mentorNickname: String(item.data().mentorNickname || ''),
          atMs: Number(item.data().atMs || 0),
        }))
      );
    });
    return () => unsub();
  }, [historyMode]);

  const isNerae = me?.nickname === '너래';
  const openMine = myRequests.find((item) => item.status === 'pending' || item.status === 'accepted');
  const latestRejection = [...myRequests]
    .reverse()
    .find((item) => item.status === 'rejected_by_nerae' && item.neraeRejectReason);
  const myMentor = pairs.find((item) => item.menteeUid === me?.uid && item.status === 'active');
  const myMentees = pairs.filter((item) => item.mentorUid === me?.uid && item.status === 'active');

  const run = async (work: () => Promise<void>, ok: string) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await work();
      setMessage(ok);
    } catch (err) {
      const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: string }).code) : '';
      setError(code === 'permission-denied' ? '저장 권한이 없습니다.' : err instanceof Error ? err.message : '처리하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const ask = (targetNickname: string) => {
    if (!me) return;
    void run(async () => {
      await requestMentor({ uid: me.uid, nickname: me.nickname }, targetNickname);
      setNickname('');
    }, '멘토 요청을 보냈습니다.');
  };

  const sortedSeeking = useMemo(() => [...seeking].sort((a, b) => a.nickname.localeCompare(b.nickname, 'ko')), [seeking]);
  const sortedOffering = useMemo(() => [...offering].sort((a, b) => a.nickname.localeCompare(b.nickname, 'ko')), [offering]);

  if (historyMode) {
    return (
      <main className="mentor-board">
        <header className="mentor-board-head">
          <h1>기록</h1>
          <Link className="mentor-text-link" to="/mentors">돌아가기</Link>
        </header>
        <section className="mentor-sheet">
          <ul className="mentor-log-list">
            {logs.map((item) => (
              <li key={item.id}>
                <div className="mentor-log-main">
                  <strong>{MENTOR_LOG_LABEL[item.type] || item.type}</strong>
                  <em>
                    {item.menteeNickname} · {item.mentorNickname}
                  </em>
                </div>
                <time>{new Date(item.atMs).toLocaleString('ko-KR')}</time>
              </li>
            ))}
            {logs.length === 0 && <li className="mentor-empty">아직 기록이 없습니다.</li>}
          </ul>
        </section>
      </main>
    );
  }

  return (
    <main className="mentor-board">
      <header className="mentor-board-head">
        <h1>멘토 · 멘티</h1>
        <Link className="mentor-text-link" to="/mentors/history">기록 보기</Link>
      </header>
      {error && <p className="mentor-error">{error}</p>}
      {message && <p className="mentor-ok">{message}</p>}

      <section className="mentor-sheet">
        <div className="mentor-relation">
          <div>
            <span>나의 멘토</span>
            <strong>
              {myMentor ? (
                <>
                  {myMentor.mentorNickname}
                  <MentorLiveGrade uid={myMentor.mentorUid} />
                </>
              ) : (
                '없음'
              )}
            </strong>
            {myMentor && (
              <button type="button" className="mentor-text-btn" disabled={busy} onClick={() => void run(() => endMentorPair(myMentor.id), '멘토 관계를 끊었습니다.')}>
                관계 끊기
              </button>
            )}
          </div>
          <div>
            <span>나의 멘티</span>
            {myMentees.length === 0 ? (
              <strong>없음</strong>
            ) : (
              <ul className="mentor-mine">
                {myMentees.map((item) => (
                  <li key={item.id}>
                    <strong>
                      {item.menteeNickname}
                      <MentorLiveGrade uid={item.menteeUid} />
                    </strong>
                    <button type="button" className="mentor-text-btn" disabled={busy} onClick={() => void run(() => endMentorPair(item.id), '멘티 관계를 끊었습니다.')}>
                      끊기
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="mentor-toggles">
          <button
            type="button"
            className={`mentor-toggle${me?.seeking ? ' is-on' : ''}`}
            disabled={busy || Boolean(myMentor)}
            onClick={() => me && void run(() => setMentorSeeking(me.uid, !me.seeking), me.seeking ? '멘토 찾기 목록에서 내렸습니다.' : '멘토 찾기 목록에 올렸습니다.')}
          >
            <span>멘토 찾기</span>
            <small>{me?.seeking ? '목록에 올라가 있음' : '목록에 올리기'}</small>
          </button>
          <button
            type="button"
            className={`mentor-toggle${me?.offering ? ' is-on' : ''}`}
            disabled={busy}
            onClick={() => me && void run(() => setMentorOffering(me.uid, !me.offering), me.offering ? '멘티 받기를 그만했습니다.' : '멘티 받기 목록에 올렸습니다.')}
          >
            <span>멘티 받기</span>
            <small>{me?.offering ? '받는 중' : '목록에 올리기'}</small>
          </button>
        </div>
        <p className="mentor-hint">그만받기 후에도 닉네임 요청은 받을 수 있습니다. 목록에서 내리면 아직 수락되지 않은 요청은 함께 취소됩니다.</p>

        {openMine && (
          <div className="mentor-status">
            <p>
              <strong>
                {openMine.mentorNickname}
                <MentorLiveGrade uid={openMine.mentorUid} />
              </strong>
              <span>{openMine.status === 'accepted' ? '수락됨 · 너래 승인 대기' : '요청을 보냄'}</span>
            </p>
            <button type="button" className="mentor-text-btn" disabled={busy} onClick={() => me && void run(() => cancelMyMentorRequest(me.uid), '요청을 취소했습니다.')}>
              취소
            </button>
          </div>
        )}
        {latestRejection && <p className="mentor-note">반려 사유 · {latestRejection.neraeRejectReason}</p>}
        <form
          className="mentor-ask"
          onSubmit={(event) => {
            event.preventDefault();
            ask(nickname);
          }}
        >
          <label htmlFor="mentor-nick">닉네임으로 요청</label>
          <div className="mentor-ask-row">
            <input id="mentor-nick" value={nickname} onChange={(event) => setNickname(event.target.value)} placeholder="멘토 닉네임" />
            <button className="mentor-btn" type="submit" disabled={busy || !nickname.trim()}>
              요청
            </button>
          </div>
        </form>
      </section>

      {incomingAccepted.length > 0 && (
        <section className="mentor-sheet">
          <h2>수락해 둔 요청</h2>
          {incomingAccepted.map((item) => (
            <div key={item.id} className="mentor-status">
              <p>
                <strong>
                  {item.menteeNickname}
                  <MentorLiveGrade uid={item.menteeUid} />
                </strong>
                <span>너래 승인 대기</span>
              </p>
              <button type="button" className="mentor-text-btn" disabled={busy} onClick={() => void run(() => withdrawMentorAcceptance(item.id, me!.uid), '수락을 철회했습니다.')}>
                수락 철회
              </button>
            </div>
          ))}
        </section>
      )}

      <section className="mentor-sheet">
        <h2>멘토를 찾는 멤버</h2>
        {sortedSeeking.length === 0 ? (
          <p className="mentor-empty">아직 없습니다.</p>
        ) : (
          <ul className="mentor-people">
            {sortedSeeking.map((person) => (
              <li key={person.uid}>
                <Link className="mentor-person-name" to={`/mypage/${person.uid}`}>
                  {person.nickname}
                  <MentorGradeMark user={person} />
                </Link>
                <span className="mentor-person-actions">
                  {person.uid !== me?.uid && (
                    <button type="button" className="mentor-text-btn" disabled={busy} onClick={() => ask(person.nickname)}>
                      요청
                    </button>
                  )}
                  {(isNerae || person.uid === me?.uid) && (
                    <button type="button" className="mentor-text-btn" disabled={busy} onClick={() => void run(() => setMentorSeeking(person.uid, false), '목록에서 내렸습니다.')}>
                      내리기
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mentor-sheet">
        <h2>멘티를 받는 멤버</h2>
        {sortedOffering.length === 0 ? (
          <p className="mentor-empty">아직 없습니다.</p>
        ) : (
          <ul className="mentor-people">
            {sortedOffering.map((person) => (
              <li key={person.uid}>
                <Link className="mentor-person-name" to={`/mypage/${person.uid}`}>
                  {person.nickname}
                  <MentorGradeMark user={person} />
                </Link>
                <span className="mentor-person-actions">
                  {person.uid !== me?.uid && (
                    <button type="button" className="mentor-text-btn" disabled={busy} onClick={() => ask(person.nickname)}>
                      요청
                    </button>
                  )}
                  {(isNerae || person.uid === me?.uid) && (
                    <button type="button" className="mentor-text-btn" disabled={busy} onClick={() => void run(() => setMentorOffering(person.uid, false), '목록에서 내렸습니다.')}>
                      내리기
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {isNerae && (
        <section className="mentor-sheet mentor-sheet--quiet">
          <h2>승인 대기</h2>
          {queue.length === 0 && <p className="mentor-empty">대기 중인 짝이 없습니다.</p>}
          {queue.map((item) => (
            <div key={item.id} className="mentor-queue">
              <p>
                <strong>
                  {item.menteeNickname}
                  <MentorLiveGrade uid={item.menteeUid} />
                </strong>
                <span>
                  멘토 {item.mentorNickname}
                  <MentorLiveGrade uid={item.mentorUid} />
                </span>
              </p>
              <div className="mentor-queue-actions">
                <button type="button" className="mentor-btn" disabled={busy} onClick={() => void run(() => approveMentorRequest(item.id), '짝을 승인했습니다.')}>
                  승인
                </button>
                <button
                  type="button"
                  className="mentor-text-btn"
                  disabled={busy}
                  onClick={() => void run(() => rejectMentorRequestByNerae(item.id, rejectReason[item.id] || ''), '반려했습니다.')}
                >
                  반려
                </button>
              </div>
              <input
                value={rejectReason[item.id] || ''}
                onChange={(event) => setRejectReason((prev) => ({ ...prev, [item.id]: event.target.value }))}
                placeholder="반려 사유, 없어도 됩니다"
              />
            </div>
          ))}
          <form
            className="mentor-ask"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                await createPairByNerae(directMentee, directMentor);
                setDirectMentee('');
                setDirectMentor('');
              }, '짝을 확정했습니다.');
            }}
          >
            <label>직접 짝 지정</label>
            <div className="mentor-ask-row">
              <input value={directMentee} onChange={(event) => setDirectMentee(event.target.value)} placeholder="멘티" />
              <input value={directMentor} onChange={(event) => setDirectMentor(event.target.value)} placeholder="멘토" />
              <button className="mentor-btn" type="submit" disabled={busy || !directMentee.trim() || !directMentor.trim()}>
                확정
              </button>
            </div>
          </form>
        </section>
      )}
    </main>
  );
};

export default MentorBoard;
