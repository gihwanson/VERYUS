import { GRADE_NAMES, GRADE_SYSTEM } from '../components/AdminTypes';

/** 콘테스트에서 멤버가 바로 줄 수 있는 등급. 점수 구간은 쓰지 않는다. */
export const CONTEST_ASSIGNABLE_GRADES = [
  GRADE_SYSTEM.APPLE,
  GRADE_SYSTEM.MELON,
  GRADE_SYSTEM.WATERMELON,
  GRADE_SYSTEM.EARTH,
  GRADE_SYSTEM.SATURN,
  GRADE_SYSTEM.SUN,
] as const;

export function contestAssignableGradeLabel(emoji: string): string {
  const name = GRADE_NAMES[emoji];
  return name ? `${emoji} ${name}` : emoji;
}

export function normalizeContestAssignedGrade(value: unknown): string {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const emoji = raw.split(/\s+/)[0];
  return (CONTEST_ASSIGNABLE_GRADES as readonly string[]).includes(emoji) ? emoji : '';
}

/** 새로 고른 등급이 있으면 그 등급, 예전 점수 기록이면 그 점수에 해당하는 등급 */
export function contestGradeFromStoredVote(data: {
  assignedGrade?: unknown;
  score?: unknown;
}): string {
  const direct = normalizeContestAssignedGrade(data.assignedGrade);
  if (direct) return direct;
  if (data.score === '' || data.score == null) return '';
  const score = Number(data.score);
  if (!Number.isFinite(score)) return '';
  return getContestGradeEmojiFromScore(score);
}

export function contestGradeRank(emoji: string): number {
  return (CONTEST_ASSIGNABLE_GRADES as readonly string[]).indexOf(emoji);
}

/**
 * 평가자 등급 가중치가 가장 큰 부여 등급.
 * 가중치가 같으면 더 낮은 등급을 고른다.
 */
export function pickWeightedContestGrade(
  votes: Array<{ grade: string; weight: number }>
): string {
  const totals = new Map<string, number>();
  for (const vote of votes) {
    if (!vote.grade || !(vote.weight > 0)) continue;
    totals.set(vote.grade, (totals.get(vote.grade) || 0) + vote.weight);
  }
  let best = '';
  let bestWeight = -1;
  for (const grade of CONTEST_ASSIGNABLE_GRADES) {
    const weight = totals.get(grade) || 0;
    if (weight > bestWeight) {
      best = grade;
      bestWeight = weight;
    }
  }
  return best;
}

/** 콘테스트·등급전 점수(0~100) → 등급. 범위 밖이면 빈 문자열 */
export function getContestGradeFromScore(score: number): string {
  if (!Number.isFinite(score) || score < 0 || score > 100) return '';
  const emoji =
    score <= 30
      ? GRADE_SYSTEM.APPLE
      : score <= 60
        ? GRADE_SYSTEM.MELON
        : score <= 70
          ? GRADE_SYSTEM.WATERMELON
          : score <= 80
            ? GRADE_SYSTEM.EARTH
            : score <= 90
              ? GRADE_SYSTEM.SATURN
              : GRADE_SYSTEM.SUN;
  return `${emoji} ${GRADE_NAMES[emoji]}`;
}

/** 적용 점수: 전체평균·중심평균 중 더 낮은 값. 등급을 보수적으로 잡기 위함. */
export function pickApplyContestMean(
  overallMean: number | null | undefined,
  clusterMean: number | null | undefined
): number | null {
  const values = [overallMean, clusterMean].filter(
    (n): n is number => typeof n === 'number' && Number.isFinite(n)
  );
  if (values.length === 0) return null;
  return Math.min(...values);
}

/** 표·좁은 칸용 — 이모지만 (한글명은 title/aria-label에) */
export function getContestGradeEmojiFromScore(score: number): string {
  const full = getContestGradeFromScore(score);
  if (!full) return '';
  const [emoji] = full.split(' ');
  return emoji ?? '';
}
