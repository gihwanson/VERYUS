import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { addDoc, collection, deleteDoc, doc, onSnapshot, orderBy, query, serverTimestamp, where } from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  MENTOR_LOG_LABEL,
  cancelMyMentorRequest,
  createPairByNerae,
  approveMentorRequest,
  rejectMentorRequestByNerae,
  requestMentor,
  offerMentorship,
  acceptMentorOffer,
  rejectMentorOffer,
  cancelMentorOffer,
  setMentorOffering,
  setMentorSeeking,
  formatMentorMonthTerms,
  MAX_MENTOR_TOPIC_LENGTH,
  normalizeMentorTopic,
  parseMentorMonthTerms,
  withdrawMentorAcceptance,
  type MentorMonthTerms,
  endMentorPair,
  pairFromDoc,
  type MentorLogType,
  type MentorPairView,
} from '../utils/mentorMentorship';
import {
  MENTOR_ACTIVITIES,
  NERAE_TEST_PAIR_ID,
  MENTOR_ACTIVITY_MEMO_MAX,
  activityDateToMs,
  formatActivityDate,
  todayActivityDate,
} from '../utils/mentorActivity';
import { MentorGradeMark, MentorLiveGrade, type GradeCarrier } from './MentorGradeMark';
import './MentorBoard.css';

interface ListedUser extends GradeCarrier {
  uid: string;
  nickname: string;
  seekTerms: MentorMonthTerms | null;
  offerTerms: MentorMonthTerms | null;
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

interface ActivityFeedRow {
  id: string;
  pairId: string;
  mentorUid: string;
  mentorNickname: string;
  menteeUid: string;
  menteeNickname: string;
  authorUid: string;
  authorNickname: string;
  date: string;
  memo: string;
  createdAtMs: number;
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
    seekTerms: parseMentorMonthTerms(data.mentorSeekTerms),
    offerTerms: parseMentorMonthTerms(data.mentorOfferTerms),
  };
}

function digitsOnly(value: string) {
  return value.replace(/[^\d]/g, '');
}

const MentorBoard: React.FC = () => {
  const location = useLocation();
  const historyMode = location.pathname.endsWith('/history');
  const [me, setMe] = useState<{
    uid: string;
    nickname: string;
    seeking: boolean;
    offering: boolean;
    seekTerms: MentorMonthTerms | null;
    offerTerms: MentorMonthTerms | null;
  } | null>(null);
  const [seekFormOpen, setSeekFormOpen] = useState(false);
  const [offerFormOpen, setOfferFormOpen] = useState(false);
  const [seekTimes, setSeekTimes] = useState('1');
  const [seekPrice, setSeekPrice] = useState('');
  const [offerTimes, setOfferTimes] = useState('1');
  const [offerPrice, setOfferPrice] = useState('');
  const [seekCoffee, setSeekCoffee] = useState(false);
  const [offerFree, setOfferFree] = useState(false);
  const [seekTopic, setSeekTopic] = useState('');
  const [offerTopic, setOfferTopic] = useState('');
  const [seeking, setSeeking] = useState<ListedUser[]>([]);
  const [offering, setOffering] = useState<ListedUser[]>([]);
  const [nickname, setNickname] = useState('');
  const [myRequests, setMyRequests] = useState<OpenRequest[]>([]);
  const [incomingAccepted, setIncomingAccepted] = useState<OpenRequest[]>([]);
  const [myOffers, setMyOffers] = useState<OpenRequest[]>([]);
  const [queue, setQueue] = useState<OpenRequest[]>([]);
  const [pairs, setPairs] = useState<MentorPairView[]>([]);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [activities, setActivities] = useState<ActivityFeedRow[]>([]);
  const [roster, setRoster] = useState<MentorPairView[]>([]);
  const [rosterReady, setRosterReady] = useState(false);
  const [boardTab, setBoardTab] = useState<'home' | 'activity' | 'write'>('home');
  const [mentorFilter, setMentorFilter] = useState('');
  const [menteeFilter, setMenteeFilter] = useState('');
  const [selectedPairId, setSelectedPairId] = useState('');
  const [writePairId, setWritePairId] = useState('');
  const [writeForm, setWriteForm] = useState({ date: todayActivityDate(), memo: '' });
  const [writeBusy, setWriteBusy] = useState(false);
  const [writeError, setWriteError] = useState('');
  const [writeMessage, setWriteMessage] = useState('');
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
          seekTerms: parseMentorMonthTerms(data.mentorSeekTerms),
          offerTerms: parseMentorMonthTerms(data.mentorOfferTerms),
        });
      });
    } catch {
      return;
    }
  }, []);

  useEffect(() => {
    if (historyMode) return;
    const unsubActivities = onSnapshot(collection(db, MENTOR_ACTIVITIES), (snap) => {
      setActivities(
        snap.docs.map((item) => {
          const data = item.data();
          return {
            id: item.id,
            pairId: String(data.pairId || ''),
            mentorUid: String(data.mentorUid || ''),
            mentorNickname: String(data.mentorNickname || ''),
            menteeUid: String(data.menteeUid || ''),
            menteeNickname: String(data.menteeNickname || ''),
            authorUid: String(data.authorUid || ''),
            authorNickname: String(data.authorNickname || ''),
            date: String(data.date || ''),
            memo: String(data.memo || ''),
            createdAtMs: Number(data.createdAtMs || 0),
          };
        })
      );
    });
    const unsubRoster = onSnapshot(collection(db, 'mentorPairs'), (snap) => {
      setRoster(snap.docs.map((item) => pairFromDoc(item.id, item.data())));
      setRosterReady(true);
    });
    return () => {
      unsubActivities();
      unsubRoster();
    };
  }, [historyMode]);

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
      const rows = snap.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<OpenRequest, 'id'>) }));
      setIncomingAccepted(rows.filter((item) => item.status === 'accepted'));
      setMyOffers(rows.filter((item) => item.status === 'offered'));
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
  const incomingOffers = myRequests.filter((item) => item.status === 'offered');
  const latestRejection = [...myRequests]
    .reverse()
    .find((item) => item.status === 'rejected_by_nerae' && item.neraeRejectReason);
  const myMentor = pairs.find((item) => item.menteeUid === me?.uid && item.status === 'active');
  const myMentees = pairs.filter((item) => item.mentorUid === me?.uid && item.status === 'active');
  const writablePairs = useMemo(() => {
    if (!me) return [];
    return pairs
      .filter((pair) => pair.status === 'active' && (pair.mentorUid === me.uid || pair.menteeUid === me.uid))
      .sort(
        (a, b) =>
          a.mentorNickname.localeCompare(b.mentorNickname, 'ko') || a.menteeNickname.localeCompare(b.menteeNickname, 'ko')
      );
  }, [pairs, me]);
  const writePair = writablePairs.find((pair) => pair.id === writePairId) || null;
  const neraePractice = isNerae && writablePairs.length === 0;

  useEffect(() => {
    if (writablePairs.length === 1) {
      setWritePairId(writablePairs[0].id);
      return;
    }
    if (writePairId && !writablePairs.some((pair) => pair.id === writePairId)) setWritePairId('');
  }, [writablePairs, writePairId]);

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

  const saveActivity = async () => {
    if (!me || (!writePair && !neraePractice)) return;
    if (auth.currentUser?.uid !== me.uid) {
      setWriteError('로그인 계정과 프로필이 다릅니다. 다시 로그인해 주세요.');
      setWriteMessage('');
      return;
    }
    const memo = writeForm.memo.trim();
    const dateMs = activityDateToMs(writeForm.date);
    if (!writeForm.date || !dateMs) {
      setWriteError('날짜를 선택해 주세요.');
      setWriteMessage('');
      return;
    }
    if (writeForm.date > todayActivityDate()) {
      setWriteError('오늘 이후 날짜는 적을 수 없습니다.');
      setWriteMessage('');
      return;
    }
    if (!memo) {
      setWriteError('메모를 적어 주세요.');
      setWriteMessage('');
      return;
    }
    if (memo.length > MENTOR_ACTIVITY_MEMO_MAX) {
      setWriteError(`메모는 ${MENTOR_ACTIVITY_MEMO_MAX}자까지 적을 수 있습니다.`);
      setWriteMessage('');
      return;
    }
    setWriteBusy(true);
    setWriteError('');
    setWriteMessage('');
    try {
      await addDoc(collection(db, MENTOR_ACTIVITIES), {
        pairId: writePair ? writePair.id : NERAE_TEST_PAIR_ID,
        mentorUid: writePair ? writePair.mentorUid : NERAE_TEST_PAIR_ID,
        mentorNickname: writePair ? writePair.mentorNickname : '민주',
        menteeUid: writePair ? writePair.menteeUid : NERAE_TEST_PAIR_ID,
        menteeNickname: writePair ? writePair.menteeNickname : '해룡',
        authorUid: me.uid,
        authorNickname: me.nickname,
        date: writeForm.date,
        dateMs,
        memo,
        createdAt: serverTimestamp(),
        createdAtMs: Date.now(),
      });
      setWriteForm({ date: todayActivityDate(), memo: '' });
      setWriteMessage(neraePractice ? '테스트 기록을 남겼습니다. 다른 멤버 목록에는 보이지 않습니다.' : '활동 기록을 남겼습니다.');
    } catch (err) {
      const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: string }).code) : '';
      setWriteError(code === 'permission-denied' ? '저장 권한이 없습니다.' : err instanceof Error ? err.message : '저장하지 못했습니다.');
    } finally {
      setWriteBusy(false);
    }
  };

  const offer = (targetNickname: string) => {
    if (!me) return;
    void run(
      () => offerMentorship({ uid: me.uid, nickname: me.nickname }, targetNickname),
      '멘토로 지원했습니다. 상대가 수락하면 너래 승인을 기다립니다.'
    );
  };

  const openSeekForm = () => {
    if (!me) return;
    setSeekTimes(String(me.seekTerms?.timesPerMonth || 1));
    setSeekCoffee(me.seekTerms?.courtesy === 'coffee');
    setSeekPrice(me.seekTerms && me.seekTerms.courtesy !== 'coffee' ? String(me.seekTerms.monthlyPrice) : '');
    setSeekTopic(me.seekTerms?.topic || '');
    setSeekFormOpen(true);
    setOfferFormOpen(false);
  };

  const openOfferForm = () => {
    if (!me) return;
    setOfferTimes(String(me.offerTerms?.timesPerMonth || 1));
    setOfferFree(me.offerTerms?.courtesy === 'free');
    setOfferPrice(me.offerTerms && me.offerTerms.courtesy !== 'free' ? String(me.offerTerms.monthlyPrice) : '');
    setOfferTopic(me.offerTerms?.topic || '');
    setOfferFormOpen(true);
    setSeekFormOpen(false);
  };

  const saveSeekTerms = () => {
    if (!me) return;
    const timesPerMonth = Number(seekTimes);
    const monthlyPrice = seekCoffee ? 0 : Number(digitsOnly(seekPrice));
    const topic = normalizeMentorTopic(seekTopic);
    void run(async () => {
      await setMentorSeeking(
        me.uid,
        true,
        seekCoffee
          ? { timesPerMonth, monthlyPrice: 0, courtesy: 'coffee', topic }
          : { timesPerMonth, monthlyPrice, topic }
      );
      setSeekFormOpen(false);
    }, me.seeking ? '멘토 찾기 조건을 바꿨습니다.' : '멘토 찾기 목록에 올렸습니다.');
  };

  const saveOfferTerms = () => {
    if (!me) return;
    const timesPerMonth = Number(offerTimes);
    const monthlyPrice = offerFree ? 0 : Number(digitsOnly(offerPrice));
    const topic = normalizeMentorTopic(offerTopic);
    void run(async () => {
      await setMentorOffering(
        me.uid,
        true,
        offerFree
          ? { timesPerMonth, monthlyPrice: 0, courtesy: 'free', topic }
          : { timesPerMonth, monthlyPrice, topic }
      );
      setOfferFormOpen(false);
    }, me.offering ? '멘티 받기 조건을 바꿨습니다.' : '멘티 받기 목록에 올렸습니다.');
  };

  const mentorQuery = mentorFilter.trim().toLowerCase();
  const menteeQuery = menteeFilter.trim().toLowerCase();

  const mentorGroups = useMemo(() => {
    const map = new Map<string, { mentorUid: string; mentorNickname: string; mentees: MentorPairView[] }>();
    roster
      .filter((pair) => pair.status === 'active')
      .filter((pair) => !mentorQuery || pair.mentorNickname.toLowerCase().includes(mentorQuery))
      .filter((pair) => !menteeQuery || pair.menteeNickname.toLowerCase().includes(menteeQuery))
      .forEach((pair) => {
        const key = pair.mentorUid || pair.mentorNickname;
        const group = map.get(key) || { mentorUid: pair.mentorUid, mentorNickname: pair.mentorNickname, mentees: [] };
        group.mentorNickname = pair.mentorNickname || group.mentorNickname;
        group.mentees.push(pair);
        map.set(key, group);
      });
    return [...map.values()]
      .map((group) => ({
        ...group,
        mentees: [...group.mentees].sort((a, b) => a.menteeNickname.localeCompare(b.menteeNickname, 'ko')),
      }))
      .sort((a, b) => a.mentorNickname.localeCompare(b.mentorNickname, 'ko'));
  }, [roster, mentorQuery, menteeQuery]);

  useEffect(() => {
    if (!rosterReady || !selectedPairId) return;
    const visible = mentorGroups.some((group) => group.mentees.some((pair) => pair.id === selectedPairId));
    if (!visible) setSelectedPairId('');
  }, [rosterReady, selectedPairId, mentorGroups]);

  const selectedPair = roster.find((pair) => pair.id === selectedPairId) || null;

  const activityFeed = useMemo(() => {
    return activities
      .filter((row) => row.pairId && row.pairId !== 'example' && row.pairId !== NERAE_TEST_PAIR_ID)
      .filter((row) => !selectedPairId || row.pairId === selectedPairId)
      .filter((row) => !mentorQuery || row.mentorNickname.toLowerCase().includes(mentorQuery))
      .filter((row) => !menteeQuery || row.menteeNickname.toLowerCase().includes(menteeQuery))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAtMs - a.createdAtMs);
  }, [activities, selectedPairId, mentorQuery, menteeQuery]);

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
        <span className="mentor-head-links">
          {isNerae && (
            <Link className="mentor-text-link" to="/mentors/activity/example">활동 기록 예시</Link>
          )}
          <Link className="mentor-text-link" to="/mentors/history">기록 보기</Link>
        </span>
      </header>
      <div className="mentor-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={boardTab === 'home'} className={boardTab === 'home' ? 'is-on' : ''} onClick={() => setBoardTab('home')}>
          멘토 · 멘티
        </button>
        <button type="button" role="tab" aria-selected={boardTab === 'activity'} className={boardTab === 'activity' ? 'is-on' : ''} onClick={() => setBoardTab('activity')}>
          활동 기록
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={boardTab === 'write'}
          className={boardTab === 'write' ? 'mentor-tab-write is-on' : 'mentor-tab-write'}
          onClick={() => setBoardTab('write')}
        >
          기록하기
        </button>
      </div>
      {error && <p className="mentor-error">{error}</p>}
      {message && <p className="mentor-ok">{message}</p>}

      {boardTab === 'write' ? (
        <section className="mentor-sheet">
          <h2>활동 기록 쓰기</h2>
          <p className="mentor-hint">
            {neraePractice
              ? '너래 테스트입니다. 멘토 민주, 멘티 해룡으로 적어 보고, 다른 멤버 목록에는 보이지 않습니다.'
              : '날짜와 메모를 적으면 됩니다.'}
          </p>
          {writablePairs.length === 0 && !neraePractice ? (
            <p className="mentor-empty">진행 중인 짝이 있어야 기록을 쓸 수 있습니다.</p>
          ) : (
            <>
              {writablePairs.length > 1 && (
                <div className="mentor-write-pairs">
                  {writablePairs.map((pair) => (
                    <button
                      key={pair.id}
                      type="button"
                      className={writePairId === pair.id ? 'is-on' : ''}
                      onClick={() => {
                        setWritePairId(pair.id);
                        setWriteError('');
                        setWriteMessage('');
                      }}
                    >
                      멘토 {pair.mentorNickname} · 멘티 {pair.menteeNickname}
                    </button>
                  ))}
                </div>
              )}
              {(writePair || neraePractice) && (
                <form
                  className="mentor-activity-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void saveActivity();
                  }}
                >
                  {(writablePairs.length === 1 || neraePractice) && (
                    <p className="mentor-activity-pair">
                      <span>멘토 {writePair ? writePair.mentorNickname : '민주'}</span>
                      <span>멘티 {writePair ? writePair.menteeNickname : '해룡'}</span>
                    </p>
                  )}
                  <label htmlFor="mentor-write-date">날짜</label>
                  <input
                    id="mentor-write-date"
                    type="date"
                    max={todayActivityDate()}
                    value={writeForm.date}
                    onChange={(event) => setWriteForm((prev) => ({ ...prev, date: event.target.value }))}
                  />
                  <label htmlFor="mentor-write-memo">메모</label>
                  <textarea
                    id="mentor-write-memo"
                    value={writeForm.memo}
                    maxLength={MENTOR_ACTIVITY_MEMO_MAX}
                    rows={6}
                    placeholder="무엇을 했는지 적어 주세요."
                    onChange={(event) => setWriteForm((prev) => ({ ...prev, memo: event.target.value }))}
                  />
                  <p className="mentor-memo-count">{writeForm.memo.length} / {MENTOR_ACTIVITY_MEMO_MAX}</p>
                  {writeError && <p className="mentor-error">{writeError}</p>}
                  {writeMessage && <p className="mentor-ok">{writeMessage}</p>}
                  <div className="mentor-activity-actions">
                    <button className="mentor-btn" type="submit" disabled={writeBusy}>
                      기록하기
                    </button>
                    {writePair && (
                      <Link className="mentor-text-link" to={`/mentors/activity/${writePair.id}`}>
                        이 짝 기록 보기
                      </Link>
                    )}
                  </div>
                </form>
              )}
              {neraePractice && (
                <ul className="mentor-activity-list">
                  {activities
                    .filter((entry) => entry.pairId === NERAE_TEST_PAIR_ID)
                    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAtMs - a.createdAtMs)
                    .map((entry) => (
                      <li key={entry.id} className="mentor-activity-item">
                        <div className="mentor-activity-meta">
                          <time>{formatActivityDate(entry.date)}</time>
                          <span>너래</span>
                        </div>
                        <p>{entry.memo}</p>
                        <button
                          type="button"
                          className="mentor-text-btn"
                          disabled={writeBusy}
                          onClick={() => {
                            setWriteBusy(true);
                            setWriteError('');
                            void deleteDoc(doc(db, MENTOR_ACTIVITIES, entry.id))
                              .then(() => setWriteMessage('테스트 기록을 지웠습니다.'))
                              .catch(() => setWriteError('지우지 못했습니다.'))
                              .finally(() => setWriteBusy(false));
                          }}
                        >
                          삭제
                        </button>
                      </li>
                    ))}
                </ul>
              )}
            </>
          )}
        </section>
      ) : boardTab === 'activity' ? (
        <>
        <section className="mentor-sheet">
          <h2>진행 중인 짝</h2>
          <div className="mentor-activity-filters">
            <input
              value={mentorFilter}
              onChange={(event) => setMentorFilter(event.target.value)}
              placeholder="멘토 검색"
              aria-label="멘토 검색"
            />
            <input
              value={menteeFilter}
              onChange={(event) => setMenteeFilter(event.target.value)}
              placeholder="멘티 검색"
              aria-label="멘티 검색"
            />
          </div>
          {!rosterReady ? (
            <p className="mentor-empty">짝 목록을 불러오는 중입니다.</p>
          ) : mentorGroups.length === 0 ? (
            <p className="mentor-empty">
              {mentorQuery || menteeQuery ? '찾는 짝이 없습니다.' : '진행 중인 짝이 없습니다.'}
            </p>
          ) : (
            <div className="mentor-pair-roster">
              <div className="mentor-pair-head">
                <span>멘토</span>
                <span>멘티</span>
              </div>
              {mentorGroups.map((group) => (
                <div key={group.mentorUid || group.mentorNickname} className="mentor-pair-row">
                  <strong>{group.mentorNickname}</strong>
                  <div className="mentor-pair-names">
                    {group.mentees.map((pair) => (
                      <button
                        key={pair.id}
                        type="button"
                        aria-pressed={selectedPairId === pair.id}
                        className={selectedPairId === pair.id ? 'is-on' : ''}
                        onClick={() => setSelectedPairId((current) => (current === pair.id ? '' : pair.id))}
                      >
                        {pair.menteeNickname}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="mentor-sheet">
          <div className="mentor-feed-head">
            <h2>
              {selectedPair
                ? `${selectedPair.mentorNickname} · ${selectedPair.menteeNickname}`
                : '활동 기록'}
            </h2>
            {selectedPair && (
              <button type="button" className="mentor-text-btn" onClick={() => setSelectedPairId('')}>
                전체 보기
              </button>
            )}
          </div>
          {activityFeed.length === 0 ? (
            <p className="mentor-empty">
              {selectedPairId || mentorQuery || menteeQuery ? '찾는 활동 기록이 없습니다.' : '아직 활동 기록이 없습니다.'}
            </p>
          ) : (
            <ul className="mentor-activity-list">
              {activityFeed.map((entry) => (
                <li key={entry.id} className="mentor-activity-item">
                  <div className="mentor-activity-meta">
                    <time>{formatActivityDate(entry.date)}</time>
                    <span>
                      {entry.authorUid === entry.mentorUid ? '멘토' : entry.authorUid === entry.menteeUid ? '멘티' : ''}{' '}
                      {entry.authorNickname}
                    </span>
                  </div>
                  <Link className="mentor-activity-group-title" to={`/mentors/activity/${entry.pairId}`}>
                    멘토 {entry.mentorNickname} · 멘티 {entry.menteeNickname}
                  </Link>
                  <p>{entry.memo}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
        </>
      ) : (
      <>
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
              <span className="mentor-person-actions">
                <Link className="mentor-text-link" to={`/mentors/activity/${myMentor.id}`}>활동 기록</Link>
                <button type="button" className="mentor-text-btn" disabled={busy} onClick={() => void run(() => endMentorPair(myMentor.id), '멘토 관계를 끊었습니다.')}>
                  관계 끊기
                </button>
              </span>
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
                    <span className="mentor-person-actions">
                      <Link className="mentor-text-link" to={`/mentors/activity/${item.id}`}>활동 기록</Link>
                      <button type="button" className="mentor-text-btn" disabled={busy} onClick={() => void run(() => endMentorPair(item.id), '멘티 관계를 끊었습니다.')}>
                        끊기
                      </button>
                    </span>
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
            onClick={() => {
              if (!me) return;
              if (me.seeking) {
                setSeekFormOpen(false);
                void run(() => setMentorSeeking(me.uid, false), '멘토 찾기 목록에서 내렸습니다.');
                return;
              }
              openSeekForm();
            }}
          >
            <span>멘토 찾기</span>
            <small>
              {me?.seeking
                ? me.seekTerms
                  ? formatMentorMonthTerms(me.seekTerms)
                  : '목록에 올라가 있음'
                : '월 횟수와 월 금액 적기'}
            </small>
          </button>
          <button
            type="button"
            className={`mentor-toggle${me?.offering ? ' is-on' : ''}`}
            disabled={busy}
            onClick={() => {
              if (!me) return;
              if (me.offering) {
                setOfferFormOpen(false);
                void run(() => setMentorOffering(me.uid, false), '멘티 받기를 그만했습니다.');
                return;
              }
              openOfferForm();
            }}
          >
            <span>멘티 받기</span>
            <small>
              {me?.offering
                ? me.offerTerms
                  ? formatMentorMonthTerms(me.offerTerms)
                  : '받는 중'
                : '월 횟수와 월 금액 적기'}
            </small>
          </button>
        </div>
        {(me?.seeking || me?.offering) && (
          <div className="mentor-terms-edit">
            {me.seeking && (
              <button type="button" className="mentor-text-btn" disabled={busy} onClick={openSeekForm}>
                멘토 찾기 조건 바꾸기
              </button>
            )}
            {me.offering && (
              <button type="button" className="mentor-text-btn" disabled={busy} onClick={openOfferForm}>
                멘티 받기 조건 바꾸기
              </button>
            )}
          </div>
        )}
        {seekFormOpen && (
          <form
            className="mentor-terms-form"
            onSubmit={(event) => {
              event.preventDefault();
              saveSeekTerms();
            }}
          >
            <p>멘토를 찾을 때 보이는 조건입니다. 금액은 한 달 기준입니다.</p>
            <label>
              어떤 부분을 배우고 싶나요
              <textarea
                rows={2}
                maxLength={MAX_MENTOR_TOPIC_LENGTH}
                placeholder="예: 비트박스 배우고 싶어요"
                value={seekTopic}
                onChange={(event) => setSeekTopic(event.target.value)}
              />
            </label>
            <label>
              한 달에 몇 번
              <input
                type="number"
                min={1}
                max={30}
                inputMode="numeric"
                value={seekTimes}
                onChange={(event) => setSeekTimes(event.target.value)}
              />
            </label>
            <div className="mentor-terms-choice">
              <label>
                <input
                  type="radio"
                  name="seek-pay"
                  checked={!seekCoffee}
                  onChange={() => setSeekCoffee(false)}
                />
                한 달에 얼마
              </label>
              <label>
                <input
                  type="radio"
                  name="seek-pay"
                  checked={seekCoffee}
                  onChange={() => setSeekCoffee(true)}
                />
                커피라도 사드릴게요
              </label>
            </div>
            {!seekCoffee && (
              <label>
                한 달에 얼마 (원)
                <input
                  inputMode="numeric"
                  placeholder="예: 200000"
                  value={seekPrice}
                  onChange={(event) => setSeekPrice(digitsOnly(event.target.value))}
                />
              </label>
            )}
            <div className="mentor-terms-form-actions">
              <button className="mentor-btn" type="submit" disabled={busy || !normalizeMentorTopic(seekTopic) || (!seekCoffee && seekPrice === '')}>
                {me?.seeking ? '조건 저장' : '목록에 올리기'}
              </button>
              <button type="button" className="mentor-text-btn" onClick={() => setSeekFormOpen(false)}>
                취소
              </button>
            </div>
          </form>
        )}
        {offerFormOpen && (
          <form
            className="mentor-terms-form"
            onSubmit={(event) => {
              event.preventDefault();
              saveOfferTerms();
            }}
          >
            <p>멘티를 받을 때 보이는 조건입니다. 금액은 한 달 기준입니다.</p>
            <label>
              어떤 부분을 가르치나요
              <textarea
                rows={2}
                maxLength={MAX_MENTOR_TOPIC_LENGTH}
                placeholder="예: 비트박스 쉽게 가르쳐드립니다~~"
                value={offerTopic}
                onChange={(event) => setOfferTopic(event.target.value)}
              />
            </label>
            <label>
              한 달에 몇 번
              <input
                type="number"
                min={1}
                max={30}
                inputMode="numeric"
                value={offerTimes}
                onChange={(event) => setOfferTimes(event.target.value)}
              />
            </label>
            <div className="mentor-terms-choice">
              <label>
                <input
                  type="radio"
                  name="offer-pay"
                  checked={!offerFree}
                  onChange={() => setOfferFree(false)}
                />
                한 달에 얼마
              </label>
              <label>
                <input
                  type="radio"
                  name="offer-pay"
                  checked={offerFree}
                  onChange={() => setOfferFree(true)}
                />
                무료로 해줄게요
              </label>
            </div>
            {!offerFree && (
              <label>
                한 달에 얼마 (원)
                <input
                  inputMode="numeric"
                  placeholder="예: 200000"
                  value={offerPrice}
                  onChange={(event) => setOfferPrice(digitsOnly(event.target.value))}
                />
              </label>
            )}
            <div className="mentor-terms-form-actions">
              <button className="mentor-btn" type="submit" disabled={busy || !normalizeMentorTopic(offerTopic) || (!offerFree && offerPrice === '')}>
                {me?.offering ? '조건 저장' : '목록에 올리기'}
              </button>
              <button type="button" className="mentor-text-btn" onClick={() => setOfferFormOpen(false)}>
                취소
              </button>
            </div>
          </form>
        )}
        <p className="mentor-hint">목록에 올린 조건은 다른 멤버에게 보입니다. 목록에서 내리면 아직 수락되지 않은 요청은 함께 취소됩니다. 그만받기 후에도 닉네임 요청은 받을 수 있습니다.</p>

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

      {incomingOffers.length > 0 && (
        <section className="mentor-sheet">
          <h2>받은 멘토지원</h2>
          <p className="mentor-hint">수락하면 너래 승인을 기다립니다. 다른 지원은 함께 마감됩니다.</p>
          {incomingOffers.map((item) => (
            <div key={item.id} className="mentor-status">
              <p>
                <strong>
                  {item.mentorNickname}
                  <MentorLiveGrade uid={item.mentorUid} />
                </strong>
                <span>멘토가 되겠다고 지원했습니다</span>
              </p>
              <span className="mentor-person-actions">
                <button
                  type="button"
                  className="mentor-btn"
                  disabled={busy}
                  onClick={() => me && void run(() => acceptMentorOffer(item.id, me.uid), '지원을 수락했습니다. 너래 승인을 기다립니다.')}
                >
                  수락
                </button>
                <button
                  type="button"
                  className="mentor-text-btn"
                  disabled={busy}
                  onClick={() => me && void run(() => rejectMentorOffer(item.id, me.uid), '지원을 거절했습니다.')}
                >
                  거절
                </button>
              </span>
            </div>
          ))}
        </section>
      )}

      {myOffers.length > 0 && (
        <section className="mentor-sheet">
          <h2>내 멘토지원</h2>
          {myOffers.map((item) => (
            <div key={item.id} className="mentor-status">
              <p>
                <strong>
                  {item.menteeNickname}
                  <MentorLiveGrade uid={item.menteeUid} />
                </strong>
                <span>상대 수락 대기</span>
              </p>
              <button
                type="button"
                className="mentor-text-btn"
                disabled={busy}
                onClick={() => me && void run(() => cancelMentorOffer(item.id, me.uid), '멘토지원을 취소했습니다.')}
              >
                지원 취소
              </button>
            </div>
          ))}
        </section>
      )}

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
                <div className="mentor-person-main">
                  <Link className="mentor-person-name" to={`/mypage/${person.uid}`}>
                    {person.nickname}
                    <MentorGradeMark user={person} />
                  </Link>
                  {person.seekTerms?.topic && <p className="mentor-topic">{person.seekTerms.topic}</p>}
                  <p className={`mentor-terms${person.seekTerms ? '' : ' is-empty'}`}>
                    {person.seekTerms ? formatMentorMonthTerms(person.seekTerms) : '조건 미입력'}
                  </p>
                </div>
                <span className="mentor-person-actions">
                  {person.uid !== me?.uid && (
                    myOffers.some((item) => item.menteeUid === person.uid) ? (
                      <button
                        type="button"
                        className="mentor-text-btn"
                        disabled={busy}
                        onClick={() => {
                          const offerRow = myOffers.find((item) => item.menteeUid === person.uid);
                          if (offerRow && me) void run(() => cancelMentorOffer(offerRow.id, me.uid), '멘토지원을 취소했습니다.');
                        }}
                      >
                        지원 취소
                      </button>
                    ) : (
                      <button type="button" className="mentor-text-btn" disabled={busy} onClick={() => offer(person.nickname)}>
                        멘토지원
                      </button>
                    )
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
                <div className="mentor-person-main">
                  <Link className="mentor-person-name" to={`/mypage/${person.uid}`}>
                    {person.nickname}
                    <MentorGradeMark user={person} />
                  </Link>
                  {person.offerTerms?.topic && <p className="mentor-topic">{person.offerTerms.topic}</p>}
                  <p className={`mentor-terms${person.offerTerms ? '' : ' is-empty'}`}>
                    {person.offerTerms ? formatMentorMonthTerms(person.offerTerms) : '조건 미입력'}
                  </p>
                </div>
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
      </>
      )}
    </main>
  );
};

export default MentorBoard;
