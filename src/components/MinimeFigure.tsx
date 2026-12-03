import './MinimeFigure.css';

export type MinimeOutfitId = 'sweater' | 'overalls';
export type MinimeHairId = 'short' | 'long';

type MinimeFigureProps = {
  outfitId?: MinimeOutfitId;
  hairId?: MinimeHairId;
};

const HEADS: Record<MinimeHairId, string> = {
  short: '/minime/boy-head.png',
  long: '/minime/girl-head.png',
};

const OUTFITS: Record<MinimeOutfitId, string> = {
  sweater: '/minime/boy-outfit.png',
  overalls: '/minime/girl-outfit.png',
};

/** 첨부 스프라이트를 머리·옷 레이어로 겹쳐 단상 위에 세운다. */
const MinimeFigure: React.FC<MinimeFigureProps> = ({ outfitId = 'sweater', hairId = 'short' }) => (
  <div className="minime-figure" aria-hidden>
    <img className="minime-figure__layer" src={OUTFITS[outfitId]} alt="" draggable={false} />
    <img className="minime-figure__layer" src={HEADS[hairId]} alt="" draggable={false} />
  </div>
);

export default MinimeFigure;
