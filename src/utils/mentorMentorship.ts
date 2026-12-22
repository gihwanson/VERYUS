import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { db } from '../firebase';
import { renameMentorActivityNicknames } from './mentorActivity';
import { NotificationService } from './notificationService';

export type MentorLogType =
  | 'request'
  | 'request_cancel'
  | 'mentor_offer'
  | 'offer_accept'
  | 'offer_reject'
  | 'offer_cancel'
  | 'accept'
  | 'accept_withdraw'
  | 'reject'
  | 'nerae_approve'
  | 'nerae_reject'
  | 'nerae_direct'
  | 'end';

export const MENTOR_LOG_LABEL: Record<MentorLogType, string> = {
  request: '멘토 요청',
  request_cancel: '요청 취소',
  mentor_offer: '멘토지원',
  offer_accept: '지원 수락',
  offer_reject: '지원 거절',
  offer_cancel: '지원 취소',
  accept: '수락',
  accept_withdraw: '수락 철회',
  reject: '거절',
  nerae_approve: '너래 승인',
  nerae_reject: '너래 반려',
  nerae_direct: '너래 직접 지정',
  end: '관계 종료',
};

export interface MentorPerson {
  uid: string;
  nickname: string;
}

export interface MentorPairView {
  id: string;
  menteeUid: string;
  menteeNickname: string;
  mentorUid: string;
  mentorNickname: string;
  status: 'active' | 'ended';
  startedAtMs: number;
  endedAtMs?: number;
}

const REQUESTS = 'mentorRequests';
const PAIRS = 'mentorPairs';
const LOGS = 'mentorLogs';

function peopleOf(data: DocumentData) {
  return {
    menteeUid: String(data.menteeUid || ''),
    menteeNickname: String(data.menteeNickname || ''),
    mentorUid: String(data.mentorUid || ''),
    mentorNickname: String(data.mentorNickname || ''),
  };
}

async function addLog(type: MentorLogType, people: ReturnType<typeof peopleOf>) {
  await addDoc(collection(db, LOGS), {
    type,
    ...people,
    at: serverTimestamp(),
    atMs: Date.now(),
  });
}

export async function findUserByNickname(nickname: string): Promise<MentorPerson | null> {
  const trimmed = nickname.trim();
  if (!trimmed) return null;
  const snap = await getDocs(query(collection(db, 'users'), where('nickname', '==', trimmed)));
  if (snap.empty) return null;
  if (snap.size > 1) throw new Error('같은 닉네임의 회원이 여러 명입니다.');
  const item = snap.docs[0];
  return { uid: item.id, nickname: String(item.data().nickname || trimmed) };
}

async function pairsForMentee(menteeUid: string) {
  const snap = await getDocs(query(collection(db, PAIRS), where('menteeUid', '==', menteeUid)));
  return snap.docs;
}

async function activePairDoc(menteeUid: string) {
  const docs = await pairsForMentee(menteeUid);
  return docs.find((item) => item.data().status === 'active') || null;
}

async function requestsForMentee(menteeUid: string) {
  const snap = await getDocs(query(collection(db, REQUESTS), where('menteeUid', '==', menteeUid)));
  return snap.docs;
}

async function assertNotMutual(menteeUid: string, mentorUid: string) {
  if (!menteeUid || !mentorUid || menteeUid === mentorUid) {
    throw new Error('본인에게는 멘토를 요청할 수 없습니다.');
  }
  const reverse = await activePairDoc(mentorUid);
  if (reverse && reverse.data().mentorUid === menteeUid) {
    throw new Error('서로 멘토가 되는 관계는 만들 수 없습니다.');
  }
}

async function endPairDoc(pairId: string, data: DocumentData) {
  const endedAtMs = Date.now();
  await updateDoc(doc(db, PAIRS, pairId), {
    status: 'ended',
    endedAt: serverTimestamp(),
    endedAtMs,
  });
  await addLog('end', peopleOf(data));
}

async function closeOpenRequests(
  menteeUid: string,
  statuses: string[],
  logType: MentorLogType,
  exceptId?: string
) {
  const docs = await requestsForMentee(menteeUid);
  for (const item of docs) {
    if (exceptId && item.id === exceptId) continue;
    if (!statuses.includes(String(item.data().status))) continue;
    await updateDoc(item.ref, { status: 'cancelled', resolvedAt: serverTimestamp() });
    await addLog(logType, peopleOf(item.data()));
  }
}

export type MentorMonthTerms = {
  timesPerMonth: number;
  monthlyPrice: number;
  courtesy?: 'coffee' | 'free';
  topic?: string;
};

const MAX_MONTHLY_PRICE = 5_000_000;
export const MAX_MENTOR_TOPIC_LENGTH = 80;

export function normalizeMentorTopic(raw: unknown) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, ' ');
}

export function parseMentorMonthTerms(raw: unknown): MentorMonthTerms | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const timesPerMonth = Number(data.timesPerMonth);
  const monthlyPrice = Number(data.monthlyPrice);
  const courtesy = data.courtesy === 'coffee' || data.courtesy === 'free' ? data.courtesy : undefined;
  const topic = normalizeMentorTopic(data.topic);
  if (!Number.isInteger(timesPerMonth) || timesPerMonth < 1 || timesPerMonth > 30) return null;
  if (topic.length > MAX_MENTOR_TOPIC_LENGTH) return null;
  const topicField = topic ? { topic } : {};
  if (courtesy) return { timesPerMonth, monthlyPrice: 0, courtesy, ...topicField };
  if (!Number.isInteger(monthlyPrice) || monthlyPrice < 0 || monthlyPrice > MAX_MONTHLY_PRICE) return null;
  return { timesPerMonth, monthlyPrice, ...topicField };
}

function assertMentorMonthTerms(terms: MentorMonthTerms) {
  if (!parseMentorMonthTerms(terms)) {
    throw new Error('한 달 횟수는 1회부터 30회, 금액은 0원부터 500만 원까지 입력할 수 있습니다.');
  }
  const topic = normalizeMentorTopic(terms.topic);
  if (!topic) throw new Error('어떤 부분을 가르치고 배우는지 적어 주세요.');
  if (topic.length > MAX_MENTOR_TOPIC_LENGTH) {
    throw new Error(`소개는 ${MAX_MENTOR_TOPIC_LENGTH}자까지 적을 수 있습니다.`);
  }
}

export function formatMentorMonthTerms(terms: MentorMonthTerms) {
  const times = `월 ${terms.timesPerMonth}회`;
  if (terms.courtesy === 'coffee') return `${times} · 커피라도 사드릴게요`;
  if (terms.courtesy === 'free') return `${times} · 무료로 해줄게요`;
  const price = terms.monthlyPrice === 0 ? '무료' : `${terms.monthlyPrice.toLocaleString('ko-KR')}원`;
  return `${times} · 월 ${price}`;
}

export async function setMentorSeeking(uid: string, on: boolean, terms?: MentorMonthTerms) {
  if (on) {
    const active = await activePairDoc(uid);
    if (active) throw new Error('멘토가 있는 동안에는 멘토 찾기 목록에 올라갈 수 없습니다.');
    if (!terms) throw new Error('한 달 횟수와 한 달 금액을 입력해 주세요.');
    assertMentorMonthTerms(terms);
    await updateDoc(doc(db, 'users', uid), {
      mentorSeeking: true,
      mentorSeekTerms: { ...terms, topic: normalizeMentorTopic(terms.topic) },
    });
    return;
  }
  await updateDoc(doc(db, 'users', uid), { mentorSeeking: false });
  await closeOpenRequests(uid, ['pending'], 'request_cancel');
  await closeOpenRequests(uid, ['offered'], 'offer_cancel');
}

export async function setMentorOffering(uid: string, on: boolean, terms?: MentorMonthTerms) {
  if (on) {
    if (!terms) throw new Error('한 달 횟수와 한 달 금액을 입력해 주세요.');
    assertMentorMonthTerms(terms);
    await updateDoc(doc(db, 'users', uid), {
      mentorOffering: true,
      mentorOfferTerms: { ...terms, topic: normalizeMentorTopic(terms.topic) },
    });
    return;
  }
  await updateDoc(doc(db, 'users', uid), { mentorOffering: false });
  const snap = await getDocs(query(collection(db, REQUESTS), where('mentorUid', '==', uid)));
  for (const item of snap.docs) {
    if (item.data().status !== 'pending') continue;
    await updateDoc(item.ref, { status: 'cancelled', resolvedAt: serverTimestamp() });
    await addLog('request_cancel', peopleOf(item.data()));
  }
}

export async function requestMentor(mentee: MentorPerson, mentorNickname: string) {
  const mentor = await findUserByNickname(mentorNickname);
  if (!mentor) throw new Error('해당 닉네임의 회원을 찾지 못했습니다.');
  await assertNotMutual(mentee.uid, mentor.uid);
  const active = await activePairDoc(mentee.uid);
  if (active) throw new Error('이미 멘토가 있습니다. 관계를 끊은 뒤에 다시 요청할 수 있습니다.');
  const existing = await requestsForMentee(mentee.uid);
  if (existing.some((item) => item.data().status === 'accepted')) {
    throw new Error('너래 승인 대기 중입니다. 대기를 취소한 뒤 다른 사람에게 요청할 수 있습니다.');
  }
  for (const item of existing) {
    if (item.data().status !== 'pending') continue;
    await updateDoc(item.ref, { status: 'cancelled', resolvedAt: serverTimestamp() });
    await addLog('request_cancel', peopleOf(item.data()));
  }
  const people = {
    menteeUid: mentee.uid,
    menteeNickname: mentee.nickname,
    mentorUid: mentor.uid,
    mentorNickname: mentor.nickname,
  };
  await addDoc(collection(db, REQUESTS), {
    ...people,
    status: 'pending',
    createdAt: serverTimestamp(),
    createdAtMs: Date.now(),
  });
  await addLog('request', people);
}

/** 멘토를 찾는 멤버에게, 내가 그 사람의 멘토가 되겠다고 지원한다. */
export async function offerMentorship(mentor: MentorPerson, menteeNickname: string) {
  const mentee = await findUserByNickname(menteeNickname);
  if (!mentee) throw new Error('해당 닉네임의 회원을 찾지 못했습니다.');
  await assertNotMutual(mentee.uid, mentor.uid);
  const menteeSnap = await getDoc(doc(db, 'users', mentee.uid));
  if (menteeSnap.data()?.mentorSeeking !== true) {
    throw new Error('멘토를 찾는 중인 회원이 아닙니다.');
  }
  const active = await activePairDoc(mentee.uid);
  if (active) throw new Error('이미 멘토가 있는 회원입니다.');
  const mine = await getDocs(query(collection(db, REQUESTS), where('mentorUid', '==', mentor.uid)));
  if (mine.docs.some((item) => item.data().menteeUid === mentee.uid && item.data().status === 'offered')) {
    throw new Error('이미 멘토로 지원했습니다.');
  }
  const people = {
    menteeUid: mentee.uid,
    menteeNickname: mentee.nickname,
    mentorUid: mentor.uid,
    mentorNickname: mentor.nickname,
  };
  await addDoc(collection(db, REQUESTS), {
    ...people,
    status: 'offered',
    createdAt: serverTimestamp(),
    createdAtMs: Date.now(),
  });
  await addLog('mentor_offer', people);
}

export async function acceptMentorOffer(requestId: string, menteeUid: string) {
  const existing = await requestsForMentee(menteeUid);
  const item = existing.find((entry) => entry.id === requestId);
  if (!item || item.data().status !== 'offered') throw new Error('수락할 멘토지원이 없습니다.');
  if (existing.some((entry) => entry.data().status === 'accepted')) {
    throw new Error('너래 승인 대기 중입니다. 대기를 취소한 뒤 수락할 수 있습니다.');
  }
  const data = item.data();
  await assertNotMutual(menteeUid, String(data.mentorUid || ''));
  const active = await activePairDoc(menteeUid);
  if (active) throw new Error('이미 멘토가 있습니다.');
  await updateDoc(item.ref, { status: 'accepted', acceptedAt: serverTimestamp() });
  await addLog('offer_accept', peopleOf(data));
  await NotificationService.notifyNeraeOfMentorApproval({
    menteeNickname: String(data.menteeNickname || ''),
    mentorNickname: String(data.mentorNickname || ''),
    requestId,
  });
  await closeOpenRequests(menteeUid, ['offered'], 'offer_cancel', requestId);
  await closeOpenRequests(menteeUid, ['pending'], 'request_cancel', requestId);
}

export async function rejectMentorOffer(requestId: string, menteeUid: string) {
  const existing = await requestsForMentee(menteeUid);
  const item = existing.find((entry) => entry.id === requestId);
  if (!item || item.data().status !== 'offered') throw new Error('거절할 멘토지원이 없습니다.');
  await updateDoc(item.ref, { status: 'rejected_by_mentee', resolvedAt: serverTimestamp() });
  await addLog('offer_reject', peopleOf(item.data()));
}

export async function cancelMentorOffer(requestId: string, mentorUid: string) {
  const snap = await getDocs(query(collection(db, REQUESTS), where('mentorUid', '==', mentorUid)));
  const item = snap.docs.find((entry) => entry.id === requestId);
  if (!item || item.data().status !== 'offered') throw new Error('취소할 멘토지원이 없습니다.');
  await updateDoc(item.ref, { status: 'cancelled', resolvedAt: serverTimestamp() });
  await addLog('offer_cancel', peopleOf(item.data()));
}

export async function cancelMyMentorRequest(menteeUid: string) {
  const existing = await requestsForMentee(menteeUid);
  const open = existing.filter((item) => item.data().status === 'pending' || item.data().status === 'accepted');
  if (open.length === 0) throw new Error('취소할 요청이 없습니다.');
  for (const item of open) {
    await updateDoc(item.ref, { status: 'cancelled', resolvedAt: serverTimestamp() });
    await addLog('request_cancel', peopleOf(item.data()));
  }
}

export async function acceptMentorRequest(requestId: string, mentorUid: string) {
  const snap = await getDocs(query(collection(db, REQUESTS), where('mentorUid', '==', mentorUid)));
  const item = snap.docs.find((entry) => entry.id === requestId);
  if (!item || item.data().status !== 'pending') throw new Error('수락할 요청이 없습니다.');
  const data = item.data();
  await assertNotMutual(String(data.menteeUid), mentorUid);
  const active = await activePairDoc(String(data.menteeUid));
  if (active) throw new Error('이미 멘토가 확정된 회원의 요청입니다.');
  await updateDoc(item.ref, { status: 'accepted', acceptedAt: serverTimestamp() });
  await addLog('accept', peopleOf(data));
  await NotificationService.notifyNeraeOfMentorApproval({
    menteeNickname: String(data.menteeNickname || ''),
    mentorNickname: String(data.mentorNickname || ''),
    requestId,
  });
}

export async function rejectMentorRequest(requestId: string, mentorUid: string) {
  const snap = await getDocs(query(collection(db, REQUESTS), where('mentorUid', '==', mentorUid)));
  const item = snap.docs.find((entry) => entry.id === requestId);
  if (!item || item.data().status !== 'pending') throw new Error('거절할 요청이 없습니다.');
  await updateDoc(item.ref, { status: 'rejected_by_mentor', resolvedAt: serverTimestamp() });
  await addLog('reject', peopleOf(item.data()));
}

export async function withdrawMentorAcceptance(requestId: string, mentorUid: string) {
  const snap = await getDocs(query(collection(db, REQUESTS), where('mentorUid', '==', mentorUid)));
  const item = snap.docs.find((entry) => entry.id === requestId);
  if (!item || item.data().status !== 'accepted') throw new Error('철회할 수락이 없습니다.');
  await updateDoc(item.ref, { status: 'withdrawn', resolvedAt: serverTimestamp() });
  await addLog('accept_withdraw', peopleOf(item.data()));
}

async function confirmPair(people: ReturnType<typeof peopleOf>, source: 'request' | 'nerae_direct') {
  const current = await activePairDoc(people.menteeUid);
  if (current) await endPairDoc(current.id, current.data());
  const startedAtMs = Date.now();
  await addDoc(collection(db, PAIRS), {
    ...people,
    status: 'active',
    source,
    startedAt: serverTimestamp(),
    startedAtMs,
  });
  await updateDoc(doc(db, 'users', people.menteeUid), { mentorSeeking: false });
}

export async function approveMentorRequest(requestId: string) {
  const snap = await getDocs(collection(db, REQUESTS));
  const item = snap.docs.find((entry) => entry.id === requestId);
  if (!item || item.data().status !== 'accepted') throw new Error('승인할 수락 건이 없습니다.');
  const people = peopleOf(item.data());
  await assertNotMutual(people.menteeUid, people.mentorUid);
  await closeOpenRequests(people.menteeUid, ['pending', 'accepted'], 'request_cancel', requestId);
  await closeOpenRequests(people.menteeUid, ['offered'], 'offer_cancel', requestId);
  await confirmPair(people, 'request');
  await updateDoc(item.ref, { status: 'approved', resolvedAt: serverTimestamp() });
  await addLog('nerae_approve', people);
}

export async function rejectMentorRequestByNerae(requestId: string, reason: string) {
  const snap = await getDocs(collection(db, REQUESTS));
  const item = snap.docs.find((entry) => entry.id === requestId);
  if (!item || item.data().status !== 'accepted') throw new Error('반려할 수락 건이 없습니다.');
  const trimmed = reason.trim();
  await updateDoc(item.ref, {
    status: 'rejected_by_nerae',
    neraeRejectReason: trimmed,
    resolvedAt: serverTimestamp(),
  });
  await addLog('nerae_reject', peopleOf(item.data()));
}

export async function createPairByNerae(menteeNickname: string, mentorNickname: string) {
  const mentee = await findUserByNickname(menteeNickname);
  const mentor = await findUserByNickname(mentorNickname);
  if (!mentee || !mentor) throw new Error('멘티와 멘토 닉네임을 모두 확인해 주세요.');
  await assertNotMutual(mentee.uid, mentor.uid);
  const people = {
    menteeUid: mentee.uid,
    menteeNickname: mentee.nickname,
    mentorUid: mentor.uid,
    mentorNickname: mentor.nickname,
  };
  const current = await activePairDoc(mentee.uid);
  if (current && current.data().mentorUid === mentor.uid) {
    throw new Error('이미 그 멘토와 연결되어 있습니다.');
  }
  await closeOpenRequests(mentee.uid, ['pending', 'accepted'], 'request_cancel');
  await closeOpenRequests(mentee.uid, ['offered'], 'offer_cancel');
  await confirmPair(people, 'nerae_direct');
  await addLog('nerae_direct', people);
}

export async function endMentorPair(pairId: string) {
  const snap = await getDocs(collection(db, PAIRS));
  const item = snap.docs.find((entry) => entry.id === pairId);
  if (!item || item.data().status !== 'active') throw new Error('끊을 관계가 없습니다.');
  await endPairDoc(item.id, item.data());
}

export function pairFromDoc(id: string, data: DocumentData): MentorPairView {
  return {
    id,
    menteeUid: String(data.menteeUid || ''),
    menteeNickname: String(data.menteeNickname || ''),
    mentorUid: String(data.mentorUid || ''),
    mentorNickname: String(data.mentorNickname || ''),
    status: data.status === 'ended' ? 'ended' : 'active',
    startedAtMs: Number(data.startedAtMs || 0),
    endedAtMs: data.endedAtMs ? Number(data.endedAtMs) : undefined,
  };
}

export async function renameMentorNicknames(uid: string, nickname: string) {
  const next = nickname.trim();
  if (!uid || !next) return;
  const batches: Array<{ refPath: string; patch: Record<string, string> }> = [];
  const collect = async (name: string, uidField: 'menteeUid' | 'mentorUid', nickField: 'menteeNickname' | 'mentorNickname') => {
    const snap = await getDocs(query(collection(db, name), where(uidField, '==', uid)));
    snap.docs.forEach((item) => {
      if (item.data()[nickField] === next) return;
      batches.push({ refPath: item.ref.path, patch: { [nickField]: next } });
    });
  };
  for (const name of [REQUESTS, PAIRS, LOGS]) {
    await collect(name, 'menteeUid', 'menteeNickname');
    await collect(name, 'mentorUid', 'mentorNickname');
  }
  const CHUNK = 8;
  for (let i = 0; i < batches.length; i += CHUNK) {
    const batch = writeBatch(db);
    batches.slice(i, i + CHUNK).forEach((item) => {
      const [collectionName, id] = item.refPath.split('/');
      batch.update(doc(db, collectionName, id), item.patch);
    });
    await batch.commit();
  }
  await renameMentorActivityNicknames(uid, next);
}

export function formatMentorDate(ms?: number) {
  if (!ms) return '';
  return new Date(ms).toLocaleDateString('ko-KR');
}
