// setProperty는 케밥 케이스만 받는다. camelCase로 넘기면 글꼴·줄높이가 빠지고
// 복제 상자가 본문 글꼴로 줄을 잡아, 편집 중 색 막대가 가사보다 아래로 밀린다.
const MIRROR_STYLE_PROPS = [
  'direction',
  'box-sizing',
  'width',
  'height',
  'overflow-x',
  'overflow-y',
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'font-style',
  'font-variant',
  'font-weight',
  'font-stretch',
  'font-size',
  'font-size-adjust',
  'line-height',
  'font-family',
  'text-align',
  'text-transform',
  'text-indent',
  'text-decoration',
  'letter-spacing',
  'word-spacing',
  'tab-size',
  '-moz-tab-size',
] as const;

export type TextareaRangeRect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

function createMirror(textarea: HTMLTextAreaElement): HTMLDivElement {
  const mirror = document.createElement('div');
  const style = window.getComputedStyle(textarea);

  for (const prop of MIRROR_STYLE_PROPS) {
    const value = style.getPropertyValue(prop);
    if (value) mirror.style.setProperty(prop, value);
  }

  mirror.style.position = 'absolute';
  mirror.style.visibility = 'hidden';
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.wordWrap = 'break-word';
  mirror.style.overflowWrap = style.overflowWrap;
  mirror.style.wordBreak = style.wordBreak;
  mirror.style.top = '0';
  mirror.style.left = '-9999px';

  return mirror;
}

/** textarea 내 [start, end) 범위의 화면 좌표(스크롤·패딩 반영, editor 기준) */
export function getTextareaRangeRects(
  textarea: HTMLTextAreaElement,
  start: number,
  end: number
): TextareaRangeRect[] {
  if (start >= end) return [];

  const value = textarea.value;
  const clampedStart = Math.max(0, Math.min(start, value.length));
  const clampedEnd = Math.max(clampedStart, Math.min(end, value.length));
  if (clampedStart >= clampedEnd) return [];

  const mirror = createMirror(textarea);
  mirror.textContent = value.substring(0, clampedStart);

  const marker = document.createElement('span');
  marker.textContent = value.substring(clampedStart, clampedEnd) || '\u200b';
  mirror.appendChild(marker);

  document.body.appendChild(mirror);

  // 미러는 화면 밖에 두므로, textarea 위치가 아니라 미러 기준으로 좌표를 잡는다.
  const mirrorRect = mirror.getBoundingClientRect();
  const rects = Array.from(marker.getClientRects())
    .filter((rect) => rect.width > 0 && rect.height > 0)
    .map((rect) => ({
      top: rect.top - mirrorRect.top - textarea.scrollTop,
      left: rect.left - mirrorRect.left - textarea.scrollLeft,
      width: rect.width,
      height: rect.height,
    }));

  document.body.removeChild(mirror);
  return rects;
}
