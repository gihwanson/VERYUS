import React from 'react';
import { Link } from 'react-router-dom';
import './MentorNewsBubble.css';

const MentorNewsBubble: React.FC = () => (
  <Link className="mentor-news-bubble" to="/mentors">
    <span className="mentor-news-bubble__content">
      <span className="mentor-news-bubble__label">새 기능</span>
      <span className="mentor-news-bubble__text">멘토·멘티가 열렸어요</span>
      <span className="mentor-news-bubble__hint">클릭해서 바로가기</span>
    </span>
    <span className="mentor-news-bubble__tail" aria-hidden />
  </Link>
);

export default MentorNewsBubble;
