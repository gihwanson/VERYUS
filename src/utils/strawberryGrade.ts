import { GRADE_SYSTEM } from '../components/AdminTypes';
import { getGradeEmoji } from './gradeDisplay';

/** users 문서에 저장하는 딸기 자격. 활동 등급(grade)과 별개다. */
export const HAS_STRAWBERRY_GRADE_FIELD = 'hasStrawberryGrade';

export function isBlankGrade(grade: string | undefined | null): boolean {
  return !(grade ?? '').trim();
}

export function isStrawberryGrade(grade: string | undefined | null): boolean {
  if (isBlankGrade(grade)) return false;
  return getGradeEmoji(grade) === GRADE_SYSTEM.STRAWBERRY;
}

export function isCherryGrade(grade: string | undefined | null): boolean {
  if (isBlankGrade(grade)) return false;
  return getGradeEmoji(grade) === GRADE_SYSTEM.CHERRY;
}

/** 평가로 받는 활동 등급. 이 등급이 있으면 닉네임 옆에 딸기를 붙이지 않는다. */
const EVALUATION_GRADE_EMOJIS = new Set<string>([
  GRADE_SYSTEM.APPLE,
  GRADE_SYSTEM.MELON,
  GRADE_SYSTEM.WATERMELON,
  GRADE_SYSTEM.EARTH,
  GRADE_SYSTEM.SATURN,
  GRADE_SYSTEM.SUN,
  GRADE_SYSTEM.GALAXY,
]);

export function isEvaluationGrade(grade: string | undefined | null): boolean {
  if (isBlankGrade(grade)) return false;
  return EVALUATION_GRADE_EMOJIS.has(getGradeEmoji(grade));
}

/**
 * 연습실 예약에 필요한 딸기 자격.
 * 현재 등급이 딸기이거나, 별도 필드로 부여된 경우만 인정한다.
 * 등급전으로 사과 이상을 받아도 이 자격이 없으면 false다.
 */
export function userHasStrawberryGrade(
  user: { grade?: string | null; hasStrawberryGrade?: boolean | null } | null | undefined
): boolean {
  if (!user) return false;
  if (user.hasStrawberryGrade === false) return false;
  if (user.hasStrawberryGrade === true) return true;
  return isStrawberryGrade(user.grade);
}

/**
 * 목록에 보여줄 활동 등급.
 * 체리에 딸기 자격이 있으면 졸업으로 보고 🍓만 보여 준다.
 */
export function displayGradeEmoji(
  user: { grade?: string | null; hasStrawberryGrade?: boolean | null } | null | undefined
): string {
  if (!user || isBlankGrade(user.grade)) return '';
  if (user.hasStrawberryGrade === false && isStrawberryGrade(user.grade)) return GRADE_SYSTEM.CHERRY;
  if (user.hasStrawberryGrade === true && isCherryGrade(user.grade)) return GRADE_SYSTEM.STRAWBERRY;
  return getGradeEmoji(user.grade);
}

/**
 * 닉네임 옆에 딸기를 붙일지.
 * 사과·멜론·수박·지구·토성·태양·은하가 있으면 숨긴다.
 * 평가등급이 없으면 딸기 자격이 있을 때 보여 준다.
 */
export function showsStrawberryBesideGrade(
  user: { grade?: string | null; hasStrawberryGrade?: boolean | null } | null | undefined
): boolean {
  if (!userHasStrawberryGrade(user)) return false;
  if (isEvaluationGrade(user?.grade) || isEvaluationGrade(displayGradeEmoji(user))) return false;
  if (isBlankGrade(user?.grade)) return true;
  const shown = displayGradeEmoji(user);
  return !isStrawberryGrade(shown) && !isCherryGrade(shown);
}

/**
 * 활동 등급을 바꿀 때 딸기 자격을 맞춘다.
 * 체리로 돌아가면 자격을 지우고, 딸기로 바꾸거나 이미 자격이 있으면 유지한다.
 */
export function preservedStrawberryUpdate(
  before: { grade?: string | null; hasStrawberryGrade?: boolean | null } | null | undefined,
  nextGrade: string
): { hasStrawberryGrade: boolean } | Record<string, never> {
  if (isCherryGrade(nextGrade)) return { hasStrawberryGrade: false };
  if (userHasStrawberryGrade(before) || isStrawberryGrade(nextGrade)) {
    return { hasStrawberryGrade: true };
  }
  return {};
}

export const PRACTICE_ROOM_STRAWBERRY_BLOCK_MESSAGE =
  '🍓 딸기 등급이 없는 멤버는 연습실을 예약할 수 없습니다.\n\n' +
  '다른 등급을 받아도 딸기 등급이 없으면 예약할 수 없습니다. 설정에서 딸기 등급을 신청해 주세요.';

export const PRACTICE_ROOM_STRAWBERRY_NOTICE =
  '🍓 딸기 등급이 없으면 연습실을 예약할 수 없습니다. 다른 등급을 받아도 딸기가 없으면 예약할 수 없으며, 설정에서 신청할 수 있습니다.';
