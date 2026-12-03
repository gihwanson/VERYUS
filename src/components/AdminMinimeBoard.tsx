import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import MinimeFigure, { type MinimeHairId, type MinimeOutfitId } from './MinimeFigure';
import './AdminMinimeBoard.css';

type ActivityLink = {
  label: string;
  path: string;
};

const BOARD_LINKS: ActivityLink[] = [
  { label: '자유게시판', path: '/free' },
  { label: '녹음게시판', path: '/recording' },
  { label: '평가게시판', path: '/evaluation' },
  { label: '피드백', path: '/feedback' },
  { label: '이어 부르기', path: '/chorus' },
  { label: '파트너모집', path: '/boards/partner' },
  { label: '신입게시판', path: '/newcomer' },
  { label: '명예의전당', path: '/hall-of-fame' },
];

const TOOL_LINKS: ActivityLink[] = [
  { label: '연습실예약', path: '/practice-room-booking' },
  { label: '합격곡조회', path: '/approved-songs' },
  { label: '연습장', path: '/song-workspace' },
  { label: '버스킹', path: '/setlist' },
  { label: '콘테스트', path: '/contests' },
  { label: '알림', path: '/notifications' },
  { label: '마이페이지', path: '/mypage' },
];

const GENDERS: { id: 'male' | 'female'; label: string; hair: MinimeHairId; outfit: MinimeOutfitId }[] = [
  { id: 'male', label: '남자', hair: 'short', outfit: 'sweater' },
  { id: 'female', label: '여자', hair: 'long', outfit: 'overalls' },
];

const OUTFITS: { id: MinimeOutfitId; label: string }[] = [
  { id: 'sweater', label: '별 니트' },
  { id: 'overalls', label: '멜빵' },
];

const HAIRS: { id: MinimeHairId; label: string }[] = [
  { id: 'short', label: '짧은 머리' },
  { id: 'long', label: '긴 머리' },
];

const ROOMS: { id: string; label: string }[] = [
  { id: 'plain', label: '기본' },
  { id: 'curtain', label: '커튼' },
  { id: 'rug', label: '러그' },
];

function FaceRow<T extends string>({
  label,
  options,
  value,
  onPick,
}: {
  label: string;
  options: { id: T; label: string }[];
  value: T;
  onPick: (id: T) => void;
}) {
  return (
    <div className="minime-board__face-row">
      <span className="minime-board__face-label">{label}</span>
      <div className="minime-board__picker minime-board__picker--inline" role="group" aria-label={label}>
        {options.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`minime-board__pick${value === item.id ? ' is-selected' : ''}`}
            aria-pressed={value === item.id}
            onClick={() => onPick(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const ActivityGroup: React.FC<{ title: string; links: ActivityLink[]; onOpen: (path: string) => void }> = ({
  title,
  links,
  onOpen,
}) => (
  <section className="minime-board__group">
    <h3 className="minime-board__group-title">{title}</h3>
    <div className="minime-board__links">
      {links.map((link) => (
        <button key={link.path} type="button" className="minime-board__link" onClick={() => onOpen(link.path)}>
          {link.label}
        </button>
      ))}
    </div>
  </section>
);

/** 너래만 보는 미니미 메인보드 실험. */
const AdminMinimeBoard: React.FC = () => {
  const navigate = useNavigate();
  const [outfitId, setOutfitId] = useState<MinimeOutfitId>(OUTFITS[0].id);
  const [hairId, setHairId] = useState<MinimeHairId>(HAIRS[0].id);
  const [roomId, setRoomId] = useState(ROOMS[0].id);
  const [openPanel, setOpenPanel] = useState<'closet' | 'room' | null>(null);
  const genderId =
    hairId === 'short' && outfitId === 'sweater' ? 'male' : hairId === 'long' && outfitId === 'overalls' ? 'female' : null;
  const pickGender = (id: 'male' | 'female') => {
    const gender = GENDERS.find((item) => item.id === id);
    if (!gender) return;
    setHairId(gender.hair);
    setOutfitId(gender.outfit);
  };
  const togglePanel = (panel: 'closet' | 'room') => {
    setOpenPanel((current) => (current === panel ? null : panel));
  };

  return (
    <div className="minime-board">
      <header className="minime-board__intro">
        <p className="minime-board__eyebrow">실험</p>
        <h2 className="minime-board__title">미니미 메인보드</h2>
        <p className="minime-board__lead">
          앱을 열면 가장 먼저 나의 미니미가 둥근 무대 위에 서 있는 화면입니다.
        </p>
      </header>

      <div className="minime-board__stage">
        <div
          className={`minime-board__scene${roomId === 'plain' ? '' : ` minime-board__scene--${roomId}`}`}
          role="img"
          aria-label="스포트라이트가 둥근 단상 위의 미니미를 비추고 있습니다."
        >
          <div className="minime-board__beam" aria-hidden />
          <div className="minime-board__beam minime-board__beam--core" aria-hidden />
          <div className="minime-board__lamp" aria-hidden />
          <div className="minime-board__rod" aria-hidden />
          <div className="minime-board__rug" aria-hidden>
            <span className="minime-board__rug-ring" />
          </div>
          <div className="minime-board__platform">
            <div className="minime-board__platform-side" />
            <div className="minime-board__platform-top" />
            <MinimeFigure outfitId={outfitId} hairId={hairId} />
          </div>
        </div>
        <div className="minime-board__dressing">
          <div className="minime-board__gender" role="group" aria-label="성별">
            {GENDERS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`minime-board__dress-button${genderId === item.id ? ' is-selected' : ''}`}
                aria-pressed={genderId === item.id}
                onClick={() => pickGender(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`minime-board__dress-button${openPanel === 'closet' ? ' is-open' : ''}`}
            aria-expanded={openPanel === 'closet'}
            onClick={() => togglePanel('closet')}
          >
            옷장
          </button>
          <button
            type="button"
            className={`minime-board__dress-button${openPanel === 'room' ? ' is-open' : ''}`}
            aria-expanded={openPanel === 'room'}
            onClick={() => togglePanel('room')}
          >
            인테리어
          </button>
        </div>
        {openPanel === 'closet' && (
          <div className="minime-board__face">
            <FaceRow label="머리" options={HAIRS} value={hairId} onPick={setHairId} />
            <FaceRow label="옷" options={OUTFITS} value={outfitId} onPick={setOutfitId} />
          </div>
        )}
        {openPanel === 'room' && (
          <div className="minime-board__picker" role="group" aria-label="인테리어">
            {ROOMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`minime-board__pick${roomId === item.id ? ' is-selected' : ''}`}
                aria-pressed={roomId === item.id}
                onClick={() => setRoomId(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="minime-board__controls">
        <h2 className="minime-board__controls-title">이 화면에서 활동을 고릅니다</h2>
        <ActivityGroup title="게시판" links={BOARD_LINKS} onOpen={navigate} />
        <ActivityGroup title="기능" links={TOOL_LINKS} onOpen={navigate} />
      </div>
    </div>
  );
};

export default AdminMinimeBoard;
