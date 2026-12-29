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

/** 등급전에서 등급을 고를 때 등급 아래에 보여 주는 설명 */
export const CONTEST_ASSIGNABLE_GRADE_DESCRIPTIONS: Record<
  (typeof CONTEST_ASSIGNABLE_GRADES)[number],
  string
> = {
  [GRADE_SYSTEM.APPLE]:
    '음정·박자·호흡 등 기본기를 다져가는 단계로, 곡을 끝까지 안정적으로 부르는 연습이 더 필요한 수준',
  [GRADE_SYSTEM.MELON]:
    '곡을 무리 없이 끝까지 부르고 음정과 박자도 대체로 안정적이지만, 고음·호흡·감정 표현에서 아쉬움이 남는 수준',
  [GRADE_SYSTEM.WATERMELON]:
    '음정·박자·호흡이 안정적이라 버스킹 무대에서 듣기 편하며, 곡 해석과 개성을 더 키워가는 수준',
  [GRADE_SYSTEM.EARTH]:
    '기본기가 탄탄하고 곡의 분위기를 살려 불러서, 듣는 사람이 편안하게 몰입할 수 있는 수준',
  [GRADE_SYSTEM.SATURN]:
    '음색과 표현력이 뚜렷하고 곡을 자기 것으로 소화해 관객의 시선을 끄는, 팀 대표 무대에도 손색없는 수준',
  [GRADE_SYSTEM.SUN]:
    '기본기와 표현력에 더해 듣자마자 기억에 남는 자신만의 매력이 있어, 잘하는 사람들 중에서도 눈에 띄는 수준',
};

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
