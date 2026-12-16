import React, { useState, useEffect, useMemo, useCallback } from 'react';
import ModalPortal from './ModalPortal';
import { useNavigate, useLocation } from 'react-router-dom';
import { 
  collection, 
  getDocs, 
  doc, 
  updateDoc, 
  deleteDoc,
  query,
  where,
  writeBatch,
  addDoc,
  setDoc,
  serverTimestamp,
  Timestamp,
  getDoc,
  deleteField,
  type DocumentReference
} from 'firebase/firestore';
import { 
  createUserWithEmailAndPassword,
  getAuth,
  sendPasswordResetEmail,
  signOut,
  signInWithEmailAndPassword
} from 'firebase/auth';
import { 
  Users, 
  Search,
  ArrowLeft,
  X,
  Download,
  UserPlus,
  Crown,
  Shield,
  CheckCircle,
  XCircle,
  User,
  History,
  Copy,
  Check,
  Eye,
  EyeOff,
  Snowflake,
  Mail,
  Sparkles
} from 'lucide-react';
import { db } from '../firebase';
import { functions } from '../firebase';
import { httpsCallable } from 'firebase/functions';
import { startOfWeek, endOfWeek } from 'date-fns';
import { migrateExistingMessages } from '../utils/chatService';
import { 
  formatDate,
  createdAtToDateInput,
  dateInputToCreatedAt,
  calculateActivityDays, 
  calculateStats, 
  exportToExcel,
  canPromote,
  getNextGrade,
  sortUsers,
  filterUsers,
  getUserStatus,
  createStatusDisplay,
  changeUserStatus,
  getSuspensionTimeLeft,
  logAdminAction,
  fetchAdminLogs,
  calculateLogStats,
  exportLogsToExcel,
  getDaysUntilPromotion,
  checkPromotionEligibility,
  getExpectedGrade,
  generateTemporaryPassword,
  copyToClipboard
} from './AdminUtils';
import { 
  LoadingSpinner, 
  StatCard, 
  UserCard, 
  EmptyState,
  RoleDisplay,
  LogItem,
  LogStatsCard,
  LogDetailModal,
  LogFilter
} from './AdminComponents';
import { 
  GRADE_SYSTEM, 
  ROLE_SYSTEM, 
  GRADE_ORDER,
  GRADES_FOR_ADMIN_SELECT,
  isStandaloneGrade, 
  GRADE_NAMES, 
  ROLE_OPTIONS,
  getLeaderRoleAssignmentError,
  getBulkLeaderRoleAssignmentError,
  findExistingLeader,
  USER_STATUS,
  USER_STATUS_LABELS,
  type AdminUser,
  type TabType,
  type UserStatus,
  type AdminLog,
  type AdminAction,
  type LogStats
} from './AdminTypes';
import AdminAppEffectsPanel from './AdminAppEffectsPanel';
import './AdminUserPanel.css';
import { FaUsers, FaUserShield, FaChartPie, FaFire } from "react-icons/fa";
import { subscribeAdminVerification } from '../utils/adminSessionVerify';
import type { VeryusUser } from '../utils/veryusUserStorage';
import { NotificationService } from '../utils/notificationService';
import { displayGradeEmoji, isCherryGrade, isStrawberryGrade, preservedStrawberryUpdate, showsStrawberryBesideGrade, userHasStrawberryGrade } from '../utils/strawberryGrade';
import { renameMentorNicknames } from '../utils/mentorMentorship';
import { collectApprovedSongsForNickname } from '../utils/approvedSongMemberCleanup';
import { saveApprovedSongDeletionAudit } from '../utils/approvedSongDeletionAudit';
import { markEmailRegistrationDeleted } from '../utils/emailRegistrationHistory';
import AdminEmailHistoryPanel from './AdminEmailHistoryPanel';
import AdminMinimeBoard from './AdminMinimeBoard';
import {
  fetchMemberPassRatesByNickname,
  formatMemberPassRate,
  type MemberPassRateStats,
} from '../utils/memberEvaluationPassRate';

const AdminPanel: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [currentUser, setCurrentUser] = useState<VeryusUser | null>(null);
  const isNerae = currentUser?.nickname?.trim() === '너래';
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabType>('users');
  const [passRateByNickname, setPassRateByNickname] = useState<Map<string, MemberPassRateStats>>(new Map());

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const tabParam = params.get('tab');
    if (tabParam === 'approvals' || tabParam === 'grades') {
      setActiveTab('grades');
    }
    if (tabParam === 'emails') {
      setActiveTab('emails');
    }
    if (tabParam === 'minime' && currentUser?.nickname?.trim() === '너래') {
      setActiveTab('minime');
    }
    const navState = location.state as { openAdminTab?: string } | null;
    if (navState?.openAdminTab === 'approvals') {
      setActiveTab('grades');
    }
    if (navState?.openAdminTab === 'emails') {
      setActiveTab('emails');
    }
  }, [location.search, location.state, currentUser]);

  useEffect(() => {
    if (currentUser && activeTab === 'minime' && !isNerae) {
      setActiveTab('users');
    }
  }, [currentUser, activeTab, isNerae]);

  const [searchTerm, setSearchTerm] = useState('');
  const [userListSort, setUserListSort] = useState<'newest' | 'name'>('newest');
  const USERS_PAGE_SIZE = 30;
  const [visibleUsersCount, setVisibleUsersCount] = useState(USERS_PAGE_SIZE);

  // 편집 상태
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [editingJoinDate, setEditingJoinDate] = useState('');
  const [detailJoinDate, setDetailJoinDate] = useState('');
  const [savingJoinDate, setSavingJoinDate] = useState(false);
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [selectedUserBuskingCount, setSelectedUserBuskingCount] = useState<number | null>(null);
  const [selectedUserBuskingLoading, setSelectedUserBuskingLoading] = useState(false);
  const [buskingLimitInput, setBuskingLimitInput] = useState<string>('');
  
  // 모달 상태
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [newUser, setNewUser] = useState({
    nickname: '',
    password: '',
    grade: GRADE_SYSTEM.CHERRY,
    role: ROLE_SYSTEM.MEMBER
  });
  const [showPassword, setShowPassword] = useState(false);
  
  
  const [isMigrating, setIsMigrating] = useState(false);
  const [migrationStatus, setMigrationStatus] = useState('');

  const [selectedUserUids, setSelectedUserUids] = useState<string[]>([]);

  // 벌크 액션 모달 상태
  const [showBulkGradeModal, setShowBulkGradeModal] = useState(false);
  const [showBulkRoleModal, setShowBulkRoleModal] = useState(false);
  const [showBulkStrawberryModal, setShowBulkStrawberryModal] = useState(false);
  const [bulkStrawberryScope, setBulkStrawberryScope] = useState<'missing' | 'selected'>('missing');
  const [strawberryGrantNotice, setStrawberryGrantNotice] = useState<string | null>(null);
  const [bulkActionLoading, setBulkActionLoading] = useState(false);
  const [bulkActionResult, setBulkActionResult] = useState<{ success: number; failed: number; errors: string[] } | null>(null);

  // 벌크 액션 설정
  const [bulkGrade, setBulkGrade] = useState(GRADE_SYSTEM.CHERRY);
  const [bulkRole, setBulkRole] = useState<(typeof ROLE_OPTIONS)[number]>(ROLE_SYSTEM.MEMBER);

  // 상태 변경 모달
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [statusChangeUser, setStatusChangeUser] = useState<AdminUser | null>(null);
  const [newStatus, setNewStatus] = useState<UserStatus>(USER_STATUS.ACTIVE);
  const [suspensionDays, setSuspensionDays] = useState(1);
  const [suspensionReason, setSuspensionReason] = useState('');

  // 로그 관련 상태
  const [logs, setLogs] = useState<AdminLog[]>([]);
  const [filteredLogs, setFilteredLogs] = useState<AdminLog[]>([]);
  const [logStats, setLogStats] = useState<LogStats | null>(null);
  const [logLoading, setLogLoading] = useState(false);
  const [selectedLog, setSelectedLog] = useState<AdminLog | null>(null);
  const [logFilters, setLogFilters] = useState({
    search: '',
    action: 'all',
    dateRange: null as { start: Date; end: Date } | null
  });

  const [passwordResetLoadingUid, setPasswordResetLoadingUid] = useState<string | null>(null);
  const [passwordResetAction, setPasswordResetAction] = useState<'set' | 'email' | null>(null);
  const [passwordResetMessage, setPasswordResetMessage] = useState<string>('');
  const [passwordResetTone, setPasswordResetTone] = useState<'ok' | 'error' | ''>('');
  const [resetPasswordDraft, setResetPasswordDraft] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [deleteConfirmUser, setDeleteConfirmUser] = useState<AdminUser | null>(null);
  const [deletingUserUid, setDeletingUserUid] = useState<string | null>(null);

  // 사용자 목록 가져오기 (useCallback으로 최적화) - useEffect보다 먼저 정의
  const fetchUsers = useCallback(async (options?: { silent?: boolean }) => {
    const silent = options?.silent === true;
    try {
      if (!silent) setLoading(true);
      // orderBy('createdAt')만 쓰면 createdAt 필드가 없는 문서는 쿼리 결과에서 제외됨.
      // 회원가입 이메일 중복(where email ==)은 그 문서를 찾으므로 관리자 목록과 불일치가 날 수 있음.
      const snapshot = await getDocs(collection(db, 'users'));
      
      const usersData = snapshot.docs.map((docSnap) => ({
        ...docSnap.data(),
        uid: docSnap.id,
      })) as AdminUser[];
      
      setUsers(usersData);
    } catch (error) {
      console.error('사용자 목록 가져오기 실패:', error);
      alert('사용자 목록을 가져오는데 실패했습니다.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const fetchPassRates = useCallback(async (memberNicknames?: string[]) => {
    try {
      const allowed =
        memberNicknames && memberNicknames.length > 0
          ? new Set(memberNicknames.map((n) => n.trim()).filter(Boolean))
          : null;
      const rates = await fetchMemberPassRatesByNickname(allowed);
      setPassRateByNickname(rates);
    } catch (error) {
      console.error('멤버 합격률 집계 실패:', error);
    }
  }, []);

  const filteredUsers = useMemo(() => {
    if (!users || users.length === 0) return [];

    let filtered = filterUsers(users, {
      search: searchTerm
    });

    filtered =
      userListSort === 'name'
        ? sortUsers(filtered, 'nickname', 'asc')
        : sortUsers(filtered, 'createdAt', 'desc');

    return filtered;
  }, [users, searchTerm, userListSort]);

  const visibleFilteredUsers = useMemo(
    () => filteredUsers.slice(0, visibleUsersCount),
    [filteredUsers, visibleUsersCount]
  );

  useEffect(() => {
    setVisibleUsersCount(USERS_PAGE_SIZE);
  }, [searchTerm, userListSort]);

  const pendingGradeRequests = useMemo(
    () =>
      users.filter(
        (u) =>
          Boolean(u.pendingGrade?.trim()) ||
          Boolean(u.pendingCreatedAt) ||
          Boolean(u.pendingStrawberryGrade)
      ),
    [users]
  );
  const selectedUserUidSet = useMemo(() => new Set(selectedUserUids), [selectedUserUids]);
  const selectedUsersForBulkExport = useMemo(
    () => users.filter((user) => selectedUserUidSet.has(user.uid)),
    [users, selectedUserUidSet]
  );

  const adminLogName = (u: VeryusUser) => u.nickname?.trim() || '관리자';

  // Auth + Firestore users 문서로 권한 재확인 (라우트 통과 후에도 역할 변경·조작 방지)
  useEffect(() => {
    let cancelled = false;
    const unsub = subscribeAdminVerification(
      ({ ok, user: verifiedUser, authUser, verificationFailed }) => {
        if (cancelled) return;

        if (!authUser) {
          setLoading(false);
          navigate('/login');
          return;
        }

        if (!ok) {
          if (verificationFailed) {
            alert('권한을 확인할 수 없습니다. 네트워크 상태를 확인한 뒤 다시 시도해 주세요.');
          } else {
            alert('관리자 권한이 필요합니다.');
          }
          setLoading(false);
          navigate('/');
          return;
        }

        if (verifiedUser) {
          setCurrentUser(verifiedUser);
        }

        fetchUsers().catch(error => {
          console.error('사용자 목록 가져오기 실패:', error);
          setLoading(false);
        });
      }
    );
    return () => {
      cancelled = true;
      unsub();
    };
  }, [navigate, fetchUsers]);

  useEffect(() => {
    setDetailJoinDate(selectedUser ? createdAtToDateInput(selectedUser.createdAt) : '');
    setResetPasswordDraft('');
    setShowResetPassword(false);
    setPasswordResetMessage('');
    setPasswordResetTone('');
  }, [selectedUser?.uid]);

  // 현재 회원 닉네임 기준으로 합격률 집계 (users 로드 후)
  useEffect(() => {
    if (users.length === 0) return;
    const nicknames = users
      .map((u) => String(u.nickname || '').trim())
      .filter(Boolean);
    void fetchPassRates(nicknames);
  }, [users, fetchPassRates]);

  // 선택된 사용자 버스킹심사곡 업로드 횟수 및 제한 로드
  useEffect(() => {
    const loadSelectedUserBuskingCount = async () => {
      if (!selectedUser) {
        setSelectedUserBuskingCount(null);
        setBuskingLimitInput('');
        return;
      }

      setSelectedUserBuskingLoading(true);
      try {
        const now = new Date();
        const weekStart = startOfWeek(now, { weekStartsOn: 1 });
        const weekEnd = endOfWeek(now, { weekStartsOn: 1 });

        const q = query(
          collection(db, 'posts'),
          where('type', '==', 'evaluation'),
          where('writerUid', '==', selectedUser.uid)
        );

        const snapshot = await getDocs(q);
        const buskingCategoryValues = ['busking', '버스킹심사곡'];
        const thisWeekPosts = snapshot.docs.filter(docSnapshot => {
          const data = docSnapshot.data();
          if (!data.createdAt) return false;
          if (!buskingCategoryValues.includes(data.category)) return false;
          const createdDate = data.createdAt.toDate ? data.createdAt.toDate() : new Date(data.createdAt);
          return createdDate >= weekStart && createdDate <= weekEnd;
        });

        setSelectedUserBuskingCount(thisWeekPosts.length);
        setBuskingLimitInput(
          selectedUser.evaluationBuskingWeeklyLimit !== undefined
            ? String(selectedUser.evaluationBuskingWeeklyLimit)
            : ''
        );
      } catch (error) {
        console.error('버스킹 업로드 횟수 조회 실패:', error);
        setSelectedUserBuskingCount(null);
      } finally {
        setSelectedUserBuskingLoading(false);
      }
    };

    loadSelectedUserBuskingCount();
  }, [selectedUser]);

  // 통계 계산 최적화 (기본값 포함)
  const userStats = useMemo(() => {
    if (!users || users.length === 0) {
      return {
        totalUsers: 0,
        adminCount: 0,
        activeUsers: 0,
        recentJoins: 0,
        averageGrade: '',
        gradeDistribution: {} as Record<string, number>,
        roleDistribution: {} as Record<string, number>,
        inactiveUsers: 0,
        topContributors: [],
        recentActivity: []
      };
    }
    return calculateStats(users);
  }, [users]);

  // 닉네임 변경 시 게시글·댓글의 writerNickname을 맞춘다.
  // 작성자 uid로 찾고, uid가 없는 예전 글은 기존 닉네임으로 한 번 더 찾는다.
  const updateUserNicknameInPosts = async (uid: string, oldNickname: string, newNickname: string) => {
    const refs = new Map<string, DocumentReference>();
    const collect = async (
      collectionName: 'posts' | 'comments',
      field: 'writerUid' | 'writerNickname',
      value: string
    ) => {
      const trimmed = value.trim();
      if (!trimmed) return;
      const snapshot = await getDocs(query(collection(db, collectionName), where(field, '==', trimmed)));
      snapshot.docs.forEach((item) => refs.set(item.ref.path, item.ref));
    };

    await collect('posts', 'writerUid', uid);
    await collect('comments', 'writerUid', uid);
    await collect('posts', 'writerNickname', oldNickname);
    await collect('comments', 'writerNickname', oldNickname);

    const list = [...refs.values()];
    const CHUNK = 400;
    for (let i = 0; i < list.length; i += CHUNK) {
      const batch = writeBatch(db);
      list.slice(i, i + CHUNK).forEach((ref) => batch.update(ref, { writerNickname: newNickname }));
      await batch.commit();
    }
    return list.length;
  };

  const syncUserGradeInDocuments = async (targetUid: string, grade: string) => {
    const CHUNK = 450;
    const commitRefs = async (refs: DocumentReference[]) => {
      for (let i = 0; i < refs.length; i += CHUNK) {
        const batch = writeBatch(db);
        refs.slice(i, i + CHUNK).forEach((ref) => batch.update(ref, { writerGrade: grade }));
        await batch.commit();
      }
    };

    const postsSnapshot = await getDocs(
      query(collection(db, 'posts'), where('writerUid', '==', targetUid))
    );
    const commentsSnapshot = await getDocs(
      query(collection(db, 'comments'), where('writerUid', '==', targetUid))
    );
    await commitRefs(postsSnapshot.docs.map((d) => d.ref));
    await commitRefs(commentsSnapshot.docs.map((d) => d.ref));
  };

  const existingLeader = useMemo(
    () => findExistingLeader(users),
    [users]
  );

  // 사용자 업데이트 (로그 포함)
  const handleUpdateUser = async (user: AdminUser) => {
    if (!editingUser || !currentUser) return;

    const leaderError = getLeaderRoleAssignmentError(editingUser.role, user.uid, users);
    if (leaderError) {
      alert(leaderError);
      return;
    }
    
    try {
      const userRef = doc(db, 'users', user.uid);
      
      let nextGrade = editingUser.grade || '';
      let nextHasStrawberry = Boolean(editingUser.hasStrawberryGrade);
      if (!nextHasStrawberry && isStrawberryGrade(nextGrade)) {
        nextGrade = GRADE_SYSTEM.CHERRY;
      }
      if (isCherryGrade(nextGrade) && nextHasStrawberry) {
        nextGrade = GRADE_SYSTEM.STRAWBERRY;
        nextHasStrawberry = true;
      } else if (isCherryGrade(nextGrade)) {
        nextHasStrawberry = false;
      }

      // 변경 사항 추적
      const changes: Record<string, { before: any; after: any }> = {};
      if (editingUser.nickname !== user.nickname) {
        changes.nickname = { before: user.nickname, after: editingUser.nickname };
      }
      if (editingUser.role !== user.role) {
        changes.role = { before: user.role, after: editingUser.role };
      }
      if (nextGrade !== user.grade) {
        changes.grade = { before: user.grade, after: nextGrade };
      }
      if (Boolean(editingUser.isRegularMember) !== Boolean(user.isRegularMember)) {
        changes.isRegularMember = {
          before: Boolean(user.isRegularMember),
          after: Boolean(editingUser.isRegularMember)
        };
      }
      if (nextHasStrawberry !== userHasStrawberryGrade(user)) {
        changes['딸기 등급'] = {
          before: userHasStrawberryGrade(user),
          after: nextHasStrawberry
        };
      }
      const beforeJoinDate = createdAtToDateInput(user.createdAt);
      const nextCreatedAt = editingJoinDate ? dateInputToCreatedAt(editingJoinDate) : null;
      if (editingJoinDate !== beforeJoinDate) {
        if (!nextCreatedAt) {
          alert('가입일을 입력해 주세요.');
          return;
        }
        changes['가입일'] = { before: formatDate(user.createdAt), after: formatDate(nextCreatedAt) };
      }

      const userPatch: {
        nickname: string;
        role: string;
        grade: string;
        createdAt?: Timestamp;
        pendingGrade?: ReturnType<typeof deleteField>;
        pendingGradeRequestedAt?: ReturnType<typeof deleteField>;
        pendingCreatedAt?: ReturnType<typeof deleteField>;
        pendingCreatedAtRequestedAt?: ReturnType<typeof deleteField>;
        isRegularMember?: boolean | ReturnType<typeof deleteField>;
        hasStrawberryGrade?: boolean;
      } = {
        nickname: editingUser.nickname,
        role: editingUser.role,
        grade: nextGrade,
        hasStrawberryGrade: nextHasStrawberry
      };
      if (nextCreatedAt && editingJoinDate !== beforeJoinDate) {
        userPatch.createdAt = nextCreatedAt;
        userPatch.pendingCreatedAt = deleteField();
        userPatch.pendingCreatedAtRequestedAt = deleteField();
      }
      if (changes.grade) {
        userPatch.pendingGrade = deleteField();
        userPatch.pendingGradeRequestedAt = deleteField();
      }
      if (changes.isRegularMember) {
        userPatch.isRegularMember = editingUser.isRegularMember ? true : deleteField();
      }

      await updateDoc(userRef, userPatch);
      
      let nicknameSyncNote = '';
      if (changes.nickname) {
        try {
          const renamed = await updateUserNicknameInPosts(user.uid, user.nickname, editingUser.nickname);
          nicknameSyncNote = ` 게시글·댓글 ${renamed}건의 닉네임을 바꿨습니다.`;
        } catch (error) {
          console.error('게시물 닉네임 업데이트 실패:', error);
          nicknameSyncNote = ' 회원 닉네임은 바뀌었지만 게시글 반영에 실패했습니다. 같은 닉네임으로 한 번 더 저장해 주세요.';
        }
        try {
          await renameMentorNicknames(user.uid, editingUser.nickname);
        } catch (error) {
          console.error('멘토 기록 닉네임 업데이트 실패:', error);
          nicknameSyncNote += ' 멘토 기록 반영에 실패했습니다.';
        }
      }
      if (changes.grade) {
        await syncUserGradeInDocuments(user.uid, nextGrade);
      }
      
      // 로그 기록
      const changeDetails = Object.entries(changes)
        .map(([field, change]) => `${field}: ${change.before} → ${change.after}`)
        .join(', ');
      
      await logAdminAction(
        currentUser.uid,
        adminLogName(currentUser),
        'user_update',
        `${user.nickname}님의 정보를 수정했습니다. (${changeDetails})`,
        user.uid,
        user.nickname,
        { nickname: user.nickname, role: user.role, grade: user.grade },
        { nickname: editingUser.nickname, role: editingUser.role, grade: nextGrade }
      );
      
      await fetchUsers();
      setEditingUser(null);
      setEditingJoinDate('');
      alert(`사용자 정보가 성공적으로 업데이트되었습니다.${nicknameSyncNote}`);
    } catch (error) {
      console.error('사용자 업데이트 실패:', error);
      alert('사용자 정보 업데이트에 실패했습니다.');
    }
  };

  // 버스킹심사곡 주간 업로드 제한 저장
  const handleSaveBuskingLimit = async () => {
    if (!selectedUser || !currentUser) return;

    const trimmed = buskingLimitInput.trim();
    let updateData: Record<string, any> = {};

    if (trimmed === '') {
      updateData.evaluationBuskingWeeklyLimit = deleteField();
    } else {
      const value = Number(trimmed);
      if (!Number.isFinite(value) || value < 0 || !Number.isInteger(value)) {
        alert('업로드 제한은 0 이상의 정수로 입력해주세요.');
        return;
      }
      updateData.evaluationBuskingWeeklyLimit = value;
    }

    try {
      const userRef = doc(db, 'users', selectedUser.uid);
      await updateDoc(userRef, updateData);

      const newLimitValue = trimmed === '' ? undefined : Number(trimmed);
      setSelectedUser(prev => prev ? { ...prev, evaluationBuskingWeeklyLimit: newLimitValue } : prev);
      setUsers(prev => prev.map(user => (
        user.uid === selectedUser.uid
          ? { ...user, evaluationBuskingWeeklyLimit: newLimitValue }
          : user
      )));

      await logAdminAction(
        currentUser.uid,
        adminLogName(currentUser),
        'user_update',
        `${selectedUser.nickname}님의 버스킹 주간 업로드 제한을 ${newLimitValue ?? '기본값(2)'}으로 설정했습니다.`,
        selectedUser.uid,
        selectedUser.nickname,
        { evaluationBuskingWeeklyLimit: selectedUser.evaluationBuskingWeeklyLimit ?? 2 },
        { evaluationBuskingWeeklyLimit: newLimitValue ?? 2 }
      );

      alert('업로드 제한 설정이 저장되었습니다.');
    } catch (error) {
      console.error('버스킹 업로드 제한 저장 실패:', error);
      alert('업로드 제한 저장 중 오류가 발생했습니다.');
    }
  };

  const handleSaveDetailJoinDate = async () => {
    if (!selectedUser || !currentUser || savingJoinDate) return;
    const beforeJoinDate = createdAtToDateInput(selectedUser.createdAt);
    if (detailJoinDate === beforeJoinDate) {
      alert('변경된 가입일이 없습니다.');
      return;
    }
    const nextCreatedAt = dateInputToCreatedAt(detailJoinDate);
    if (!nextCreatedAt) {
      alert('가입일을 입력해 주세요.');
      return;
    }

    setSavingJoinDate(true);
    try {
      await updateDoc(doc(db, 'users', selectedUser.uid), {
        createdAt: nextCreatedAt,
        pendingCreatedAt: deleteField(),
        pendingCreatedAtRequestedAt: deleteField(),
      });
      await logAdminAction(
        currentUser.uid,
        adminLogName(currentUser),
        'user_update',
        `${selectedUser.nickname}님의 가입일을 ${formatDate(selectedUser.createdAt)}에서 ${formatDate(nextCreatedAt)}로 바꿨습니다.`,
        selectedUser.uid,
        selectedUser.nickname,
        { createdAt: selectedUser.createdAt },
        { createdAt: nextCreatedAt }
      );
      const patched: AdminUser = {
        ...selectedUser,
        createdAt: nextCreatedAt,
        pendingCreatedAt: undefined,
        pendingCreatedAtRequestedAt: undefined,
      };
      setSelectedUser(patched);
      setUsers((prev) => prev.map((user) => (user.uid === patched.uid ? { ...user, ...patched } : user)));
      setDetailJoinDate(createdAtToDateInput(nextCreatedAt));
      alert('가입일을 수정했습니다.');
    } catch (error) {
      console.error('가입일 수정 실패:', error);
      alert('가입일 수정 중 오류가 발생했습니다.');
    } finally {
      setSavingJoinDate(false);
    }
  };

  const deleteFirestoreRefsInChunks = async (refs: DocumentReference[]) => {
    const CHUNK = 450;
    const unique = Array.from(new Map(refs.map((r) => [r.path, r])).values());
    for (let i = 0; i < unique.length; i += CHUNK) {
      const batch = writeBatch(db);
      unique.slice(i, i + CHUNK).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }
  };

  const dedupeDocsByRef = <T extends { ref: DocumentReference }>(docs: T[]): T[] =>
    Array.from(new Map(docs.map((docSnap) => [docSnap.ref.path, docSnap])).values());

  // 사용자 삭제 (로그 및 관련 데이터 정리 포함)
  const requestDeleteUser = (user: AdminUser) => {
    if (deletingUserUid) return;
    setDeleteConfirmUser(user);
  };

  const executeDeleteUser = async (user: AdminUser) => {
    if (!currentUser) {
      alert('관리자 세션을 확인할 수 없습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.');
      return;
    }

    setDeleteConfirmUser(null);
    setDeletingUserUid(user.uid);

    try {
      const refsToDelete: DocumentReference[] = [];

      const [postsByUid, postsByNick, commentsByUid, commentsByNick, approvedSongsToRemove] = await Promise.all([
        getDocs(query(collection(db, 'posts'), where('writerUid', '==', user.uid))),
        user.nickname
          ? getDocs(query(collection(db, 'posts'), where('writerNickname', '==', user.nickname)))
          : Promise.resolve({ docs: [] as { ref: DocumentReference; id: string; data: () => Record<string, unknown> }[] }),
        getDocs(query(collection(db, 'comments'), where('writerUid', '==', user.uid))),
        user.nickname
          ? getDocs(query(collection(db, 'comments'), where('writerNickname', '==', user.nickname)))
          : Promise.resolve({ docs: [] as { ref: DocumentReference; id: string; data: () => Record<string, unknown> }[] }),
        user.nickname
          ? collectApprovedSongsForNickname(user.nickname)
          : Promise.resolve([]),
      ]);

      const postDocs = dedupeDocsByRef([...postsByUid.docs, ...postsByNick.docs]);
      const commentDocs = dedupeDocsByRef([...commentsByUid.docs, ...commentsByNick.docs]);

      const deletedPosts = postDocs.map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          title: String(data.title || data.titleNoSpace || '(제목 없음)'),
        };
      });

      const deletedComments = commentDocs.map((docSnap) => {
        const data = docSnap.data();
        const preview = String(data.content || data.text || '').trim().slice(0, 120);
        return {
          id: docSnap.id,
          preview: preview || '(내용 없음)',
        };
      });

      const deletedApprovedSongs = approvedSongsToRemove.map((song) => ({
        id: song.id,
        title: song.title,
        members: song.members,
      }));

      refsToDelete.push(
        ...postDocs.map((d) => d.ref),
        ...commentDocs.map((d) => d.ref),
        ...approvedSongsToRemove.map((song) => song.ref)
      );

      if (refsToDelete.length > 0) {
        await deleteFirestoreRefsInChunks(refsToDelete);
      }

      await deleteDoc(doc(db, 'users', user.uid));

      const postDeleteWarnings: string[] = [];

      if (user.email) {
        try {
          await markEmailRegistrationDeleted(
            user.email,
            user.uid,
            adminLogName(currentUser)
          );
        } catch (emailHistoryError) {
          console.error('이메일 재가입 이력 갱신 실패:', emailHistoryError);
          postDeleteWarnings.push('이메일 재가입 이력 갱신');
        }
      }

      try {
        const deleteUserAuth = httpsCallable<{ uid: string }, { ok: boolean; alreadyDeleted?: boolean }>(
          functions,
          'deleteUserAuthAccount'
        );
        await deleteUserAuth({ uid: user.uid });
      } catch (authDeleteError) {
        console.error('Firebase Auth 사용자 삭제 실패:', authDeleteError);
        postDeleteWarnings.push('로그인 계정(Firebase Auth) 삭제');
      }

      if (deletedApprovedSongs.length > 0) {
        try {
          await saveApprovedSongDeletionAudit({
            deletedMemberUid: user.uid,
            deletedMemberNickname: user.nickname,
            deletedByUid: currentUser.uid,
            deletedByNickname: adminLogName(currentUser),
            approvedSongs: deletedApprovedSongs,
          });
        } catch (auditError) {
          console.error('합격곡 삭제 감사 로그 저장 실패:', auditError);
          postDeleteWarnings.push('합격곡 삭제 감사 로그');
        }
      }

      // 로그 기록
      await logAdminAction(
        currentUser.uid,
        adminLogName(currentUser),
        'user_delete',
        `${user.nickname}님의 계정을 삭제했습니다. (게시물 ${deletedPosts.length}·댓글 ${deletedComments.length}·합격곡 ${deletedApprovedSongs.length})`,
        user.uid,
        user.nickname,
        undefined,
        {
          posts: deletedPosts.length,
          comments: deletedComments.length,
          approvedSongs: deletedApprovedSongs.length,
        }
      );

      // 서버 동기화 전에 로컬 목록을 먼저 갱신해 삭제 결과를 즉시 반영한다.
      setUsers((prev) => prev.filter((u) => u.uid !== user.uid));
      setSelectedUserUids((prev) => prev.filter((uid) => uid !== user.uid));
      setSelectedUser((prev) => (prev?.uid === user.uid ? null : prev));
      setVisibleUsersCount((prev) => Math.max(USERS_PAGE_SIZE, prev - 1));

      // 백그라운드 재조회로 최종 상태를 동기화한다.
      void fetchUsers({ silent: true });

      let successMessage =
        `사용자가 성공적으로 삭제되었습니다.\n\n` +
        `게시물 ${deletedPosts.length}개 · 댓글 ${deletedComments.length}개 · 합격곡 ${deletedApprovedSongs.length}개`;
      if (postDeleteWarnings.length > 0) {
        successMessage +=
          `\n\n다음 후처리에 실패했지만 회원 데이터는 삭제되었습니다.\n` +
          `· ${postDeleteWarnings.join('\n· ')}`;
        if (postDeleteWarnings.includes('로그인 계정(Firebase Auth) 삭제')) {
          successMessage +=
            '\n동일 이메일로 재가입이 불가할 수 있습니다. Functions 배포 상태를 확인하거나 다시 시도해 주세요.';
        }
      }
      alert(successMessage);
    } catch (error) {
      console.error('사용자 삭제 실패:', error);
      const userSnap = await getDoc(doc(db, 'users', user.uid));
      if (!userSnap.exists()) {
        setUsers((prev) => prev.filter((u) => u.uid !== user.uid));
        setSelectedUserUids((prev) => prev.filter((uid) => uid !== user.uid));
        setSelectedUser((prev) => (prev?.uid === user.uid ? null : prev));
        setVisibleUsersCount((prev) => Math.max(USERS_PAGE_SIZE, prev - 1));
        void fetchUsers({ silent: true });
        alert('사용자 데이터는 삭제되었습니다. 일부 후처리가 완료되지 않았을 수 있습니다.');
        return;
      }
      alert('사용자 삭제에 실패했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setDeletingUserUid(null);
    }
  };

  const reportPasswordReset = (message: string, tone: 'ok' | 'error') => {
    setPasswordResetMessage(message);
    setPasswordResetTone(tone);
  };

  const passwordResetErrorMessage = (error: unknown): string => {
    const err = error as { code?: string; message?: string };
    const code = err.code || '';
    const message = String(err.message || '').replace(/^Firebase:\s*/i, '').trim();

    if (code === 'functions/not-found' && !message.includes('찾을 수 없습니다')) {
      return '비밀번호 초기화 기능이 서버에 배포되지 않았습니다. Functions 배포 후 다시 시도해 주세요.';
    }
    if (code === 'functions/unauthenticated') return '로그인이 필요합니다. 다시 로그인한 뒤 시도해 주세요.';
    if (code === 'functions/permission-denied') return '관리자 권한이 필요합니다.';
    if (
      code === 'functions/invalid-argument' ||
      code === 'functions/failed-precondition' ||
      code === 'functions/not-found'
    ) {
      return message || '비밀번호 초기화에 실패했습니다.';
    }
    if (code === 'auth/invalid-email') return '이메일 형식이 올바르지 않아 발송에 실패했습니다.';
    if (code === 'auth/too-many-requests' || code === 'functions/resource-exhausted') {
      return '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.';
    }
    return message && message !== 'internal' ? message : '비밀번호 초기화에 실패했습니다.';
  };

  const isDeliverableResetEmail = (email?: string) => {
    const value = (email || '').trim().toLowerCase();
    return value.includes('@') && !value.endsWith('@veryus.internal');
  };

  // 관리자가 새 비밀번호를 지정해 바로 바꿉니다. (내부 이메일은 재설정 메일을 받을 수 없음)
  const handleSetUserPassword = async (targetUser: AdminUser) => {
    if (!currentUser) return;
    if (targetUser.uid === currentUser.uid) {
      reportPasswordReset('본인 비밀번호는 설정 화면에서 변경해 주세요.', 'error');
      return;
    }

    const nextPassword = resetPasswordDraft;
    if (nextPassword.length < 6) {
      reportPasswordReset('비밀번호는 최소 6자 이상이어야 합니다.', 'error');
      return;
    }
    if (nextPassword.length > 128) {
      reportPasswordReset('비밀번호는 128자 이하여야 합니다.', 'error');
      return;
    }

    const confirmed = window.confirm(
      `${targetUser.nickname}님의 비밀번호를 입력한 값으로 바꾸시겠습니까?\n기존 비밀번호로는 더 이상 로그인할 수 없습니다.`
    );
    if (!confirmed) return;

    try {
      setPasswordResetLoadingUid(targetUser.uid);
      setPasswordResetAction('set');
      setPasswordResetMessage('');
      setPasswordResetTone('');

      const resetPassword = httpsCallable<{ uid: string; password: string }, { ok: boolean }>(
        functions,
        'resetUserPassword'
      );
      await resetPassword({ uid: targetUser.uid, password: nextPassword });

      await logAdminAction(
        currentUser.uid,
        adminLogName(currentUser),
        'user_update',
        `${targetUser.nickname}님의 비밀번호를 초기화했습니다.`,
        targetUser.uid,
        targetUser.nickname
      );

      reportPasswordReset(
        `${targetUser.nickname}님의 비밀번호를 변경했습니다. 위에 보이는 비밀번호를 회원에게 전달해 주세요.`,
        'ok'
      );
    } catch (error: unknown) {
      console.error('관리자 비밀번호 초기화 실패:', error);
      reportPasswordReset(passwordResetErrorMessage(error), 'error');
    } finally {
      setPasswordResetLoadingUid(null);
      setPasswordResetAction(null);
    }
  };

  // 실제 이메일이 있는 회원에게 비밀번호 초기화 메일 발송
  const handleAdminPasswordReset = async (targetUser: AdminUser) => {
    if (!currentUser) return;
    if (!isDeliverableResetEmail(targetUser.email)) {
      reportPasswordReset('이 계정은 재설정 메일을 받을 수 없습니다. 새 비밀번호를 직접 지정해 주세요.', 'error');
      return;
    }

    try {
      setPasswordResetLoadingUid(targetUser.uid);
      setPasswordResetAction('email');
      setPasswordResetMessage('');
      setPasswordResetTone('');
      const auth = getAuth();
      await sendPasswordResetEmail(auth, targetUser.email, {
        url: `${window.location.origin}/login`,
        handleCodeInApp: true
      });

      await logAdminAction(
        currentUser.uid,
        adminLogName(currentUser),
        'user_update',
        `${targetUser.nickname}님 비밀번호 초기화 메일을 발송했습니다.`,
        targetUser.uid,
        targetUser.nickname
      );

      reportPasswordReset(`초기화 메일 발송 완료: ${targetUser.email}`, 'ok');
    } catch (error: unknown) {
      console.error('관리자 비밀번호 초기화 메일 발송 실패:', error);
      reportPasswordReset(passwordResetErrorMessage(error), 'error');
    } finally {
      setPasswordResetLoadingUid(null);
      setPasswordResetAction(null);
    }
  };

  // 새 사용자 추가 (닉네임 + 비밀번호만)
  const handleAddUser = async () => {
    if (!newUser.nickname || !newUser.password) {
      alert('닉네임과 비밀번호를 입력해주세요.');
      return;
    }

    // 비밀번호 검증 (최소 6자)
    if (newUser.password.length < 6) {
      alert('비밀번호는 최소 6자 이상이어야 합니다.');
      return;
    }

    // 닉네임 중복 확인
    try {
      const nicknameQuery = query(
        collection(db, 'users'),
        where('nickname', '==', newUser.nickname.trim())
      );
      const nicknameSnapshot = await getDocs(nicknameQuery);
      
      if (!nicknameSnapshot.empty) {
        alert('이미 사용 중인 닉네임입니다.');
        return;
      }

      const leaderError = getLeaderRoleAssignmentError(newUser.role, '', users);
      if (leaderError) {
        alert(leaderError);
        return;
      }

      const auth = getAuth();
      
      // 현재 관리자 정보 저장 (자동 로그인 방지용)
      const currentAdminInfo = currentUser
        ? {
            uid: currentUser.uid,
            email: currentUser.email,
            nickname: adminLogName(currentUser),
            role: currentUser.role,
            grade: currentUser.grade,
            profileImageUrl: currentUser.profileImageUrl
          }
        : null;
      
      // 닉네임 기반 내부 이메일 생성
      const sanitizedNickname = newUser.nickname
        .toLowerCase()
        .replace(/[^a-z0-9가-힣]/g, '')
        .replace(/\s+/g, '');
      
      // 고유성을 위해 타임스탬프 추가
      const timestamp = Date.now();
      const internalEmail = `${sanitizedNickname}${timestamp}@veryus.internal`;
      
      console.log('회원 추가 - 생성된 이메일:', internalEmail);
      console.log('회원 추가 - 닉네임:', newUser.nickname);
      
      const userCredential = await createUserWithEmailAndPassword(
        auth, 
        internalEmail, 
        newUser.password
      );
      
      console.log('회원 추가 - Firebase Auth 사용자 생성 완료, UID:', userCredential.user.uid);
      
      // 문서 ID를 uid로 설정하여 저장 (로그인 시 조회 용이)
      await setDoc(doc(db, 'users', userCredential.user.uid), {
        uid: userCredential.user.uid,
        email: internalEmail,
        nickname: newUser.nickname.trim(),
        grade: newUser.grade,
        role: newUser.role,
        createdAt: serverTimestamp()
      });

      // 로그 기록
      if (currentAdminInfo) {
        await logAdminAction(
          currentAdminInfo.uid,
          currentAdminInfo.nickname,
          'user_create',
          `${newUser.nickname}님의 계정을 생성했습니다.`,
          userCredential.user.uid,
          newUser.nickname
        );
      }
      
      // 새로 생성된 사용자로 자동 로그인된 상태를 해제하기 위해 로그아웃
      await signOut(auth);
      
      // 관리자로 다시 로그인 (localStorage에 저장된 이메일 정보 사용)
      // 관리자 이메일을 Firestore에서 조회
      if (currentAdminInfo) {
        try {
          const adminDocRef = doc(db, 'users', currentAdminInfo.uid);
          const adminDocSnap = await getDoc(adminDocRef);
          
          if (adminDocSnap.exists()) {
            const adminData = adminDocSnap.data();
            const adminEmail = adminData.email || currentAdminInfo.email;
            
            // 관리자 이메일로 다시 로그인 시도
            // 주의: 비밀번호는 저장하지 않으므로, 이 부분은 사용자에게 다시 로그인하도록 안내해야 함
            // 대신 localStorage에만 정보를 저장하고 페이지를 새로고침하지 않음
            localStorage.setItem('veryus_user', JSON.stringify({
              uid: currentAdminInfo.uid,
              email: adminEmail,
              nickname: currentAdminInfo.nickname,
              role: currentAdminInfo.role,
              grade: currentAdminInfo.grade,
              profileImageUrl: currentAdminInfo.profileImageUrl,
              isLoggedIn: true
            }));
            
            console.log('관리자 정보 복원 완료');
          } else {
            // 문서가 없으면 저장된 정보로만 복원
            localStorage.setItem('veryus_user', JSON.stringify({
              uid: currentAdminInfo.uid,
              email: currentAdminInfo.email,
              nickname: currentAdminInfo.nickname,
              role: currentAdminInfo.role,
              grade: currentAdminInfo.grade,
              profileImageUrl: currentAdminInfo.profileImageUrl,
              isLoggedIn: true
            }));
          }
        } catch (error) {
          console.error('관리자 정보 복원 실패:', error);
          // 실패해도 localStorage에 저장된 정보로 복원 시도
          localStorage.setItem('veryus_user', JSON.stringify({
            uid: currentAdminInfo.uid,
            email: currentAdminInfo.email,
            nickname: currentAdminInfo.nickname,
            role: currentAdminInfo.role,
            grade: currentAdminInfo.grade,
            profileImageUrl: currentAdminInfo.profileImageUrl,
            isLoggedIn: true
          }));
        }
      }
      
      await fetchUsers();
      setNewUser({ nickname: '', password: '', grade: GRADE_SYSTEM.CHERRY, role: ROLE_SYSTEM.MEMBER });
      setShowAddUserModal(false);
      alert(`${newUser.nickname}님의 계정이 성공적으로 생성되었습니다!`);
    } catch (error: any) {
      console.error('사용자 추가 실패:', error);
      let errorMessage = '사용자 추가에 실패했습니다.';
      if (error.code === 'auth/email-already-in-use') {
        errorMessage = '이미 사용 중인 계정입니다.';
      } else if (error.code === 'auth/invalid-email') {
        errorMessage = '유효하지 않은 이메일입니다.';
      } else if (error.code === 'auth/weak-password') {
        errorMessage = '비밀번호가 너무 약합니다. (최소 6자)';
      }
      alert(errorMessage);
    }
  };


  // 마이그레이션
  const handleMigration = async () => {
    if (!window.confirm('메시지 데이터를 새로운 구조로 마이그레이션하시겠습니까?')) return;

    setIsMigrating(true);
    setMigrationStatus('마이그레이션 시작...');

    try {
      const success = await migrateExistingMessages();
      if (success) {
        setMigrationStatus('마이그레이션 완료!');
        alert('메시지 마이그레이션이 성공적으로 완료되었습니다.');
      }
    } catch (error) {
      console.error('Migration error:', error);
      setMigrationStatus('마이그레이션 실패');
      alert('마이그레이션 중 오류가 발생했습니다.');
    } finally {
      setIsMigrating(false);
      setTimeout(() => setMigrationStatus(''), 3000);
    }
  };

  // 엑셀 내보내기
  const handleExportExcel = () => {
    exportToExcel(filteredUsers);
  };

  // 체크박스 토글 함수
  const handleToggleUserSelect = (uid: string) => {
    setSelectedUserUids(prev =>
      prev.includes(uid) ? prev.filter(id => id !== uid) : [...prev, uid]
    );
  };

  // 전체 선택 토글
  const handleToggleSelectAll = () => {
    if (selectedUserUids.length === filteredUsers.length) {
      setSelectedUserUids([]);
    } else {
      setSelectedUserUids(filteredUsers.map(u => u.uid));
    }
  };

  const membersMissingStrawberry = useMemo(
    () => users.filter((user) => !userHasStrawberryGrade(user)),
    [users]
  );
  const selectedMembersMissingStrawberry = useMemo(
    () => membersMissingStrawberry.filter((user) => selectedUserUids.includes(user.uid)),
    [membersMissingStrawberry, selectedUserUids]
  );

  const handleBulkGrantStrawberry = async () => {
    if (!currentUser) return;
    const targets =
      bulkStrawberryScope === 'selected' ? selectedMembersMissingStrawberry : membersMissingStrawberry;
    if (targets.length === 0) {
      alert('딸기 등급을 새로 부여할 회원이 없습니다.');
      return;
    }
    setBulkActionLoading(true);
    setStrawberryGrantNotice(null);
    // 보안 규칙 isAdmin()이 회원 문서를 읽고, 배치 한 번은 그 조회를 20회까지만 허용한다.
    // 51명을 한 배치에 넣으면 전체가 거절되므로 8명씩 나눈다.
    const CHUNK = 8;
    let success = 0;
    let failed = 0;
    let firstError = '';
    const grantedUids = new Set<string>();
    const noteError = (error: unknown) => {
      console.error('딸기 등급 일괄 부여 실패:', error);
      if (!firstError) firstError = error instanceof Error ? error.message : String(error);
    };
    const commitGrant = async (slice: typeof targets) => {
      const batch = writeBatch(db);
      slice.forEach((user) => {
        const patch: Record<string, ReturnType<typeof deleteField> | boolean | string> = {
          hasStrawberryGrade: true,
        };
        if (isCherryGrade(user.grade)) patch.grade = GRADE_SYSTEM.STRAWBERRY;
        if (user.pendingStrawberryGrade) patch.pendingStrawberryGrade = deleteField();
        if (user.pendingStrawberryChecks) patch.pendingStrawberryChecks = deleteField();
        batch.update(doc(db, 'users', user.uid), patch);
      });
      await batch.commit();
    };
    try {
      for (let i = 0; i < targets.length; i += CHUNK) {
        const slice = targets.slice(i, i + CHUNK);
        try {
          await commitGrant(slice);
          slice.forEach((user) => grantedUids.add(user.uid));
          success += slice.length;
        } catch (error) {
          noteError(error);
          for (const user of slice) {
            try {
              await commitGrant([user]);
              grantedUids.add(user.uid);
              success += 1;
            } catch (oneError) {
              noteError(oneError);
              failed += 1;
            }
          }
        }
      }

      if (grantedUids.size > 0) {
        setUsers((prev) =>
          prev.map((user) =>
            grantedUids.has(user.uid)
              ? {
                  ...user,
                  grade: isCherryGrade(user.grade) ? GRADE_SYSTEM.STRAWBERRY : user.grade,
                  hasStrawberryGrade: true,
                  pendingStrawberryGrade: undefined,
                  pendingStrawberryChecks: undefined,
                }
              : user
          )
        );
      }

      await logAdminAction(
        currentUser.uid,
        adminLogName(currentUser),
        'bulk_action',
        `딸기 등급을 ${success}명에게 일괄 부여했습니다.${failed ? ` 실패 ${failed}명.` : ''} 활동 등급은 유지했습니다.`,
        undefined,
        undefined,
        undefined,
        { granted: success, failed, scope: bulkStrawberryScope }
      );
      await fetchUsers();
      setShowBulkStrawberryModal(false);
      const reason = firstError ? ` 사유: ${firstError.slice(0, 140)}` : '';
      setStrawberryGrantNotice(
        failed
          ? `딸기 등급 부여: 성공 ${success}명, 실패 ${failed}명.${reason}`
          : `딸기 등급 ${success}명에게 부여했습니다. 활동 등급은 그대로입니다. 평가등급이 없는 닉네임에만 🍓가 보입니다.`
      );
    } finally {
      setBulkActionLoading(false);
    }
  };

  // 벌크 등급 변경 (로그 포함)
  const handleBulkGradeChange = async () => {
    if (!window.confirm(`선택된 ${selectedUserUids.length}명의 등급을 ${GRADE_NAMES[bulkGrade]}로 변경하시겠습니까?`)) return;
    if (!currentUser) return;
    
    setBulkActionLoading(true);
    let success = 0;
    let failed = 0;
    const errors: string[] = [];

    for (const uid of selectedUserUids) {
      try {
        const user = users.find(u => u.uid === uid);
        if (!user) {
          failed++;
          errors.push(`${uid}: 사용자를 찾을 수 없습니다.`);
          continue;
        }

        const userRef = doc(db, 'users', uid);
        await updateDoc(userRef, {
          grade: bulkGrade,
          ...preservedStrawberryUpdate(user, bulkGrade)
        });
        await syncUserGradeInDocuments(uid, bulkGrade);
        
        // 로그 기록
        await logAdminAction(
          currentUser.uid,
          adminLogName(currentUser),
          'grade_change',
          `${user.nickname}님의 등급을 ${GRADE_NAMES[bulkGrade]}로 일괄 변경했습니다.`,
          uid,
          user.nickname,
          { grade: user.grade },
          { grade: bulkGrade }
        );
        
        success++;
      } catch (error: any) {
        failed++;
        const user = users.find(u => u.uid === uid);
        errors.push(`${user?.nickname || uid}: ${error.message || error}`);
      }
    }

    setBulkActionResult({ success, failed, errors });
    setShowBulkGradeModal(false);
    setBulkActionLoading(false);
    
    if (success > 0) {
      await fetchUsers();
      alert(`등급 변경 완료: 성공 ${success}명, 실패 ${failed}명`);
    }
    
    // 대량 작업 로그
    if (success > 0 && currentUser) {
      await logAdminAction(
        currentUser.uid,
        adminLogName(currentUser),
        'bulk_action',
        `${selectedUserUids.length}명의 등급을 일괄 변경했습니다. (성공: ${success}, 실패: ${failed})`,
        undefined,
        undefined,
        undefined,
        { action: 'bulk_grade_change', targetCount: selectedUserUids.length, success, failed }
      );
    }
  };

  // 벌크 역할 변경 (로그 포함)
  const handleBulkRoleChange = async () => {
    const leaderError = getBulkLeaderRoleAssignmentError(bulkRole, selectedUserUids, users);
    if (leaderError) {
      alert(leaderError);
      return;
    }
    if (!window.confirm(`선택된 ${selectedUserUids.length}명의 역할을 ${bulkRole}로 변경하시겠습니까?`)) return;
    if (!currentUser) return;
    
    setBulkActionLoading(true);
    let success = 0;
    let failed = 0;
    const errors: string[] = [];

    for (const uid of selectedUserUids) {
      try {
        const user = users.find(u => u.uid === uid);
        if (!user) {
          failed++;
          errors.push(`${uid}: 사용자를 찾을 수 없습니다.`);
          continue;
        }

        const userRef = doc(db, 'users', uid);
        await updateDoc(userRef, { role: bulkRole });
        
        // 로그 기록
        await logAdminAction(
          currentUser.uid,
          adminLogName(currentUser),
          'role_change',
          `${user.nickname}님의 역할을 ${bulkRole}로 일괄 변경했습니다.`,
          uid,
          user.nickname,
          { role: user.role },
          { role: bulkRole }
        );
        
        success++;
      } catch (error: any) {
        failed++;
        const user = users.find(u => u.uid === uid);
        errors.push(`${user?.nickname || uid}: ${error.message || error}`);
      }
    }

    setBulkActionResult({ success, failed, errors });
    setShowBulkRoleModal(false);
    setBulkActionLoading(false);
    
    if (success > 0) {
      await fetchUsers();
      alert(`역할 변경 완료: 성공 ${success}명, 실패 ${failed}명`);
    }
    
    // 대량 작업 로그
    if (success > 0 && currentUser) {
      await logAdminAction(
        currentUser.uid,
        adminLogName(currentUser),
        'bulk_action',
        `${selectedUserUids.length}명의 역할을 일괄 변경했습니다. (성공: ${success}, 실패: ${failed})`,
        undefined,
        undefined,
        undefined,
        { action: 'bulk_role_change', targetCount: selectedUserUids.length, success, failed }
      );
    }
  };

  // 벌크 비활성화 (로그 포함)
  const handleBulkDeactivate = async () => {
    if (!window.confirm(`선택된 ${selectedUserUids.length}명을 비활성화하시겠습니까?`)) return;
    if (!currentUser) return;
    
    setBulkActionLoading(true);
    let success = 0;
    let failed = 0;
    const errors: string[] = [];

    for (const uid of selectedUserUids) {
      try {
        const user = users.find(u => u.uid === uid);
        if (!user) {
          failed++;
          errors.push(`${uid}: 사용자를 찾을 수 없습니다.`);
          continue;
        }

        const userRef = doc(db, 'users', uid);
        await updateDoc(userRef, { isActive: false, status: USER_STATUS.INACTIVE });
        
        // 로그 기록
        await logAdminAction(
          currentUser.uid,
          adminLogName(currentUser),
          'status_change',
          `${user.nickname}님을 비활성화했습니다.`,
          uid,
          user.nickname,
          { isActive: user.isActive, status: getUserStatus(user) },
          { isActive: false, status: USER_STATUS.INACTIVE }
        );
        
        success++;
      } catch (error: any) {
        failed++;
        const user = users.find(u => u.uid === uid);
        errors.push(`${user?.nickname || uid}: ${error.message || error}`);
      }
    }

    setBulkActionResult({ success, failed, errors });
    setBulkActionLoading(false);
    
    if (success > 0) {
      await fetchUsers();
      alert(`비활성화 완료: 성공 ${success}명, 실패 ${failed}명`);
    }
    
    // 대량 작업 로그
    if (success > 0 && currentUser) {
      await logAdminAction(
        currentUser.uid,
        adminLogName(currentUser),
        'bulk_action',
        `${selectedUserUids.length}명을 일괄 비활성화했습니다. (성공: ${success}, 실패: ${failed})`,
        undefined,
        undefined,
        undefined,
        { action: 'bulk_deactivate', targetCount: selectedUserUids.length, success, failed }
      );
    }
  };

  // 선택된 사용자만 엑셀 내보내기
  const handleBulkExport = () => {
    exportToExcel(selectedUsersForBulkExport);
    alert(`${selectedUsersForBulkExport.length}명의 정보를 엑셀로 내보냈습니다.`);
  };

  // 상태 변경 처리 (로그 포함)
  const handleStatusChange = async () => {
    if (!statusChangeUser || !currentUser) return;
    
    try {
      const oldStatus = getUserStatus(statusChangeUser);
      let suspendedUntil: Date | undefined;
      
      if (newStatus === USER_STATUS.SUSPENDED) {
        suspendedUntil = new Date();
        suspendedUntil.setDate(suspendedUntil.getDate() + suspensionDays);
      }
      
      await changeUserStatus(
        statusChangeUser.uid, 
        newStatus, 
        suspendedUntil, 
        suspensionReason
      );
      
      // 로그 기록
      await logAdminAction(
        currentUser.uid,
        adminLogName(currentUser),
        'status_change',
        `${statusChangeUser.nickname}님의 상태를 ${USER_STATUS_LABELS[newStatus]}로 변경했습니다.${suspensionReason ? ` 사유: ${suspensionReason}` : ''}`,
        statusChangeUser.uid,
        statusChangeUser.nickname,
        { status: oldStatus, isActive: statusChangeUser.isActive, suspendedUntil: statusChangeUser.suspendedUntil },
        { status: newStatus, isActive: newStatus === USER_STATUS.ACTIVE, suspendedUntil }
      );
      
      await fetchUsers();
      setShowStatusModal(false);
      setStatusChangeUser(null);
      setNewStatus(USER_STATUS.ACTIVE);
      setSuspensionDays(1);
      setSuspensionReason('');
      alert('사용자 상태가 성공적으로 변경되었습니다.');
    } catch (error) {
      console.error('상태 변경 실패:', error);
      alert('상태 변경에 실패했습니다.');
    }
  };

  // 상태 변경 모달 열기
  const openStatusModal = (user: AdminUser) => {
    setStatusChangeUser(user);
    setNewStatus(getUserStatus(user));
    setSuspensionDays(1);
    setSuspensionReason('');
    setShowStatusModal(true);
  };

  // 로그 가져오기
  const fetchLogs = async () => {
    setLogLoading(true);
    try {
      const logsData = await fetchAdminLogs();
      setLogs(logsData);
      setFilteredLogs(logsData);
      setLogStats(calculateLogStats(logsData));
    } catch (error) {
      console.error('로그 가져오기 실패:', error);
      alert('로그를 가져오는데 실패했습니다.');
    } finally {
      setLogLoading(false);
    }
  };

  // 로그 필터링
  useEffect(() => {
    if (!logs) return;
    
    let filtered = logs;
    
    // 검색 필터
    if (logFilters.search) {
      const searchLower = logFilters.search.toLowerCase();
      filtered = filtered.filter(log => 
        log.adminNickname.toLowerCase().includes(searchLower) ||
        log.targetNickname?.toLowerCase().includes(searchLower) ||
        log.details.toLowerCase().includes(searchLower)
      );
    }
    
    // 액션 필터
    if (logFilters.action !== 'all') {
      filtered = filtered.filter(log => log.action === logFilters.action);
    }
    
    // 날짜 필터
    if (logFilters.dateRange) {
      filtered = filtered.filter(log => {
        const logDate = log.timestamp instanceof Date ? 
          log.timestamp : log.timestamp instanceof Timestamp ? log.timestamp.toDate() : new Date(log.timestamp);
        return logDate >= logFilters.dateRange!.start && logDate <= logFilters.dateRange!.end;
      });
    }
    
    setFilteredLogs(filtered);
  }, [logs, logFilters]);

  // 사용자 관리 섹션 함수 분리
  const renderUserFilters = () => (
    <div className="controls-section controls-section--search-only">
      <div className="search-box">
        <Search size={20} />
        <input
          type="text"
          placeholder="닉네임 또는 이메일로 검색..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
        {searchTerm && (
          <button type="button" className="clear-search" onClick={() => setSearchTerm('')}>
            <X size={16} />
          </button>
        )}
      </div>
    </div>
  );

  const renderBulkActionBar = () => (
    selectedUserUids.length > 0 && (
      <div className="bulk-action-bar">
        <span>{selectedUserUids.length}명 선택됨</span>
        <button 
          className="bulk-action-btn" 
          onClick={() => setShowBulkGradeModal(true)}
          disabled={bulkActionLoading}
        >
          등급 일괄 변경
        </button>
        <button
          className="bulk-action-btn"
          onClick={() => {
            setBulkStrawberryScope('selected');
            setShowBulkStrawberryModal(true);
          }}
          disabled={bulkActionLoading}
        >
          딸기 등급 부여
        </button>
        <button 
          className="bulk-action-btn" 
          onClick={() => setShowBulkRoleModal(true)}
          disabled={bulkActionLoading}
        >
          역할 일괄 변경
        </button>
        <button 
          className="bulk-action-btn" 
          onClick={handleBulkDeactivate}
          disabled={bulkActionLoading}
        >
          비활성화
        </button>
        <button 
          className="bulk-action-btn" 
          onClick={handleBulkExport}
          disabled={bulkActionLoading}
        >
          엑셀 내보내기
        </button>
        <button 
          className="bulk-action-btn" 
          onClick={() => setSelectedUserUids([])}
          disabled={bulkActionLoading}
        >
          선택 해제
        </button>
      </div>
    )
  );

  const renderUserList = () => (
    <div className="users-list">
      <div className="users-list-header">
        <div className="header-left">
          <h3>사용자 목록</h3>
          <span className="user-count">
            {filteredUsers.length}명 / 총 {users.length}명
          </span>
          <div className="user-sort-toggle" role="group" aria-label="사용자 목록 정렬">
            <button
              type="button"
              className={userListSort === 'newest' ? 'is-active' : ''}
              title="가입일이 최근인 회원부터"
              onClick={() => setUserListSort('newest')}
            >
              최신순
            </button>
            <button
              type="button"
              className={userListSort === 'name' ? 'is-active' : ''}
              title="닉네임 ㄱㄴㄷ순"
              onClick={() => setUserListSort('name')}
            >
              ㄱㄴㄷ순
            </button>
          </div>
        </div>
        <div className="header-right">
          <button
            type="button"
            className="strawberry-bulk-btn"
            onClick={() => {
              setBulkStrawberryScope('missing');
              setShowBulkStrawberryModal(true);
            }}
            disabled={bulkActionLoading}
            title="딸기가 없는 회원에게 딸기 등급을 부여합니다. 활동 등급은 바꾸지 않습니다."
          >
            딸기 일괄 부여
          </button>
          <button
            className="add-user-btn"
            onClick={() => {
              setShowAddUserModal(true);
              setNewUser({ nickname: '', password: '', grade: GRADE_SYSTEM.CHERRY, role: ROLE_SYSTEM.MEMBER });
              setShowPassword(false);
            }}
            title="새 회원 추가"
          >
            <UserPlus size={18} />
            회원 추가
          </button>
          <div className="select-all-wrapper">
            <input
              type="checkbox"
              checked={selectedUserUids.length === filteredUsers.length && filteredUsers.length > 0}
              onChange={handleToggleSelectAll}
              id="select-all"
            />
            <label htmlFor="select-all">전체 선택</label>
          </div>
        </div>
      </div>
      
      {strawberryGrantNotice && (
        <p className="strawberry-grant-notice" role="status">
          {strawberryGrantNotice}
        </p>
      )}
      {filteredUsers.length === 0 ? (
        <EmptyState message="검색 조건에 맞는 사용자가 없습니다." />
      ) : (
        <>
          <div className="users-grid">
            {visibleFilteredUsers.map(user => (
              <div key={user.uid} className="user-card-wrapper">
                <div className="checkbox-wrapper">
                  <input
                    type="checkbox"
                    checked={selectedUserUids.includes(user.uid)}
                    onChange={() => handleToggleUserSelect(user.uid)}
                    title="선택"
                  />
                </div>
                <UserCard
                  user={user}
                  isEditing={editingUser?.uid === user.uid}
                  onEdit={() => {
                    setEditingUser({
                      ...user,
                      hasStrawberryGrade:
                        user.hasStrawberryGrade === true ||
                        (user.hasStrawberryGrade !== false && isStrawberryGrade(user.grade)),
                    });
                    setEditingJoinDate(createdAtToDateInput(user.createdAt));
                  }}
                  onSave={() => handleUpdateUser(user)}
                  onCancel={() => {
                    setEditingUser(null);
                    setEditingJoinDate('');
                  }}
                  onDelete={() => requestDeleteUser(user)}
                  isDeleting={deletingUserUid === user.uid}
                  onView={() => setSelectedUser(user)}
                  onStatusChange={() => openStatusModal(user)}
                  editingUser={editingUser || undefined}
                  joinDateInput={editingUser?.uid === user.uid ? editingJoinDate : undefined}
                  onJoinDateChange={setEditingJoinDate}
                  onEditChange={(field, value) => {
                    if (editingUser) {
                      const next = { ...editingUser, [field]: value };
                      if (field === 'grade' && isStrawberryGrade(String(value))) {
                        next.hasStrawberryGrade = true;
                      }
                      if (field === 'grade' && isCherryGrade(String(value))) {
                        next.hasStrawberryGrade = false;
                      }
                      if (field === 'hasStrawberryGrade' && value === true && isCherryGrade(editingUser.grade)) {
                        next.grade = GRADE_SYSTEM.STRAWBERRY;
                        next.hasStrawberryGrade = true;
                      }
                      if (field === 'hasStrawberryGrade' && value === false) {
                        next.hasStrawberryGrade = false;
                        if (isStrawberryGrade(editingUser.grade)) {
                          next.grade = GRADE_SYSTEM.CHERRY;
                        }
                      }
                      setEditingUser(next);
                    }
                  }}
                  existingLeaderUid={existingLeader?.uid}
                  passRateStats={passRateByNickname.get(user.nickname?.trim() || '')}
                />
              </div>
            ))}
          </div>
          {visibleUsersCount < filteredUsers.length && (
            <div className="admin-load-more-wrap">
              <button
                type="button"
                className="admin-load-more-btn"
                onClick={() => setVisibleUsersCount((prev) => prev + USERS_PAGE_SIZE)}
              >
                사용자 더 보기 ({filteredUsers.length - visibleUsersCount}명 남음)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );

  const renderUsersPanel = () => (
    <div className="users-panel">
      {renderUserFilters()}
      {renderBulkActionBar()}
      {renderUserList()}
    </div>
  );

  // 등급 승인 / 활동 기준 승급 도우미 상태
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [promotionFilter, setPromotionFilter] = useState<string>('all'); // all, eligible, waiting
  const [gradeStats, setGradeStats] = useState<Record<string, number>>({});
  const [promotionModalUser, setPromotionModalUser] = useState<AdminUser | null>(null);
  const [promotionReason, setPromotionReason] = useState('');
  const [rejectTarget, setRejectTarget] = useState<AdminUser | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectingPending, setRejectingPending] = useState(false);

  // 등급 통계 계산
  useEffect(() => {
    const stats: Record<string, number> = {};
    filteredUsers.forEach(user => {
      stats[user.grade] = (stats[user.grade] || 0) + 1;
    });
    setGradeStats(stats);
  }, [filteredUsers]);

  const renderPendingGradeSection = () => (
    <div className="grade-approval-pending">
      <h3 className="grade-approval-pending-title">
        승인 대기{' '}
        <span className="grade-approval-count">{pendingGradeRequests.length}</span>
      </h3>
      {pendingGradeRequests.length === 0 ? (
        <p className="grade-approval-empty">설정에서 등급 변경이나 딸기 등급을 요청한 회원이 없습니다.</p>
      ) : (
        <div className="grade-approval-card-grid">
          {pendingGradeRequests.map((u) => (
            <div key={u.uid} className="grade-approval-card">
              <div className="grade-approval-card-head">
                <div className="grade-approval-user">
                  {u.profileImageUrl ? (
                    <img src={u.profileImageUrl} alt="" className="grade-approval-avatar" />
                  ) : (
                    <div className="grade-approval-avatar-fallback">
                      <User size={18} />
                    </div>
                  )}
                  <div>
                    <div className="grade-approval-nick">{u.nickname}</div>
                    <div className="grade-approval-meta">
                      요청일{' '}
                      {(u.pendingGradeRequestedAt || u.pendingCreatedAtRequestedAt)
                        ? formatDate(u.pendingGradeRequestedAt || u.pendingCreatedAtRequestedAt)
                        : '—'}
                    </div>
                  </div>
                </div>
              </div>
              {u.pendingGrade && (
                <div className="grade-approval-diff">
                  <span className="grade-approval-from">
                    {u.grade} {GRADE_NAMES[u.grade] || ''}
                  </span>
                  <span className="grade-approval-arrow">→</span>
                  <span className="grade-approval-to">
                    {u.pendingGrade} {GRADE_NAMES[u.pendingGrade || ''] || ''}
                  </span>
                </div>
              )}
              {u.pendingCreatedAt && (
                <div className="grade-approval-diff">
                  <span className="grade-approval-from">
                    가입일 {formatDate(u.createdAt)}
                  </span>
                  <span className="grade-approval-arrow">→</span>
                  <span className="grade-approval-to">
                    가입일 {formatDate(u.pendingCreatedAt)}
                  </span>
                </div>
              )}
              {u.pendingStrawberryGrade && (
                <div className="grade-approval-diff">
                  <span className="grade-approval-from">딸기 등급 신청</span>
                  <span className="grade-approval-arrow">→</span>
                  <span className="grade-approval-to">
                    {u.pendingGrade ? '활동 등급과 별도로 부여' : `활동 등급 ${u.grade} ${GRADE_NAMES[u.grade] || ''} 유지`}
                  </span>
                </div>
              )}
              {u.pendingStrawberryChecks && (
                <ul className="grade-approval-checks">
                  <li>100일 이상 (앱 가입일 기준) · 현재 {u.pendingStrawberryChecks.signupDays}일</li>
                  <li>신입 OT 1회 참석</li>
                  <li>오프라인 3회 참석</li>
                </ul>
              )}
              <div className="grade-approval-actions">
                <button
                  type="button"
                  className="grade-approval-btn grade-approval-btn-approve"
                  onClick={() => void handleApprovePendingGrade(u)}
                >
                  <CheckCircle size={16} />
                  승인
                </button>
                <button
                  type="button"
                  className="grade-approval-btn grade-approval-btn-reject"
                  onClick={() => {
                    setRejectTarget(u);
                    setRejectReason('');
                  }}
                >
                  <XCircle size={16} />
                  반려
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const renderGradesHeader = () => (
    <div className="grades-header grade-approval-header">
      <h2>등급/가입일 승인</h2>
      <p>
        회원이 <strong>설정</strong>에서 요청한 등급 또는 가입일 변경을 승인하거나 반려합니다.
      </p>
    </div>
  );

  // 등급 통계 카드
  const renderGradeStats = () => (
    <div className="grade-stats-grid">
      {GRADES_FOR_ADMIN_SELECT.map(grade => {
        const count = gradeStats[grade] || 0;
        const percentage = filteredUsers.length > 0 ? ((count / filteredUsers.length) * 100).toFixed(1) : 0;
        return (
          <div key={grade} className="grade-stat-card">
            <div className="grade-emoji">{grade}</div>
            <div className="grade-name">{GRADE_NAMES[grade]}</div>
            <div className="grade-count">{count}명</div>
            <div className="grade-percentage">{percentage}%</div>
          </div>
        );
      })}
    </div>
  );

  // 등급 필터
  const renderGradeFilters = () => (
    <div className="grade-filters">
      <div className="filter-group">
        <label>등급 필터</label>
        <select
          className="filter-select"
          value={gradeFilter}
          onChange={(e) => setGradeFilter(e.target.value)}
        >
          <option value="all">전체 등급</option>
          {GRADES_FOR_ADMIN_SELECT.map(grade => (
            <option key={grade} value={grade}>
              {grade} {GRADE_NAMES[grade]}
            </option>
          ))}
        </select>
      </div>
      <div className="filter-group">
        <label>승급 상태</label>
        <select
          className="filter-select"
          value={promotionFilter}
          onChange={(e) => setPromotionFilter(e.target.value)}
        >
          <option value="all">전체</option>
          <option value="eligible">승급 가능</option>
          <option value="waiting">승급 대기</option>
        </select>
      </div>
      <button
        className="bulk-promote-btn"
        onClick={() => {
          const eligibleUsers = filteredUsers.filter(user => canPromote(user));
          if (eligibleUsers.length === 0) {
            alert('승급 가능한 사용자가 없습니다.');
            return;
          }
          if (!window.confirm(`승급 가능한 ${eligibleUsers.length}명을 모두 승급하시겠습니까?`)) return;
          handleBulkPromotion(eligibleUsers);
        }}
      >
        승급 가능자 일괄 승급
      </button>
    </div>
  );

  // 일괄 승급 처리
  const handleBulkPromotion = async (users: AdminUser[]) => {
    let success = 0;
    let failed = 0;
    
    for (const user of users) {
      try {
        const nextGrade = getNextGrade(user.grade);
        const userRef = doc(db, 'users', user.uid);
        await updateDoc(userRef, {
          grade: nextGrade,
          ...preservedStrawberryUpdate(user, nextGrade)
        });
        await syncUserGradeInDocuments(user.uid, nextGrade);
        
        // 로그 기록
        if (currentUser) {
          await logAdminAction(
            currentUser.uid,
            adminLogName(currentUser),
            'grade_change',
            `${user.nickname}님을 ${GRADE_NAMES[nextGrade]}로 승급했습니다.`,
            user.uid,
            user.nickname,
            { grade: user.grade },
            { grade: nextGrade }
          );
        }
        
        success++;
      } catch (error) {
        console.error('승급 실패:', error);
        failed++;
      }
    }
    
    await fetchUsers();
    alert(`승급 완료: 성공 ${success}명, 실패 ${failed}명`);
  };

  // 개별 승급 처리 (로그 포함)
  const handlePromoteUser = async (user: AdminUser, reason?: string) => {
    const nextGrade = getNextGrade(user.grade);
    
    try {
      const userRef = doc(db, 'users', user.uid);
      await updateDoc(userRef, {
        grade: nextGrade,
        ...preservedStrawberryUpdate(user, nextGrade)
      });
      await syncUserGradeInDocuments(user.uid, nextGrade);
      
      // 로그 기록
      if (currentUser) {
        await logAdminAction(
          currentUser.uid,
          adminLogName(currentUser),
          'grade_change',
          `${user.nickname}님을 ${GRADE_NAMES[nextGrade]}로 승급했습니다.${reason ? ` 사유: ${reason}` : ''}`,
          user.uid,
          user.nickname,
          { grade: user.grade },
          { grade: nextGrade }
        );
      }
      
      await fetchUsers();
      setPromotionModalUser(null);
      setPromotionReason('');
      alert('등급이 성공적으로 변경되었습니다.');
    } catch (error) {
      console.error('등급 변경 중 오류:', error);
      alert('등급 변경 중 오류가 발생했습니다.');
    }
  };

  const handleApprovePendingGrade = async (target: AdminUser) => {
    if (!currentUser) return;
    if (!target.pendingGrade && !target.pendingCreatedAt && !target.pendingStrawberryGrade) return;
    const strawberryOnly = Boolean(target.pendingStrawberryGrade) && !target.pendingGrade;
    const strawberryAlso = Boolean(target.pendingStrawberryGrade) && Boolean(target.pendingGrade) && !isStrawberryGrade(target.pendingGrade);
    try {
      const updates: Record<string, any> = {
        pendingGrade: deleteField(),
        pendingGradeRequestedAt: deleteField(),
        pendingCreatedAt: deleteField(),
        pendingCreatedAtRequestedAt: deleteField(),
        pendingStrawberryGrade: deleteField(),
        pendingStrawberryChecks: deleteField()
      };

      const graduateCherry =
        Boolean(target.pendingStrawberryGrade) &&
        !target.pendingGrade &&
        isCherryGrade(target.grade);
      if (target.pendingGrade) {
        updates.grade = target.pendingGrade;
      } else if (graduateCherry) {
        updates.grade = GRADE_SYSTEM.STRAWBERRY;
      }
      const gradeAfter = (updates.grade as string | undefined) || target.grade;
      if (isCherryGrade(gradeAfter)) {
        updates.hasStrawberryGrade = false;
      } else if (
        target.pendingStrawberryGrade ||
        isStrawberryGrade(gradeAfter) ||
        userHasStrawberryGrade(target)
      ) {
        updates.hasStrawberryGrade = true;
      }
      if (target.pendingCreatedAt) {
        updates.createdAt = target.pendingCreatedAt;
      }

      await updateDoc(doc(db, 'users', target.uid), {
        ...updates
      });
      if (target.pendingGrade || graduateCherry) {
        const appliedGrade = graduateCherry ? GRADE_SYSTEM.STRAWBERRY : target.pendingGrade!;
        await syncUserGradeInDocuments(target.uid, appliedGrade);
        await NotificationService.notifyUserGradeRequestResolved({
          toUid: target.uid,
          approved: true,
          gradeEmoji: appliedGrade,
          gradeName: GRADE_NAMES[appliedGrade] || '',
          strawberryAlso: graduateCherry ? false : strawberryAlso
        });
      } else if (strawberryOnly) {
        await NotificationService.notifyUserGradeRequestResolved({
          toUid: target.uid,
          approved: true,
          strawberryOnly: true
        });
      }
      await logAdminAction(
        currentUser.uid,
        adminLogName(currentUser),
        'user_update',
        `${target.nickname}님의 승인 요청을 반영했습니다.`,
        target.uid,
        target.nickname,
        {
          grade: target.grade,
          pendingGrade: target.pendingGrade,
          createdAt: target.createdAt,
          pendingCreatedAt: target.pendingCreatedAt
        },
        {
          grade: target.pendingGrade || target.grade,
          createdAt: target.pendingCreatedAt || target.createdAt
        }
      );
      await fetchUsers();
      alert('승인되었습니다.');
    } catch (error) {
      console.error(error);
      alert('승인 처리 중 오류가 발생했습니다.');
    }
  };

  const closeRejectPendingGrade = () => {
    if (rejectingPending) return;
    setRejectTarget(null);
    setRejectReason('');
  };

  const handleRejectPendingGrade = async () => {
    const target = rejectTarget;
    if (!currentUser || !target) return;
    if (!target.pendingGrade && !target.pendingCreatedAt && !target.pendingStrawberryGrade) return;
    const reason = rejectReason.trim().replace(/\s+/g, ' ').slice(0, 300);
    const strawberryOnly = Boolean(target.pendingStrawberryGrade) && !target.pendingGrade;
    const strawberryAlso = Boolean(target.pendingStrawberryGrade) && Boolean(target.pendingGrade);
    setRejectingPending(true);
    try {
      await updateDoc(doc(db, 'users', target.uid), {
        pendingGrade: deleteField(),
        pendingGradeRequestedAt: deleteField(),
        pendingCreatedAt: deleteField(),
        pendingCreatedAtRequestedAt: deleteField(),
        pendingStrawberryGrade: deleteField(),
        pendingStrawberryChecks: deleteField()
      });
      await NotificationService.notifyUserGradeRequestResolved({
        toUid: target.uid,
        approved: false,
        gradeEmoji: target.pendingGrade,
        gradeName: target.pendingGrade ? GRADE_NAMES[target.pendingGrade] || '' : undefined,
        reason: reason || undefined,
        joinDateChange: Boolean(target.pendingCreatedAt),
        strawberryOnly,
        strawberryAlso
      });
      await logAdminAction(
        currentUser.uid,
        adminLogName(currentUser),
        'user_update',
        `${target.nickname}님의 변경 요청을 반려했습니다.${reason ? ` 사유: ${reason}` : ''}`,
        target.uid,
        target.nickname,
        { pendingGrade: target.pendingGrade, pendingCreatedAt: target.pendingCreatedAt },
        { rejectReason: reason || null }
      );
      await fetchUsers();
      setRejectTarget(null);
      setRejectReason('');
      alert('반려 처리되었습니다.');
    } catch (error) {
      console.error(error);
      alert('반려 처리 중 오류가 발생했습니다.');
    } finally {
      setRejectingPending(false);
    }
  };

  // 필터링된 사용자 목록
  const filteredGradesUsers = useMemo(() => {
    let filtered = filteredUsers;
    
    // 등급 필터
    if (gradeFilter !== 'all') {
      filtered = filtered.filter(user => user.grade === gradeFilter);
    }
    
    // 승급 상태 필터
    if (promotionFilter === 'eligible') {
      filtered = filtered.filter(user => canPromote(user));
    } else if (promotionFilter === 'waiting') {
      filtered = filtered.filter(user => {
        const promotionInfo = getDaysUntilPromotion(user);
        return !promotionInfo.canPromote && promotionInfo.daysLeft > 0;
      });
    }
    
    return filtered;
  }, [filteredUsers, gradeFilter, promotionFilter]);

  const renderGradesTable = () => {
    const displayUsers = filteredGradesUsers;
    
    return (
      <div className="grades-list">
        <div className="grades-table-container">
          <table className="grades-table">
            <thead>
              <tr>
                <th>닉네임</th>
                <th>현재 등급</th>
                <th>입장일</th>
                <th>활동 기간</th>
                <th>예상 등급</th>
                <th>승급 정보</th>
                <th>액션</th>
              </tr>
            </thead>
            <tbody>
              {displayUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="grades-table-empty-cell">
                    <EmptyState message="검색 조건에 맞는 사용자가 없습니다." />
                  </td>
                </tr>
              ) : (
                displayUsers.map(user => {
                  const activityDays = calculateActivityDays(user.createdAt);
                  const canPromoteUser = canPromote(user);
                  const promotionInfo = getDaysUntilPromotion(user);
                  const expectedGrade = getExpectedGrade(user);
                  const eligibility = checkPromotionEligibility(user, promotionInfo.nextGrade);
                  
                  return (
                    <tr key={user.uid}>
                      <td>
                        <div className="user-cell">
                          <div className="profile-avatar small">
                            {user.profileImageUrl ? (
                              <img src={user.profileImageUrl} alt="프로필" />
                            ) : (
                              <User size={16} />
                            )}
                          </div>
                          <span>{user.nickname}</span>
                        </div>
                      </td>
                      <td>
                        <span className="grade-badge-large">
                          {displayGradeEmoji(user)
                            ? `${displayGradeEmoji(user)} ${GRADE_NAMES[displayGradeEmoji(user)] || ''}`
                            : '없음'}
                          {showsStrawberryBesideGrade(user) ? ' · 🍓' : ''}
                        </span>
                      </td>
                      <td>{formatDate(user.createdAt)}</td>
                      <td>{activityDays}일</td>
                      <td>
                        {expectedGrade !== user.grade ? (
                          <span className="expected-grade">
                            {expectedGrade} {GRADE_NAMES[expectedGrade]}
                          </span>
                        ) : (
                          <span className="current-grade-match">현재 등급</span>
                        )}
                      </td>
                      <td>
                        {(user.grade === GRADE_SYSTEM.SUN ||
                          user.grade === GRADE_SYSTEM.GALAXY ||
                          isStandaloneGrade(user.grade)) ? (
                          <span className="status-badge max-grade">
                            {isStandaloneGrade(user.grade) ? '특수등급' : '최고등급'}
                          </span>
                        ) : canPromoteUser ? (
                          <div className="promotion-ready">
                            <span className="promotion-status">승급 가능</span>
                            <span className="next-grade">→ {promotionInfo.nextGrade} {GRADE_NAMES[promotionInfo.nextGrade]}</span>
                          </div>
                        ) : (
                          <div className="promotion-waiting">
                            <span className="promotion-status">승급 대기</span>
                            <span className="days-left">{promotionInfo.daysLeft > 0 ? `${promotionInfo.daysLeft}일 남음` : '조건 불충족'}</span>
                            {eligibility.reasons.length > 0 && (
                              <div className="eligibility-reasons" title={eligibility.reasons.join(', ')}>
                                {eligibility.reasons[0]}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td>
                        {(user.grade === GRADE_SYSTEM.SUN ||
                          user.grade === GRADE_SYSTEM.GALAXY ||
                          isStandaloneGrade(user.grade)) ? (
                          <span className="status-badge">
                            {isStandaloneGrade(user.grade) ? '특수등급' : '최고등급'}
                          </span>
                        ) : canPromoteUser ? (
                          <button
                            className="promote-button"
                            onClick={() => {
                              setPromotionModalUser(user);
                              setPromotionReason('');
                            }}
                          >
                            승급
                          </button>
                        ) : (
                          <button
                            className="promote-button disabled"
                            disabled
                            title={eligibility.reasons.join(', ')}
                          >
                            대기 중
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const renderGradesPanel = () => (
    <div className="grades-panel grade-approval-panel">
      {renderGradesHeader()}
      {renderPendingGradeSection()}
    </div>
  );

  // 관리자 로그 섹션 함수 분리
  const renderLogsHeader = () => (
    <div className="logs-header">
      <h2>관리자 로그</h2>
      <p>관리자가 수행한 모든 작업의 기록을 확인할 수 있습니다.</p>
      <button 
        className="export-logs-btn"
        onClick={() => exportLogsToExcel(filteredLogs)}
      >
        <Download size={20} />
        로그 내보내기
      </button>
    </div>
  );

  const renderLogsStats = () => (
    logStats && (
      <div className="logs-stats">
        <LogStatsCard
          stats={logStats}
          title="로그 통계"
          icon={<History size={24} />}
        />
      </div>
    )
  );

  const renderLogsFilter = () => (
    <LogFilter
      filters={logFilters}
      onFilterChange={setLogFilters}
      actions={['user_create', 'user_update', 'user_delete', 'grade_change', 'role_change', 'status_change', 'bulk_action', 'data_export']}
    />
  );

  const renderLogsList = () => (
    logLoading ? (
      <div className="loading-container">
        <LoadingSpinner />
      </div>
    ) : (
      <div className="logs-list">
        <div className="logs-list-header">
          <h3>로그 목록</h3>
          <span className="log-count">
            {filteredLogs.length}개 / 총 {logs.length}개
          </span>
        </div>
        {filteredLogs.length === 0 ? (
          <EmptyState message="검색 조건에 맞는 로그가 없습니다." />
        ) : (
          <div className="logs-container">
            {filteredLogs.map(log => (
              <LogItem
                key={log.id}
                log={log}
                onViewDetails={setSelectedLog}
              />
            ))}
          </div>
        )}
      </div>
    )
  );

  const renderLogsPanel = () => (
    <div className="logs-panel">
      {renderLogsHeader()}
      {renderLogsStats()}
      {renderLogsFilter()}
      {renderLogsList()}
    </div>
  );

  if (loading) {
    return (
      <div className="admin-container">
        <div className="admin-loading-screen">
          <LoadingSpinner />
        </div>
      </div>
    );
  }

  return (
    <div className="admin-container">
      <header className="admin-hero">
        <div className="admin-hero-inner">
          <div className="admin-hero-top">
            <button type="button" className="admin-back-link" onClick={() => navigate('/')}>
              <ArrowLeft size={18} aria-hidden />
              홈으로
            </button>
            <span className="admin-hero-badge">Admin</span>
          </div>
          <div className="admin-hero-title-row">
            <h1 className="admin-title">
              <Shield size={28} aria-hidden />
              관리자 패널
            </h1>
          </div>
          <p className="admin-hero-subtitle">
            회원·등급·로그를 한곳에서 관리합니다.
          </p>
        </div>
      </header>

      <nav className="admin-tab-strip" aria-label="관리자 메뉴">
        <div className="admin-tab-scroll">
          <button
            type="button"
            className={`tab-button ${activeTab === 'users' ? 'active' : ''}`}
            onClick={() => setActiveTab('users')}
          >
            <Users size={18} />
            <span>사용자 관리</span>
          </button>
          <button
            type="button"
            className={`tab-button ${activeTab === 'grades' ? 'active' : ''}`}
            onClick={() => setActiveTab('grades')}
          >
            <Crown size={18} />
            <span>등급 승인</span>
          </button>
          <button
            type="button"
            className={`tab-button ${activeTab === 'emails' ? 'active' : ''}`}
            onClick={() => setActiveTab('emails')}
          >
            <Mail size={18} />
            <span>이메일 이력</span>
          </button>
          <button
            type="button"
            className={`tab-button ${activeTab === 'logs' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('logs');
              fetchLogs();
            }}
          >
            <History size={18} />
            <span>관리자 로그</span>
          </button>
          <button
            type="button"
            className={`tab-button ${activeTab === 'effects' ? 'active' : ''}`}
            onClick={() => setActiveTab('effects')}
          >
            <Snowflake size={18} />
            <span>앱 효과</span>
          </button>
          {isNerae && (
            <button
              type="button"
              className={`tab-button ${activeTab === 'minime' ? 'active' : ''}`}
              onClick={() => setActiveTab('minime')}
            >
              <Sparkles size={18} />
              <span>미니미</span>
            </button>
          )}
        </div>
      </nav>

      <main className="admin-main tab-content">
        {activeTab === 'users' && renderUsersPanel()}
        {activeTab === 'grades' && renderGradesPanel()}
        <div
          className={activeTab === 'emails' ? undefined : 'admin-tab-panel--hidden'}
          aria-hidden={activeTab !== 'emails'}
        >
          <AdminEmailHistoryPanel isActive={activeTab === 'emails'} />
        </div>
        {activeTab === 'logs' && renderLogsPanel()}
        {activeTab === 'effects' && (
          <AdminAppEffectsPanel
            actor={currentUser ? { uid: currentUser.uid, nickname: currentUser.nickname } : null}
          />
        )}
        {activeTab === 'minime' && isNerae && <AdminMinimeBoard />}
      </main>

      {deletingUserUid && (
        <div className="admin-delete-progress-banner" role="status" aria-live="polite">
          회원 데이터를 삭제하는 중입니다. 창을 닫지 마세요…
        </div>
      )}

      {deleteConfirmUser && (
        <ModalPortal><div
          className="modal-overlay admin-modal-overlay"
          onClick={() => {
            if (!deletingUserUid) setDeleteConfirmUser(null);
          }}
        >
          <div className="modal-content admin-delete-confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>회원 삭제</h2>
              <button
                type="button"
                className="close-btn"
                onClick={() => setDeleteConfirmUser(null)}
                disabled={Boolean(deletingUserUid)}
              >
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              <p className="admin-delete-confirm-lead">
                <strong>{deleteConfirmUser.nickname}</strong>님을 삭제하시겠습니까?
              </p>
              <p className="admin-delete-confirm-warning">
                이 작업은 되돌릴 수 없으며, 해당 회원의 게시물·댓글·합격곡(듀엣 포함)이 모두 삭제됩니다.
              </p>
            </div>
            <div className="modal-actions admin-delete-confirm-actions">
              <button
                type="button"
                className="action-btn delete-btn"
                onClick={() => void executeDeleteUser(deleteConfirmUser)}
                disabled={Boolean(deletingUserUid)}
              >
                {deletingUserUid ? '삭제 중…' : '삭제하기'}
              </button>
              <button
                type="button"
                className="action-btn cancel-btn"
                onClick={() => setDeleteConfirmUser(null)}
                disabled={Boolean(deletingUserUid)}
              >
                취소
              </button>
            </div>
          </div>
        </div></ModalPortal>
      )}

      {/* 사용자 상세 모달 */}
      {selectedUser && (
        <ModalPortal><div className="modal-overlay admin-modal-overlay" onClick={() => setSelectedUser(null)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>사용자 상세 정보</h2>
              <button className="close-btn" onClick={() => setSelectedUser(null)}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              <div className="user-detail-card">
                <div className="profile-avatar large">
                  {selectedUser.profileImageUrl ? (
                    <img src={selectedUser.profileImageUrl} alt="프로필" />
                  ) : (
                    <User size={48} />
                  )}
                </div>
                <div className="user-detail-info">
                  <h3>{selectedUser.nickname}</h3>
                  <div className="detail-badges">
                    <span className="detail-badge-grade">{displayGradeEmoji(selectedUser)}</span>
                    {showsStrawberryBesideGrade(selectedUser) && (
                      <span className="detail-badge-grade" title="활동 등급과 별개인 딸기 등급">🍓</span>
                    )}
                    <RoleDisplay role={selectedUser.role} />
                  </div>
                </div>
              </div>
              
              <div className="detail-rows">
                <div className="detail-row">
                  <strong>이메일:</strong> 
                  <span>{selectedUser.email}</span>
                </div>
                <div className="detail-row">
                  <strong>비밀번호 초기화</strong>
                  <p className="form-hint">
                    비밀번호를 잊은 회원에게 새 비밀번호를 지정합니다. 변경한 뒤 회원에게 직접 전달해 주세요.
                    {isDeliverableResetEmail(selectedUser.email)
                      ? ' 실제 이메일이 있으면 재설정 메일도 보낼 수 있습니다.'
                      : ' 이 계정은 내부 이메일이라 재설정 메일을 받을 수 없습니다.'}
                  </p>
                  <div className="password-reset-box">
                    <div className="password-field">
                      <input
                        type={showResetPassword ? 'text' : 'password'}
                        className="edit-input"
                        value={resetPasswordDraft}
                        onChange={(e) => setResetPasswordDraft(e.target.value)}
                        placeholder="새 비밀번호 (6자 이상)"
                        autoComplete="new-password"
                        maxLength={128}
                        disabled={passwordResetLoadingUid === selectedUser.uid}
                      />
                      <button
                        type="button"
                        onClick={() => setShowResetPassword((prev) => !prev)}
                        className="admin-password-toggle"
                        aria-label={showResetPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                      >
                        {showResetPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                    <div className="detail-row__actions">
                      <button
                        type="button"
                        className="action-btn cancel-btn"
                        onClick={() => {
                          setResetPasswordDraft(generateTemporaryPassword());
                          setShowResetPassword(true);
                          reportPasswordReset('임시 비밀번호를 만들었습니다. 확인 후 변경을 눌러 주세요.', 'ok');
                        }}
                        disabled={passwordResetLoadingUid === selectedUser.uid}
                      >
                        임시 비밀번호
                      </button>
                      <button
                        type="button"
                        className="action-btn view-btn"
                        onClick={() => {
                          if (!resetPasswordDraft) {
                            reportPasswordReset('복사할 비밀번호를 먼저 입력해 주세요.', 'error');
                            return;
                          }
                          void copyToClipboard(resetPasswordDraft).then((copied) => {
                            reportPasswordReset(
                              copied ? '비밀번호를 복사했습니다.' : '복사에 실패했습니다. 비밀번호를 직접 선택해 복사해 주세요.',
                              copied ? 'ok' : 'error'
                            );
                          });
                        }}
                        disabled={!resetPasswordDraft || passwordResetLoadingUid === selectedUser.uid}
                      >
                        <Copy size={16} />
                        복사
                      </button>
                      <button
                        type="button"
                        className="action-btn save-btn"
                        onClick={() => void handleSetUserPassword(selectedUser)}
                        disabled={passwordResetLoadingUid === selectedUser.uid || resetPasswordDraft.length < 6}
                      >
                        {passwordResetLoadingUid === selectedUser.uid && passwordResetAction === 'set' ? '변경 중...' : '비밀번호 변경'}
                      </button>
                      {isDeliverableResetEmail(selectedUser.email) && (
                        <button
                          type="button"
                          className="action-btn edit-btn"
                          onClick={() => void handleAdminPasswordReset(selectedUser)}
                          disabled={passwordResetLoadingUid === selectedUser.uid}
                        >
                          {passwordResetLoadingUid === selectedUser.uid && passwordResetAction === 'email' ? '발송 중...' : '초기화 메일 발송'}
                        </button>
                      )}
                    </div>
                    {passwordResetMessage && (
                      <span className={`password-reset-feedback${passwordResetTone ? ` password-reset-feedback--${passwordResetTone}` : ''}`}>
                        {passwordResetMessage}
                      </span>
                    )}
                  </div>
                </div>
                <div className="detail-row detail-row--align-center">
                  <strong>가입일:</strong>
                  <div className="detail-row__actions">
                    <input
                      type="date"
                      className="edit-input join-date-input"
                      value={detailJoinDate}
                      onChange={(e) => setDetailJoinDate(e.target.value)}
                    />
                    <button
                      type="button"
                      className="action-btn save-btn"
                      onClick={() => void handleSaveDetailJoinDate()}
                      disabled={savingJoinDate}
                    >
                      {savingJoinDate ? '저장 중...' : '저장'}
                    </button>
                  </div>
                  <span className="edit-date-hint">저장하면 바로 반영되고, 대기 중인 가입일 변경 요청은 취소됩니다.</span>
                </div>
                <div className="detail-row">
                  <strong>활동 기간:</strong> 
                  <span>{calculateActivityDays(selectedUser.createdAt)}일</span>
                </div>
                <div className="detail-row">
                  <strong>UID:</strong> 
                  <span className="uid-text">{selectedUser.uid}</span>
                </div>
                <div className="detail-row">
                  <strong>버스킹 주간 업로드:</strong>
                  <span>
                    {selectedUserBuskingLoading
                      ? '조회 중...'
                      : `${selectedUserBuskingCount ?? 0} / ${selectedUser.evaluationBuskingWeeklyLimit ?? 2}`}
                  </span>
                </div>
                <div className="detail-row">
                  <strong>평가 합격률:</strong>
                  <span>
                    {(() => {
                      const stats = passRateByNickname.get(selectedUser.nickname?.trim() || '');
                      if (!stats || stats.passRate == null) return '이력 없음';
                      return `${formatMemberPassRate(stats)} · 평가 합 ${stats.evalPasses}/불 ${stats.evalFails} · 관리자등록 ${stats.adminDirectPasses}`;
                    })()}
                  </span>
                </div>
                <div className="detail-row detail-row--align-center">
                  <strong>업로드 제한 설정:</strong>
                  <div className="detail-row__actions">
                    <input
                      type="number"
                      min={0}
                      placeholder="기본값: 2"
                      value={buskingLimitInput}
                      onChange={(e) => setBuskingLimitInput(e.target.value)}
                      className="edit-input busking-limit-input--narrow"
                    />
                    <button
                      className="action-btn save-btn"
                      onClick={handleSaveBuskingLimit}
                    >
                      저장
                    </button>
                    <button
                      className="action-btn cancel-btn"
                      onClick={() => setBuskingLimitInput('')}
                      title="기본값(2)으로 복원"
                    >
                      기본값
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div></ModalPortal>
      )}

      {/* 회원 추가 모달 */}
      {showAddUserModal && (
        <ModalPortal><div className="modal-overlay admin-modal-overlay" onClick={() => {
          setShowAddUserModal(false);
          setNewUser({ nickname: '', password: '', grade: GRADE_SYSTEM.CHERRY, role: ROLE_SYSTEM.MEMBER });
          setShowPassword(false);
        }}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>새 회원 추가</h2>
              <button className="close-btn" onClick={() => {
                setShowAddUserModal(false);
                setNewUser({ nickname: '', password: '', grade: GRADE_SYSTEM.CHERRY, role: ROLE_SYSTEM.MEMBER });
                setShowPassword(false);
              }}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-group">
                <label>닉네임 <span className="form-required">*</span></label>
                <input
                  type="text"
                  value={newUser.nickname}
                  onChange={(e) => setNewUser({...newUser, nickname: e.target.value})}
                  placeholder="닉네임을 입력하세요"
                  maxLength={20}
                />
              </div>
              <div className="form-group">
                <label>비밀번호 <span className="form-required">*</span></label>
                <div className="password-field">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={newUser.password}
                    onChange={(e) => setNewUser({...newUser, password: e.target.value})}
                    placeholder="비밀번호를 입력하세요 (최소 6자)"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="admin-password-toggle"
                    aria-label={showPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                <p className="form-hint">
                  최소 6자 이상 입력해주세요
                </p>
              </div>
              <div className="form-group">
                <label>등급</label>
                <select
                  value={newUser.grade}
                  onChange={(e) => setNewUser({...newUser, grade: e.target.value as any})}
                >
                  {GRADES_FOR_ADMIN_SELECT.map(grade => (
                    <option key={grade} value={grade}>
                      {grade} {GRADE_NAMES[grade]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label>역할</label>
                <select
                  value={newUser.role}
                  onChange={(e) => setNewUser({...newUser, role: e.target.value as any})}
                >
                  {ROLE_OPTIONS.map((role) => {
                    const leaderTaken = role === ROLE_SYSTEM.LEADER && !!existingLeader;
                    return (
                      <option key={role} value={role} disabled={leaderTaken}>
                        {role}
                        {leaderTaken ? ' (이미 리더 있음)' : ''}
                      </option>
                    );
                  })}
                </select>
                {existingLeader && (
                  <p className="form-hint">현재 리더: {existingLeader.nickname || '알 수 없음'} (1명만 지정 가능)</p>
                )}
              </div>
              <div className="modal-actions">
                <button onClick={handleAddUser} className="save-btn">
                  회원 추가
                </button>
                <button onClick={() => {
                  setShowAddUserModal(false);
                  setNewUser({ nickname: '', password: '', grade: GRADE_SYSTEM.CHERRY, role: ROLE_SYSTEM.MEMBER });
                  setShowPassword(false);
                }} className="cancel-btn">
                  취소
                </button>
              </div>
            </div>
          </div>
        </div></ModalPortal>
      )}

      {showBulkStrawberryModal && (
        <ModalPortal><div className="modal-overlay admin-modal-overlay" onClick={() => { if (!bulkActionLoading) setShowBulkStrawberryModal(false); }}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>딸기 등급 일괄 부여</h2>
              <button className="close-btn" onClick={() => setShowBulkStrawberryModal(false)} disabled={bulkActionLoading}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              <p className="form-hint">
                체리는 딸기로 졸업하므로 등급이 🍓로 바뀝니다. 사과, 멜론, 수박, 지구, 토성, 태양, 은하가 있으면 자격만 저장하고 닉네임 옆 🍓는 보이지 않습니다. 초승달·별처럼 평가등급이 없으면 🍓를 붙입니다. 이미 딸기가 있는 회원은 건너뜁니다.
              </p>
              <div className="form-group strawberry-scope-options">
                <label>
                  <input
                    type="radio"
                    name="bulk-strawberry-scope"
                    checked={bulkStrawberryScope === 'missing'}
                    onChange={() => setBulkStrawberryScope('missing')}
                    disabled={bulkActionLoading}
                  />{' '}
                  딸기가 없는 전체 회원 ({membersMissingStrawberry.length}명)
                </label>
                <label>
                  <input
                    type="radio"
                    name="bulk-strawberry-scope"
                    checked={bulkStrawberryScope === 'selected'}
                    onChange={() => setBulkStrawberryScope('selected')}
                    disabled={bulkActionLoading || selectedUserUids.length === 0}
                  />{' '}
                  선택한 회원 중 딸기가 없는 회원 ({selectedMembersMissingStrawberry.length}명
                  {selectedUserUids.length === 0 ? ', 선택된 회원 없음' : ''})
                </label>
              </div>
              <div className="modal-actions">
                <button
                  onClick={() => void handleBulkGrantStrawberry()}
                  className="save-btn"
                  disabled={
                    bulkActionLoading ||
                    (bulkStrawberryScope === 'missing'
                      ? membersMissingStrawberry.length === 0
                      : selectedMembersMissingStrawberry.length === 0)
                  }
                >
                  {bulkActionLoading ? '부여 중...' : '딸기 등급 부여'}
                </button>
                <button
                  onClick={() => setShowBulkStrawberryModal(false)}
                  className="cancel-btn"
                  disabled={bulkActionLoading}
                >
                  취소
                </button>
              </div>
            </div>
          </div>
        </div></ModalPortal>
      )}

      {/* 벌크 등급 변경 모달 */}
      {showBulkGradeModal && (
        <ModalPortal><div className="modal-overlay admin-modal-overlay" onClick={() => setShowBulkGradeModal(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>등급 일괄 변경</h2>
              <button className="close-btn" onClick={() => setShowBulkGradeModal(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              <p>선택된 {selectedUserUids.length}명의 등급을 변경합니다.</p>
              <div className="form-group">
                <label>변경할 등급</label>
                <select
                  value={bulkGrade}
                  onChange={(e) => setBulkGrade(e.target.value as any)}
                  className="filter-select"
                >
                  {GRADES_FOR_ADMIN_SELECT.map(grade => (
                    <option key={grade} value={grade}>
                      {grade} {GRADE_NAMES[grade]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="modal-actions">
                <button 
                  onClick={handleBulkGradeChange} 
                  className="save-btn"
                  disabled={bulkActionLoading}
                >
                  {bulkActionLoading ? '처리 중...' : '변경'}
                </button>
                <button 
                  onClick={() => setShowBulkGradeModal(false)} 
                  className="cancel-btn"
                  disabled={bulkActionLoading}
                >
                  취소
                </button>
              </div>
            </div>
          </div>
        </div></ModalPortal>
      )}

      {/* 벌크 역할 변경 모달 */}
      {showBulkRoleModal && (
        <ModalPortal><div className="modal-overlay admin-modal-overlay" onClick={() => setShowBulkRoleModal(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>역할 일괄 변경</h2>
              <button className="close-btn" onClick={() => setShowBulkRoleModal(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              <p>선택된 {selectedUserUids.length}명의 역할을 변경합니다.</p>
              <div className="form-group">
                <label>변경할 역할</label>
                <select
                  value={bulkRole}
                  onChange={(e) => setBulkRole(e.target.value as any)}
                  className="filter-select"
                >
                  {ROLE_OPTIONS.map((role) => {
                    const isLeaderRole = role === ROLE_SYSTEM.LEADER;
                    const soleTargetUid =
                      selectedUserUids.length === 1 ? selectedUserUids[0] : undefined;
                    const leaderBulkInvalid = isLeaderRole && selectedUserUids.length > 1;
                    const leaderTakenByOther =
                      isLeaderRole &&
                      existingLeader &&
                      (!soleTargetUid || existingLeader.uid !== soleTargetUid);
                    const disabled = leaderBulkInvalid || leaderTakenByOther;
                    return (
                      <option key={role} value={role} disabled={disabled}>
                        {role}
                        {leaderBulkInvalid
                          ? ' (1명만 선택)'
                          : leaderTakenByOther
                            ? ' (이미 리더 있음)'
                            : ''}
                      </option>
                    );
                  })}
                </select>
                {bulkRole === ROLE_SYSTEM.LEADER && selectedUserUids.length > 1 && (
                  <p className="form-hint">리더는 한 번에 한 명만 지정할 수 있습니다.</p>
                )}
                {existingLeader && (
                  <p className="form-hint">현재 리더: {existingLeader.nickname || '알 수 없음'}</p>
                )}
              </div>
              <div className="modal-actions">
                <button 
                  onClick={handleBulkRoleChange} 
                  className="save-btn"
                  disabled={bulkActionLoading}
                >
                  {bulkActionLoading ? '처리 중...' : '변경'}
                </button>
                <button 
                  onClick={() => setShowBulkRoleModal(false)} 
                  className="cancel-btn"
                  disabled={bulkActionLoading}
                >
                  취소
                </button>
              </div>
            </div>
          </div>
        </div></ModalPortal>
      )}

      {/* 상태 변경 모달 */}
      {showStatusModal && statusChangeUser && (
        <ModalPortal><div className="modal-overlay admin-modal-overlay" onClick={() => setShowStatusModal(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>사용자 상태 변경</h2>
              <button className="close-btn" onClick={() => setShowStatusModal(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              <div className="user-info-display">
                <h3>{statusChangeUser.nickname}</h3>
                <p>현재 상태: {createStatusDisplay(getUserStatus(statusChangeUser))}</p>
              </div>
              
              <div className="form-group">
                <label>변경할 상태</label>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value as UserStatus)}
                  className="filter-select"
                >
                  {Object.entries(USER_STATUS_LABELS).map(([status, label]) => (
                    <option key={status} value={status}>{label}</option>
                  ))}
                </select>
              </div>
              
              {newStatus === USER_STATUS.SUSPENDED && (
                <>
                  <div className="form-group">
                    <label>정지 기간 (일)</label>
                    <input
                      type="number"
                      min="1"
                      max="365"
                      value={suspensionDays}
                      onChange={(e) => setSuspensionDays(parseInt(e.target.value) || 1)}
                      className="filter-select"
                    />
                  </div>
                  <div className="form-group">
                    <label>정지 사유</label>
                    <textarea
                      value={suspensionReason}
                      onChange={(e) => setSuspensionReason(e.target.value)}
                      className="filter-select"
                      rows={3}
                      placeholder="정지 사유를 입력하세요..."
                    />
                  </div>
                </>
              )}
              
              <div className="modal-actions">
                <button onClick={handleStatusChange} className="save-btn">
                  변경
                </button>
                <button onClick={() => setShowStatusModal(false)} className="cancel-btn">
                  취소
                </button>
              </div>
            </div>
          </div>
        </div></ModalPortal>
      )}

      {rejectTarget && (
        <ModalPortal>
          <div className="modal-overlay admin-modal-overlay" onClick={closeRejectPendingGrade}>
            <div className="modal-content" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h2>변경 요청 반려</h2>
                <button type="button" className="close-btn" onClick={closeRejectPendingGrade} aria-label="닫기">
                  <X size={20} />
                </button>
              </div>
              <div className="modal-body">
                <div className="user-info-display">
                  <h3>{rejectTarget.nickname}</h3>
                  {rejectTarget.pendingGrade && (
                    <p>
                      등급 {rejectTarget.grade} {GRADE_NAMES[rejectTarget.grade] || ''} → {rejectTarget.pendingGrade}{' '}
                      {GRADE_NAMES[rejectTarget.pendingGrade] || ''}
                    </p>
                  )}
                  {rejectTarget.pendingCreatedAt && (
                    <p>
                      가입일 {formatDate(rejectTarget.createdAt)} → {formatDate(rejectTarget.pendingCreatedAt)}
                    </p>
                  )}
                </div>
                <div className="form-group">
                  <label htmlFor="grade-reject-reason">반려 사유</label>
                  <textarea
                    id="grade-reject-reason"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    className="filter-select"
                    rows={4}
                    maxLength={300}
                    placeholder="회원에게 전달할 반려 사유를 입력하세요. 비워 두면 사유 없이 반려됩니다."
                  />
                </div>
                <div className="modal-actions">
                  <button
                    type="button"
                    onClick={() => void handleRejectPendingGrade()}
                    className="grade-approval-btn grade-approval-btn-reject"
                    disabled={rejectingPending}
                  >
                    {rejectingPending ? '처리 중...' : '반려'}
                  </button>
                  <button type="button" onClick={closeRejectPendingGrade} className="cancel-btn" disabled={rejectingPending}>
                    취소
                  </button>
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* 로그 상세 모달 */}
      <LogDetailModal
        log={selectedLog}
        onClose={() => setSelectedLog(null)}
      />
    </div>
  );
};

export default AdminPanel; 