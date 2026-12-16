import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import { formatMentorDate, pairFromDoc, type MentorPairView } from '../utils/mentorMentorship';
import {
  MENTOR_ACTIVITIES,
  MENTOR_ACTIVITY_MEMO_MAX,
  MENTOR_ACTIVITY_TYPES,
  activityDateToMs,
  formatActivityDate,
  isMentorActivityType,
  todayActivityDate,
  type MentorActivityType,
} from '../utils/mentorActivity';
import './MentorBoard.css';

interface ActivityEntry {
  id: string;
  authorUid: string;
  authorNickname: string;
  date: string;
  type: string;
  memo: string;
  createdAtMs: number;
}

const emptyForm = () => ({
  date: todayActivityDate(),
  type: '' as MentorActivityType | '',
  memo: '',
});

const EXAMPLE_PAIR_ID = 'example';

function readMe() {
  try {
    const parsed = JSON.parse(localStorage.getItem('veryus_user') || '') as { uid?: string; nickname?: string };
    if (!parsed?.uid) return null;
    return { uid: String(parsed.uid), nickname: String(parsed.nickname || '') };
  } catch {
    return null;
  }
}

function sampleExampleEntries(): ActivityEntry[] {
  const date = todayActivityDate();
  return [
    {
      id: 'example-mentor',
      authorUid: 'example-mentor',
      authorNickname: '민주',
      date,
      type: '발성',
      memo: '발성으로 워밍업',
      createdAtMs: 2,
    },
    {
      id: 'example-mentee',
      authorUid: 'example-mentee',
      authorNickname: '해룡',
      date,
      type: '곡 연습',
      memo: '같이 부른 곡 한 절',
      createdAtMs: 1,
    },
  ];
}

const MentorActivity: React.FC = () => {
  const { pairId = '' } = useParams();
  const exampleMode = pairId === EXAMPLE_PAIR_ID;
  const [me, setMe] = useState<{ uid: string; nickname: string } | null>(readMe);
  const [exampleEntries, setExampleEntries] = useState<ActivityEntry[]>(sampleExampleEntries);
  const [pair, setPair] = useState<MentorPairView | null>(null);
  const [missing, setMissing] = useState(false);
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const raw = localStorage.getItem('veryus_user');
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as { uid?: string; nickname?: string };
      if (!parsed.uid) return;
      setMe({ uid: parsed.uid, nickname: String(parsed.nickname || '') });
    } catch {
      setMe(null);
    }
  }, []);

  useEffect(() => {
    if (!pairId || exampleMode) return;
    const unsub = onSnapshot(doc(db, 'mentorPairs', pairId), (snap) => {
      if (!snap.exists()) {
        setPair(null);
        setMissing(true);
        return;
      }
      setMissing(false);
      setPair(pairFromDoc(snap.id, snap.data()));
    });
    return () => unsub();
  }, [pairId, exampleMode]);

  useEffect(() => {
    if (!pairId || exampleMode) return;
    const unsub = onSnapshot(query(collection(db, MENTOR_ACTIVITIES), where('pairId', '==', pairId)), (snap) => {
      setEntries(
        snap.docs.map((item) => {
          const data = item.data();
          return {
            id: item.id,
            authorUid: String(data.authorUid || ''),
            authorNickname: String(data.authorNickname || ''),
            date: String(data.date || ''),
            type: String(data.type || ''),
            memo: String(data.memo || ''),
            createdAtMs: Number(data.createdAtMs || 0),
          };
        })
      );
    });
    return () => unsub();
  }, [pairId, exampleMode]);

  const sorted = useMemo(
    () =>
      [...entries].sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAtMs - a.createdAtMs
      ),
    [entries]
  );
  const exampleSorted = useMemo(
    () =>
      [...exampleEntries].sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAtMs - a.createdAtMs
      ),
    [exampleEntries]
  );

  const canWrite = Boolean(
    me && pair && pair.status === 'active' && (me.uid === pair.mentorUid || me.uid === pair.menteeUid)
  );

  const resetForm = () => {
    setForm(emptyForm());
    setEditingId('');
  };

  const save = async () => {
    if (!me || !pair || !canWrite) return;
    const memo = form.memo.trim();
    const dateMs = activityDateToMs(form.date);
    if (!form.date || !dateMs) {
      setError('날짜를 선택해 주세요.');
      return;
    }
    if (form.date > todayActivityDate()) {
      setError('오늘 이후 날짜는 적을 수 없습니다.');
      return;
    }
    if (!isMentorActivityType(form.type)) {
      setError('트레이닝 종류를 선택해 주세요.');
      return;
    }
    if (!memo) {
      setError('무엇을 했는지 한 줄 적어 주세요.');
      return;
    }
    if (memo.length > MENTOR_ACTIVITY_MEMO_MAX) {
      setError(`메모는 ${MENTOR_ACTIVITY_MEMO_MAX}자까지 적을 수 있습니다.`);
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (editingId) {
        await updateDoc(doc(db, MENTOR_ACTIVITIES, editingId), {
          date: form.date,
          dateMs,
          type: form.type,
          memo,
          updatedAtMs: Date.now(),
        });
        setMessage('기록을 수정했습니다.');
      } else {
        await addDoc(collection(db, MENTOR_ACTIVITIES), {
          pairId: pair.id,
          mentorUid: pair.mentorUid,
          mentorNickname: pair.mentorNickname,
          menteeUid: pair.menteeUid,
          menteeNickname: pair.menteeNickname,
          authorUid: me.uid,
          authorNickname: me.nickname,
          date: form.date,
          dateMs,
          type: form.type,
          memo,
          createdAt: serverTimestamp(),
          createdAtMs: Date.now(),
        });
        setMessage('활동 기록을 남겼습니다.');
      }
      resetForm();
    } catch (err) {
      const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: string }).code) : '';
      setError(code === 'permission-denied' ? '저장 권한이 없습니다.' : err instanceof Error ? err.message : '저장하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (entry: ActivityEntry) => {
    if (!window.confirm('이 활동 기록을 지울까요?')) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await deleteDoc(doc(db, MENTOR_ACTIVITIES, entry.id));
      if (editingId === entry.id) resetForm();
      setMessage('기록을 지웠습니다.');
    } catch (err) {
      const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: string }).code) : '';
      setError(code === 'permission-denied' ? '삭제 권한이 없습니다.' : err instanceof Error ? err.message : '지우지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const draftError = () => {
    const memo = form.memo.trim();
    const dateMs = activityDateToMs(form.date);
    if (!form.date || !dateMs) return '날짜를 선택해 주세요.';
    if (form.date > todayActivityDate()) return '오늘 이후 날짜는 적을 수 없습니다.';
    if (!isMentorActivityType(form.type)) return '트레이닝 종류를 선택해 주세요.';
    if (!memo) return '무엇을 했는지 한 줄 적어 주세요.';
    if (memo.length > MENTOR_ACTIVITY_MEMO_MAX) return `메모는 ${MENTOR_ACTIVITY_MEMO_MAX}자까지 적을 수 있습니다.`;
    return '';
  };

  const saveExample = () => {
    const problem = draftError();
    if (problem) {
      setError(problem);
      setMessage('');
      return;
    }
    const memo = form.memo.trim();
    setExampleEntries((prev) => {
      if (editingId) {
        return prev.map((entry) =>
          entry.id === editingId ? { ...entry, date: form.date, type: form.type, memo } : entry
        );
      }
      return [
        {
          id: `example-${Date.now()}`,
          authorUid: 'example-mentor',
          authorNickname: '민주',
          date: form.date,
          type: form.type,
          memo,
          createdAtMs: Date.now(),
        },
        ...prev,
      ];
    });
    resetForm();
    setError('');
    setMessage(editingId ? '예시 기록을 수정했습니다.' : '예시에 기록을 남겨 보았습니다. 저장되지는 않습니다.');
  };

  const sideOf = (authorUid: string) => {
    if (authorUid === 'example-mentee') return '멘티';
    if (authorUid === 'example-mentor') return '멘토';
    if (!pair) return '';
    if (authorUid === pair.mentorUid) return '멘토';
    if (authorUid === pair.menteeUid) return '멘티';
    return '';
  };

  if (exampleMode) {
    return (
      <main className="mentor-board">
        <header className="mentor-board-head">
          <div>
            <p className="mentor-kicker">예시</p>
            <h1>활동 기록</h1>
          </div>
          <Link className="mentor-text-link" to="/mentors">돌아가기</Link>
        </header>
        {me && me.nickname !== '너래' ? (
          <p className="mentor-empty">활동 기록 예시는 너래만 볼 수 있습니다.</p>
        ) : (
          <section className="mentor-sheet">
            <p className="mentor-activity-pair">
              <span>멘토 민주</span>
              <span>멘티 해룡</span>
            </p>
            <p className="mentor-hint">입력해도 저장되지 않습니다. 이 화면에서만 글쓰기 칸을 살펴볼 수 있습니다.</p>
            <form
              className="mentor-activity-form"
              onSubmit={(event) => {
                event.preventDefault();
                saveExample();
              }}
            >
              <label htmlFor="mentor-activity-date">날짜</label>
              <input
                id="mentor-activity-date"
                type="date"
                max={todayActivityDate()}
                value={form.date}
                onChange={(event) => setForm((prev) => ({ ...prev, date: event.target.value }))}
              />
              <p className="mentor-activity-label">트레이닝</p>
              <div className="mentor-type-picks">
                {MENTOR_ACTIVITY_TYPES.map((type) => (
                  <button
                    key={type}
                    type="button"
                    className={`mentor-type-pick${form.type === type ? ' is-on' : ''}`}
                    aria-pressed={form.type === type}
                    onClick={() => setForm((prev) => ({ ...prev, type }))}
                  >
                    {type}
                  </button>
                ))}
              </div>
              <label htmlFor="mentor-activity-memo">한 줄</label>
              <input
                id="mentor-activity-memo"
                value={form.memo}
                maxLength={MENTOR_ACTIVITY_MEMO_MAX}
                placeholder="무엇을 했는지 한 줄"
                onChange={(event) => setForm((prev) => ({ ...prev, memo: event.target.value }))}
              />
              {error && <p className="mentor-error">{error}</p>}
              {message && <p className="mentor-ok">{message}</p>}
              <div className="mentor-activity-actions">
                <button className="mentor-btn" type="submit" disabled={busy}>
                  {editingId ? '수정하기' : '기록하기'}
                </button>
                {editingId && (
                  <button className="mentor-text-btn" type="button" disabled={busy} onClick={resetForm}>
                    취소
                  </button>
                )}
              </div>
            </form>
            <ul className="mentor-activity-list">
              {exampleSorted.map((entry) => (
                <li key={entry.id} className="mentor-activity-item">
                  <div className="mentor-activity-meta">
                    <time>{formatActivityDate(entry.date)}</time>
                    <span>
                      {sideOf(entry.authorUid)} {entry.authorNickname}
                    </span>
                  </div>
                  <strong>{entry.type}</strong>
                  <p>{entry.memo}</p>
                  <div className="mentor-activity-actions">
                    <button
                      type="button"
                      className="mentor-text-btn"
                      onClick={() => {
                        setEditingId(entry.id);
                        setForm({
                          date: entry.date,
                          type: isMentorActivityType(entry.type) ? entry.type : '',
                          memo: entry.memo,
                        });
                        setError('');
                        setMessage('');
                      }}
                    >
                      수정
                    </button>
                    <button
                      type="button"
                      className="mentor-text-btn"
                      onClick={() => {
                        setExampleEntries((prev) => prev.filter((item) => item.id !== entry.id));
                        if (editingId === entry.id) resetForm();
                      }}
                    >
                      삭제
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    );
  }

  return (
    <main className="mentor-board">
      <header className="mentor-board-head">
        <div>
          <p className="mentor-kicker">멘토 · 멘티</p>
          <h1>활동 기록</h1>
        </div>
        <Link className="mentor-text-link" to="/mentors">돌아가기</Link>
      </header>

      {missing && <p className="mentor-empty">없는 짝입니다.</p>}

      {pair && (
        <section className="mentor-sheet">
          <p className="mentor-activity-pair">
            <span>멘토 {pair.mentorNickname}</span>
            <span>멘티 {pair.menteeNickname}</span>
          </p>
          <p className="mentor-hint">
            {formatMentorDate(pair.startedAtMs)}
            {pair.status === 'ended' ? ` ~ ${formatMentorDate(pair.endedAtMs)}` : ' ~ 진행 중'}
          </p>

          {canWrite ? (
            <form
              className="mentor-activity-form"
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <label htmlFor="mentor-activity-date">날짜</label>
              <input
                id="mentor-activity-date"
                type="date"
                max={todayActivityDate()}
                value={form.date}
                onChange={(event) => setForm((prev) => ({ ...prev, date: event.target.value }))}
              />
              <p className="mentor-activity-label">트레이닝</p>
              <div className="mentor-type-picks">
                {MENTOR_ACTIVITY_TYPES.map((type) => (
                  <button
                    key={type}
                    type="button"
                    className={`mentor-type-pick${form.type === type ? ' is-on' : ''}`}
                    aria-pressed={form.type === type}
                    onClick={() => setForm((prev) => ({ ...prev, type }))}
                  >
                    {type}
                  </button>
                ))}
              </div>
              <label htmlFor="mentor-activity-memo">한 줄</label>
              <input
                id="mentor-activity-memo"
                value={form.memo}
                maxLength={MENTOR_ACTIVITY_MEMO_MAX}
                placeholder="무엇을 했는지 한 줄"
                onChange={(event) => setForm((prev) => ({ ...prev, memo: event.target.value }))}
              />
              {error && <p className="mentor-error">{error}</p>}
              {message && <p className="mentor-ok">{message}</p>}
              <div className="mentor-activity-actions">
                <button className="mentor-btn" type="submit" disabled={busy}>
                  {editingId ? '수정하기' : '기록하기'}
                </button>
                {editingId && (
                  <button className="mentor-text-btn" type="button" disabled={busy} onClick={resetForm}>
                    취소
                  </button>
                )}
              </div>
            </form>
          ) : (
            <p className="mentor-hint">
              {pair.status === 'ended'
                ? '관계가 끝나 새 기록은 쓸 수 없습니다.'
                : '이 짝의 활동 기록입니다. 멘토와 멘티만 글을 쓸 수 있습니다.'}
            </p>
          )}

          {sorted.length === 0 ? (
            <p className="mentor-empty">아직 활동 기록이 없습니다.</p>
          ) : (
            <ul className="mentor-activity-list">
              {sorted.map((entry) => (
                <li key={entry.id} className="mentor-activity-item">
                  <div className="mentor-activity-meta">
                    <time>{formatActivityDate(entry.date)}</time>
                    <span>
                      {sideOf(entry.authorUid)} {entry.authorNickname}
                    </span>
                  </div>
                  <strong>{entry.type}</strong>
                  <p>{entry.memo}</p>
                  {me?.uid === entry.authorUid && (
                    <div className="mentor-activity-actions">
                      <button
                        type="button"
                        className="mentor-text-btn"
                        disabled={busy}
                        onClick={() => {
                          setEditingId(entry.id);
                          setForm({
                            date: entry.date,
                            type: isMentorActivityType(entry.type) ? entry.type : '',
                            memo: entry.memo,
                          });
                          setError('');
                          setMessage('');
                        }}
                      >
                        수정
                      </button>
                      <button type="button" className="mentor-text-btn" disabled={busy} onClick={() => void remove(entry)}>
                        삭제
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!canWrite && error && <p className="mentor-error">{error}</p>}
          {!canWrite && message && <p className="mentor-ok">{message}</p>}
        </section>
      )}
    </main>
  );
};

export default MentorActivity;
