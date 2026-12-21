import { getGradeEmoji } from './gradeDisplay';
import { getContestEvaluatorVoteWeight } from './contestVoteWeight';
import {
  contestAssignableGradeLabel,
  contestGradeFromStoredVote,
  contestGradeRank,
  pickWeightedContestGrade,
} from './contestGrade';
import {
  computeClusterBreakdownFromWeightedVotes,
  computeWeightedOverallMean,
  type ClusterMeanBreakdown,
  type WeightedScoreVote,
} from './contestScoreAggregation';

export type ContestGradeRecord = {
  evaluator: string;
  target: string;
  score?: number | string;
  assignedGrade?: string;
  comment?: string;
  evaluatorGrade?: string;
  evaluatorRole?: string;
};

export type ContestGradeTally = {
  grade: string;
  votes: number;
  weight: number;
};

export type ParticipantContestVotes = {
  votes: WeightedScoreVote[];
  comments: string[];
  rawVoteCount: number;
  effectiveWeight: number;
  overallMean: number | null;
  clusterMean: number | null;
  clusterBreakdown: ClusterMeanBreakdown;
  appliedGrade: string;
  gradeTally: ContestGradeTally[];
};

export type ContestAggregationContext = {
  byTarget: Record<string, ParticipantContestVotes>;
};

function resolveGradeEmoji(
  grade: ContestGradeRecord,
  evaluatorGradeByNickname: Record<string, string> | undefined
): string {
  if (grade.evaluatorGrade) return getGradeEmoji(grade.evaluatorGrade);
  const fromUser = evaluatorGradeByNickname?.[grade.evaluator];
  return getGradeEmoji(fromUser);
}

function buildVote(
  grade: ContestGradeRecord,
  evaluatorGradeByNickname: Record<string, string> | undefined
): WeightedScoreVote & { assignedGrade: string } {
  const assignedGrade = contestGradeFromStoredVote(grade);
  const score = Number(grade.score);
  const emoji = resolveGradeEmoji(grade, evaluatorGradeByNickname);
  const weight = getContestEvaluatorVoteWeight(emoji);
  return {
    score: Number.isFinite(score) ? score : contestGradeRank(assignedGrade),
    weight,
    evaluator: grade.evaluator,
    evaluatorGradeEmoji: emoji,
    assignedGrade,
    valid: Boolean(assignedGrade),
  };
}

export function buildContestAggregationContext(
  grades: ContestGradeRecord[],
  evaluatorGradeByNickname?: Record<string, string>
): ContestAggregationContext {
  const commentsByTarget: Record<string, string[]> = {};
  const votesByTarget: Record<string, Array<WeightedScoreVote & { assignedGrade: string }>> = {};

  for (const g of grades) {
    if (!votesByTarget[g.target]) votesByTarget[g.target] = [];
    votesByTarget[g.target].push(buildVote(g, evaluatorGradeByNickname));

    if (g.comment) {
      if (!commentsByTarget[g.target]) commentsByTarget[g.target] = [];
      commentsByTarget[g.target].push(g.comment);
    }
  }

  const byTarget: Record<string, ParticipantContestVotes> = {};
  for (const [target, votes] of Object.entries(votesByTarget)) {
    const validVotes = votes.filter((v) => v.valid);
    const effectiveWeight = validVotes.reduce((s, v) => s + v.weight, 0);
    const clusterBreakdown = computeClusterBreakdownFromWeightedVotes(votes);
    const gradeTally: ContestGradeTally[] = [];
    for (const vote of validVotes) {
      const found = gradeTally.find((item) => item.grade === vote.assignedGrade);
      if (found) {
        found.votes += 1;
        found.weight += vote.weight;
      } else if (vote.assignedGrade) {
        gradeTally.push({ grade: vote.assignedGrade, votes: 1, weight: vote.weight });
      }
    }
    byTarget[target] = {
      votes,
      comments: commentsByTarget[target] || [],
      rawVoteCount: votes.length,
      effectiveWeight,
      overallMean: computeWeightedOverallMean(votes),
      clusterMean: clusterBreakdown.clusterMean,
      clusterBreakdown,
      appliedGrade: pickWeightedContestGrade(
        validVotes.map((vote) => ({ grade: vote.assignedGrade, weight: vote.weight }))
      ),
      gradeTally,
    };
  }

  return { byTarget };
}

export type ContestTargetRank = {
  target: string;
  rank: number;
  applyScore: number | null;
  overallMean: number;
};

export function rankContestTargets(ctx: ContestAggregationContext): ContestTargetRank[] {
  return Object.entries(ctx.byTarget)
    .map(([target, data]) => ({
      target,
      applyScore: contestGradeRank(data.appliedGrade),
      overallMean: data.overallMean ?? 0,
    }))
    .sort((a, b) => {
      const aScore = a.applyScore ?? -1;
      const bScore = b.applyScore ?? -1;
      if (bScore !== aScore) return bScore - aScore;
      return b.overallMean - a.overallMean;
    })
    .map((item, index) => ({
      ...item,
      rank: index + 1,
    }));
}

export function computeContestTop3Targets(
  grades: ContestGradeRecord[],
  evaluatorGradeByNickname?: Record<string, string>
): { target: string; avg: number; grade: string }[] {
  const { byTarget } = buildContestAggregationContext(grades, evaluatorGradeByNickname);
  return rankContestTargets({ byTarget })
    .slice(0, 3)
    .map((item) => ({
      target: item.target,
      avg: item.applyScore ?? item.overallMean,
      grade: contestAssignableGradeLabel(byTarget[item.target]?.appliedGrade || ''),
    }));
}
