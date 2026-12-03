import React from 'react';

const ROW_WIDTHS = ['78%', '64%', '86%', '58%', '72%', '66%'];

type RouteLoadShellProps = {
  /** 화면 낭독용. 눈에 보이는 문구는 두지 않는다. */
  label?: string;
  /** 게시판 목록 안에서만. 페이지 제목 자리는 생략한다. */
  rowsOnly?: boolean;
  /** 앱·홈처럼 화면 전체를 대신할 때 */
  page?: boolean;
};

/**
 * 화면이 비는 대신 글 목록 모양을 남겨 둔다.
 */
const RouteLoadShell: React.FC<RouteLoadShellProps> = ({
  label = '불러오는 중',
  rowsOnly = false,
  page = false,
}) => (
  <div
    className={`route-load-shell${rowsOnly ? ' route-load-shell--rows' : ''}${page ? ' route-load-shell--page' : ''}`}
    role="status"
    aria-live="polite"
    aria-busy="true"
  >
    <span className="route-load-shell__status">{label}</span>
    {!rowsOnly && (
      <div className="route-load-shell__top">
        <div className="route-load-shell__shimmer route-load-shell__shimmer--title" />
        <div className="route-load-shell__shimmer route-load-shell__shimmer--chip" />
      </div>
    )}
    {ROW_WIDTHS.map((width, index) => (
      <div className="route-load-shell__row" key={index}>
        <div className="route-load-shell__shimmer route-load-shell__shimmer--mark" />
        <div className="route-load-shell__row-copy">
          <div className="route-load-shell__shimmer route-load-shell__shimmer--line" style={{ width }} />
          <div className="route-load-shell__shimmer route-load-shell__shimmer--line route-load-shell__shimmer--line-short" />
        </div>
      </div>
    ))}
  </div>
);

export default RouteLoadShell;
