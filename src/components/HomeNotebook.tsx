import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { signOut } from 'firebase/auth';
import { toast } from 'react-toastify';
import { User, LogOut } from 'lucide-react';
import MemberWorldCupBubble from './MemberWorldCupBubble';
import ManittoBubble from './ManittoBubble';
import ContestSongRequestBubble from './ContestSongRequestBubble';
import GlobalLoadingScreen from './GlobalLoadingScreen';
import LogoCherryRain from './LogoCherryRain';
import { auth } from '../firebase';
import { useUserProfile } from '../contexts/UserProfileContext';
import { useLogoEasterEgg } from '../hooks/useLogoEasterEgg';
import {
  markBoardAsVisited,
  getAllBoardNotificationStatus,
  isPostNewSinceBoardVisit,
} from '../utils/simpleBoardNotification';
import { fetchHomeBoardPreviews, type HomeBoardPreviewMap } from '../utils/homeBoardPreviews';
import HomeNotebookBody from './HomeNotebookBody';
import './home-hero.css';

interface User {
  uid: string;
  email: string;
  nickname?: string;
  role?: string;
  grade?: string;
  profileImageUrl?: string;
  isLoggedIn: boolean;
}

interface BoardItem {
  name: string;
  path: string;
  boardType: 'free' | 'recording' | 'evaluation' | 'feedback' | 'hallOfFame' | 'partner' | 'chorus' | 'newcomer';
  slug: string;
  showLatestPreview?: boolean;
}

const BOARDS: BoardItem[] = [
  { name: '자유게시판', path: '/free', boardType: 'free', slug: 'free', showLatestPreview: true },
  { name: '녹음게시판', path: '/recording', boardType: 'recording', slug: 'recording', showLatestPreview: true },
  { name: '명예의전당', path: '/hall-of-fame', boardType: 'hallOfFame', slug: 'hall-of-fame' },
  { name: '평가게시판', path: '/evaluation', boardType: 'evaluation', slug: 'evaluation', showLatestPreview: true },
  { name: '피드백 게시판', path: '/feedback', boardType: 'feedback', slug: 'feedback', showLatestPreview: true },
  { name: '이어 부르기', path: '/chorus', boardType: 'chorus', slug: 'chorus', showLatestPreview: true },
  { name: '파트너모집', path: '/boards/partner', boardType: 'partner', slug: 'partner', showLatestPreview: true },
  { name: '신입게시판', path: '/newcomer', boardType: 'newcomer', slug: 'newcomer', showLatestPreview: true },
];

const HomeNotebook: React.FC = () => {
  const { profile } = useUserProfile();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [boardNotifications, setBoardNotifications] = useState<any[]>([]);
  const [boardPreviews, setBoardPreviews] = useState<HomeBoardPreviewMap>({});
  const [previewsLoading, setPreviewsLoading] = useState(true);
  const [visitRevision, setVisitRevision] = useState(0);
  const navigate = useNavigate();
  const { isRaining, handleLogoTap, stopRain } = useLogoEasterEgg(profile?.nickname);

  const handleProfileClick = () => {
    navigate('/mypage');
  };

  const handleLogout = async () => {
    if (!window.confirm('로그아웃 하시겠습니까?')) return;
    try {
      await signOut(auth);
      localStorage.removeItem('veryus_user');
      navigate('/login');
    } catch (error) {
      console.error('로그아웃 에러:', error);
      toast.error('로그아웃 중 오류가 발생했습니다.');
    }
  };

  const bumpVisitRevision = () => setVisitRevision((v) => v + 1);

  const navigateToBoard = (board: BoardItem) => {
    if (user?.uid) {
      markBoardAsVisited(user.uid, board.boardType);
      setBoardNotifications(getAllBoardNotificationStatus(user.uid));
      bumpVisitRevision();
    }
    navigate(board.path);
  };

  const loadBoardPreviews = useCallback((silent = false) => {
    if (!silent) setPreviewsLoading(true);
    void fetchHomeBoardPreviews()
      .then(setBoardPreviews)
      .finally(() => setPreviewsLoading(false));
  }, []);

  const getBoardNotification = (boardType: string): boolean => {
    const notification = boardNotifications.find((n) => n.boardType === boardType);
    return notification?.hasNewPosts || false;
  };

  useEffect(() => {
    if (profile) {
      setUser({
        uid: String(profile.uid),
        email: String(profile.email || ''),
        nickname: profile.nickname as string | undefined,
        role: profile.role as string | undefined,
        grade: profile.grade as string | undefined,
        profileImageUrl: profile.profileImageUrl as string | undefined,
        isLoggedIn: true
      });
      setLoading(false);
      return;
    }
    const userString = localStorage.getItem('veryus_user');
    if (userString) {
      try {
        setUser(JSON.parse(userString));
      } catch (error) {
        console.error('사용자 정보 파싱 에러:', error);
      }
    }
    setLoading(false);
  }, [profile]);

  useEffect(() => {
    if (!user?.uid) {
      setBoardNotifications([]);
      return;
    }
    setBoardNotifications(getAllBoardNotificationStatus(user.uid));
  }, [user?.uid]);

  useEffect(() => {
    loadBoardPreviews();
  }, [loadBoardPreviews]);

  useEffect(() => {
    let focusTimer: ReturnType<typeof setTimeout> | undefined;
    const handleFocus = () => {
      if (focusTimer) clearTimeout(focusTimer);
      focusTimer = setTimeout(() => {
        if (user?.uid) {
          setBoardNotifications(getAllBoardNotificationStatus(user.uid));
        }
        loadBoardPreviews(true);
      }, 400);
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      if (focusTimer) clearTimeout(focusTimer);
      window.removeEventListener('focus', handleFocus);
    };
  }, [user?.uid, loadBoardPreviews]);

  if (loading) {
    return <GlobalLoadingScreen message="홈 화면을 불러오는 중..." />;
  }

  return (
    <div className="home-container">
      <header className="home-top-bar">
        <button
          type="button"
          className="home-top-bar__profile"
          onClick={handleProfileClick}
          title="마이페이지"
          aria-label="마이페이지"
        >
          <span className="home-header-profile-avatar">
            {user?.profileImageUrl ? (
              <img src={user.profileImageUrl} alt="" decoding="async" />
            ) : (
              <User size={18} strokeWidth={2.2} aria-hidden />
            )}
          </span>
          {user?.nickname && <span className="home-top-bar__nickname">{user.nickname}</span>}
        </button>
        <button
          type="button"
          className="home-top-bar__logout"
          onClick={handleLogout}
          title="로그아웃"
          aria-label="로그아웃"
        >
          <LogOut size={16} aria-hidden />
          <span className="home-top-bar__logout-label">로그아웃</span>
        </button>
      </header>

      <main className="home-content">
        <section className="logo-section home-hero" aria-label="브랜드">
          <div className="home-hero__brand">
            <img
              src="/veryus_logo.png"
              alt="VERYUS"
              className="logo-image logo-image--tap"
              role="button"
              tabIndex={0}
              onClick={handleLogoTap}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleLogoTap();
                }
              }}
              onError={(e) => {
                const target = e.target as HTMLImageElement;
                target.src = '/veryus-logo.svg';
              }}
            />
            <div className="brand-text">
              <h1 className="home-title">VERYUS</h1>
              <p className="home-slogan">다양한 음악을 우리답게</p>
            </div>
          </div>
          <div className="home-hero__extras">
            <p className="home-hero__extras-label">베리어스 소식</p>
            <div className="home-bubbles">
              <ContestSongRequestBubble user={user} />
              <ManittoBubble user={user} />
              <MemberWorldCupBubble user={user} />
            </div>
          </div>
        </section>

        <section className="boards-section notebook-section notebook-section--index" aria-label="게시판 바로가기">
          <h2 className="notebook-section__title">
            <span className="notebook-section__numeral">I.</span>
            <span>목차</span>
          </h2>
          <nav className="boards-notebook-list" aria-label="게시판 목록">
            {BOARDS.map((board) => {
              const hasNewPosts = getBoardNotification(board.boardType);
              const previews = boardPreviews[board.boardType] ?? [];
              const preview = previews[0];
              const isPreviewNew =
                preview &&
                visitRevision >= 0 &&
                isPostNewSinceBoardVisit(user?.uid, board.boardType, preview.createdAtMs);

              return (
                <div key={board.path} className="notebook-index-group">
                  <button
                    type="button"
                    className="notebook-index-row"
                    onClick={() => navigateToBoard(board)}
                  >
                    <span className="notebook-index-item">{board.name}</span>
                    {board.showLatestPreview && previewsLoading && !previews.length ? (
                      <span className="notebook-index-inline-preview notebook-index-inline-preview--loading" aria-hidden>
                        <span className="notebook-index-preview-skeleton" />
                      </span>
                    ) : preview ? (
                      <span className="notebook-index-inline-preview" aria-hidden>
                        <span className="notebook-index-inline-preview__text">
                          <span className="notebook-index-preview__author">{preview.writerNickname}</span>
                          <span className="notebook-index-preview__title">{preview.title}</span>
                        </span>
                        {isPreviewNew && (
                          <span className="notebook-index-preview__new">NEW</span>
                        )}
                      </span>
                    ) : hasNewPosts ? (
                      <span className="notebook-index-item__dot" aria-label="새 글" />
                    ) : null}
                  </button>
                </div>
              );
            })}
          </nav>
        </section>

        <HomeNotebookBody user={user} />
      </main>
      <LogoCherryRain active={isRaining} onDone={stopRain} />
    </div>
  );
};

export default HomeNotebook;
