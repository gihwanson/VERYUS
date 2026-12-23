import { useCallback, useEffect, useRef, useState } from 'react';
import {
  doc,
  deleteField,
  onSnapshot,
  serverTimestamp,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../../../firebase';
import type { SetListData } from '../types';
import {
  canManageBuskingSession,
  type BuskingSessionUser,
} from '../buskingSessionPermissions';
import type { FreeSongLineupItem, FreeSongPerformerStats } from './types';
import { normalizeSubmissions } from './freeSongSubmissionUtils';
import type { FreeSongSubmission } from './types';
import {
  completeFreeSongLineupItemWithStats,
  isFreeSongLineupItemCompleted,
  mutateSetlistFreeSong,
  normalizeLineup,
  removeSubmissionFromState,
  reorderPendingLineup,
  selfWithdrawFromState,
} from './freeSongSetlistMutations';
import {
  createManualLineupId,
  isManualLineupItem,
  type FreeSongManualLineupKind,
} from './freeSongLineupUtils';

export { normalizeLineup } from './freeSongSetlistMutations';

export interface ManualLineupInput {
  kind: FreeSongManualLineupKind;
  title: string;
  members?: string[];
  addedBy: string;
  lyrics?: string;
}

export function useFreeSongLineup(
  setlistId: string | undefined,
  session?: SetListData | null,
  user?: BuskingSessionUser | null
) {
  const [actionLoading, setActionLoading] = useState(false);
  const loadingRef = useRef(false);

  const requireSessionManager = useCallback((): boolean => {
    if (canManageBuskingSession(session, user)) return true;
    alert('본인이 연 버스킹 세션만 수정할 수 있습니다. 리더·너래만 다른 세션을 관리할 수 있습니다.');
    return false;
  }, [session, user]);

  const withLoading = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | false | 'busy'> => {
    if (!setlistId) return false;
    if (loadingRef.current) return 'busy';
    loadingRef.current = true;
    setActionLoading(true);
    try {
      return await fn();
    } catch (error) {
      console.error(error);
      return false as T | false;
    } finally {
      loadingRef.current = false;
      setActionLoading(false);
    }
  }, [setlistId]);

  const saveLineup = useCallback(
    async (lineup: FreeSongLineupItem[], extraFields?: Record<string, unknown>) => {
      if (!setlistId) return false;
      return withLoading(async () => {
        try {
          await updateDoc(doc(db, 'setlists', setlistId), {
            freeSongLineup: normalizeLineup(lineup),
            updatedAt: serverTimestamp(),
            ...extraFields,
          });
          return true;
        } catch (error) {
          console.error('자유곡 순서 저장 실패:', error);
          alert('저장에 실패했습니다. 잠시 후 다시 시도해 주세요.');
          return false;
        }
      });
    },
    [setlistId, withLoading]
  );

  const addToLineup = useCallback(
    async (
      submission: {
        id: string;
        approvedSongId: string;
        title: string;
        members: string[];
        submittedBy: string;
        lyrics?: string;
        kind?: 'approved' | 'duetProposal';
      },
      _currentLineup: FreeSongLineupItem[]
    ) => {
      if (!setlistId) return false;
      if (!requireSessionManager()) return false;
      return withLoading(async () => {
        try {
          const ok = await mutateSetlistFreeSong(setlistId, (state) => {
            if (state.lineup.some((item) => item.submissionId === submission.id)) return null;
            const fresh = state.submissions.find((s) => s.id === submission.id);
            const lyrics = (fresh?.lyrics ?? submission.lyrics ?? '').trim();
            const kind = fresh?.kind === 'duetProposal' || submission.kind === 'duetProposal'
              ? 'duetProposal' as const
              : undefined;
            const next = [
              ...state.lineup,
              {
                submissionId: submission.id,
                approvedSongId: submission.approvedSongId,
                title: submission.title,
                members: submission.members,
                submittedBy: submission.submittedBy,
                order: state.lineup.length,
                ...(kind ? { kind } : {}),
                ...(lyrics ? { lyrics } : {}),
              },
            ];
            return { freeSongLineup: normalizeLineup(next) };
          });
          if (!ok) alert('이미 순서에 추가된 곡입니다.');
          return ok;
        } catch (error) {
          console.error('자유곡 선택 실패:', error);
          alert('곡 선택에 실패했습니다. 잠시 후 다시 시도해 주세요.');
          return false;
        }
      });
    },
    [setlistId, withLoading, requireSessionManager]
  );

  const addManualToLineup = useCallback(
    async (input: ManualLineupInput) => {
      if (!setlistId) return false;
      const title = input.title.trim();
      if (!title) {
        alert('곡 제목을 입력해 주세요.');
        return false;
      }
      if (!requireSessionManager()) return false;

      return withLoading(async () => {
        return mutateSetlistFreeSong(setlistId, (state) => {
          const lyrics = (input.lyrics ?? '').trim();
          const next = [
            ...state.lineup,
            {
              submissionId: createManualLineupId(),
              title,
              members: input.members ?? [],
              submittedBy: input.addedBy,
              kind: input.kind,
              order: state.lineup.length,
              ...(lyrics ? { lyrics } : {}),
            },
          ];
          return { freeSongLineup: normalizeLineup(next) };
        });
      });
    },
    [setlistId, withLoading, requireSessionManager]
  );

  const updateLineupLyrics = useCallback(
    async (submissionId: string, lyricsInput: string) => {
      if (!setlistId) return false;
      const lyrics = lyricsInput.replace(/\r\n/g, '\n').trimEnd();
      return withLoading(async () => {
        const ok = await mutateSetlistFreeSong(setlistId, (state) => {
          const lineIndex = state.lineup.findIndex((row) => row.submissionId === submissionId);
          const subIndex = state.submissions.findIndex((s) => s.id === submissionId);
          if (lineIndex < 0 && subIndex < 0) return null;

          const nextLineup = [...state.lineup];
          if (lineIndex >= 0) {
            const current = nextLineup[lineIndex];
            nextLineup[lineIndex] = lyrics
              ? { ...current, lyrics }
              : (() => {
                  const { lyrics: _removed, ...rest } = current;
                  return rest;
                })();
          }

          const nextSubmissions = [...state.submissions];
          if (subIndex >= 0) {
            const current = nextSubmissions[subIndex];
            nextSubmissions[subIndex] = lyrics
              ? { ...current, lyrics }
              : (() => {
                  const { lyrics: _removed, ...rest } = current;
                  return rest;
                })();
          }

          return {
            freeSongLineup: nextLineup,
            freeSongSubmissions: nextSubmissions,
          };
        });
        if (!ok) {
          alert('가사 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.');
          return false;
        }
        return true;
      });
    },
    [setlistId, withLoading]
  );

  const removeFromLineup = useCallback(
    async (
      submissionId: string,
      _currentLineup: FreeSongLineupItem[],
      _currentSubmissions?: FreeSongSubmission[]
    ) => {
      if (!setlistId) return false;
      if (!requireSessionManager()) return false;
      return withLoading(async () => {
        return mutateSetlistFreeSong(setlistId, (state) => {
          const item = state.lineup.find((row) => row.submissionId === submissionId);
          if (!item) return null;

          if (isManualLineupItem(item)) {
            return {
              freeSongLineup: normalizeLineup(
                state.lineup.filter((row) => row.submissionId !== submissionId)
              ),
            };
          }

          const next = removeSubmissionFromState(state.submissions, state.lineup, submissionId);
          return {
            freeSongSubmissions: next.submissions,
            freeSongLineup: next.lineup,
          };
        });
      });
    },
    [setlistId, withLoading, requireSessionManager]
  );

  const selfWithdrawFromLineup = useCallback(
    async (submissionId: string, withdrawnBy: string) => {
      if (!setlistId) return false;
      return withLoading(async () => {
        const ok = await mutateSetlistFreeSong(setlistId, (state) => {
          const next = selfWithdrawFromState(
            state.submissions,
            state.lineup,
            state.selfWithdrawals,
            submissionId,
            withdrawnBy,
            Timestamp.now()
          );
          if (!next) return null;
          return {
            freeSongSubmissions: next.submissions,
            freeSongLineup: next.lineup,
            freeSongSelfWithdrawals: next.freeSongSelfWithdrawals,
          };
        });
        if (!ok) {
          alert('제거에 실패했습니다. 본인이 포함된 미완료 곡만 제거할 수 있습니다.');
        }
        return ok;
      });
    },
    [setlistId, withLoading]
  );

  const dismissWithdrawalNotice = useCallback(
    async (noticeId: string) => {
      if (!setlistId) return false;
      if (!requireSessionManager()) return false;
      return withLoading(async () => {
        return mutateSetlistFreeSong(setlistId, (state) => {
          const index = state.selfWithdrawals.findIndex((n) => n.id === noticeId && !n.dismissedAt);
          if (index < 0) return null;
          const next = state.selfWithdrawals.map((n, i) =>
            i === index ? { ...n, dismissedAt: Timestamp.now() } : n
          );
          return { freeSongSelfWithdrawals: next };
        });
      });
    },
    [setlistId, withLoading, requireSessionManager]
  );

  const moveLineupItem = useCallback(
    async (submissionId: string, direction: 'up' | 'down', _currentLineup: FreeSongLineupItem[]) => {
      if (!setlistId) return false;
      if (!requireSessionManager()) return false;
      return withLoading(async () => {
        const ok = await mutateSetlistFreeSong(setlistId, (state) => {
          const reordered = reorderPendingLineup(state.lineup, submissionId, direction);
          if (!reordered) return null;
          return { freeSongLineup: reordered };
        });
        return ok;
      });
    },
    [setlistId, withLoading, requireSessionManager]
  );

  const completeLineupItem = useCallback(
    async (
      submissionId: string,
      currentLineup: FreeSongLineupItem[],
      _completedBy: string,
      _currentSubmissions?: FreeSongSubmission[]
    ) => {
      if (!setlistId) return false;

      const items = normalizeLineup(currentLineup);
      const item = items.find((i) => i.submissionId === submissionId);
      if (!item) return false;
      if (item.completedAt) {
        return true;
      }

      const canComplete =
        canManageBuskingSession(session, user) ||
        (item.members ?? []).map((m) => String(m).trim()).includes(_completedBy.trim());
      if (!canComplete) {
        return false;
      }

      const result = await withLoading(async () => {
        return completeFreeSongLineupItemWithStats(setlistId, submissionId, _completedBy);
      });

      if (result === 'busy') {
        return false;
      }

      if (result === 'already_completed' || result === 'ok' || result === 'ok_stats_failed') {
        return true;
      }

      if (result === false) {
        return isFreeSongLineupItemCompleted(setlistId, submissionId);
      }

      return false;
    },
    [setlistId, withLoading, session, user]
  );

  const resetSessionStats = useCallback(
    async (currentLineup: FreeSongLineupItem[] | undefined) => {
      if (!setlistId) return false;
      if (!requireSessionManager()) return false;

      return withLoading(async () => {
        const pendingOnly = normalizeLineup(currentLineup).filter((item) => !item.completedAt);
        await updateDoc(doc(db, 'setlists', setlistId), {
          freeSongLineup: pendingOnly,
          freeSongMemberStats: deleteField(),
          updatedAt: serverTimestamp(),
        });
        return true;
      });
    },
    [setlistId, withLoading, requireSessionManager]
  );

  const removeSubmissionFromLineup = useCallback(
    async (submissionId: string, currentLineup: FreeSongLineupItem[] | undefined) => {
      if (!setlistId || !currentLineup?.some((item) => item.submissionId === submissionId)) {
        return true;
      }
      return removeFromLineup(submissionId, currentLineup);
    },
    [setlistId, removeFromLineup]
  );

  return {
    actionLoading,
    addToLineup,
    addManualToLineup,
    updateLineupLyrics,
    removeFromLineup,
    selfWithdrawFromLineup,
    dismissWithdrawalNotice,
    moveLineupItem,
    completeLineupItem,
    resetSessionStats,
    removeSubmissionFromLineup,
    normalizeLineup,
  };
}

export function useGlobalFreeSongStats() {
  const [globalStats, setGlobalStats] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      doc(db, 'buskingStats', 'freeSong'),
      (snap) => {
        const data = snap.data() as FreeSongPerformerStats | undefined;
        setGlobalStats(data?.performers ?? {});
        setLoading(false);
      },
      (error) => {
        console.error('자유곡 전체 통계 로드 실패:', error);
        setGlobalStats({});
        setLoading(false);
      }
    );
    return () => unsubscribe();
  }, []);

  return { globalStats, loading };
}
