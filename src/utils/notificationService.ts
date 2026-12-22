import { addDoc, collection, query, where, getDocs, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';

export interface NotificationData {
  type:
    | 'comment'
    | 'reply'
    | 'like'
    | 'approval'
    | 'rejection'
    | 'rejudge_keep'
    | 'rejudge_remove'
    | 'guestbook'
    | 'guestbook_reply'
    | 'mention'
    | 'new_post'
    | 'partnership'
    | 'partnership_closed'
    | 'partnership_confirmed'
    | 'grade_request_pending'
    | 'grade_change_approved'
    | 'grade_change_rejected'
    | 'approved_song_milestone'
    | 'grade_fx_unlock'
    | 'customer_center_inquiry'
    | 'customer_center_reply'
    | 'email_registration'
    | 'email_re_registration'
    | 'practice_room_stolen'
    | 'mentor_approval_pending';
  toUid: string;
  /** 알림을 보낸 사람의 uid (있으면 자기 자신에게 보내기 방지에 사용) */
  fromUid?: string;
  fromNickname: string;
  postId?: string;
  postTitle?: string;
  postType?: 'free' | 'recording' | 'evaluation' | 'balance' | 'partner' | 'chorus' | 'newcomer';
  commentId?: string;
  message?: string;
  route?: string;
  roomId?: string;
  /** 방명록이 달린 마이페이지 주인 uid — 알림 탭/푸시에서 /mypage/:uid 로 이동 */
  guestbookOwnerUid?: string;
}

export class NotificationService {
  static resolveNotificationRoute(data: {
    type?: string;
    postId?: string;
    postType?: string;
    route?: string;
    roomId?: string;
    guestbookOwnerUid?: string;
  }): string {
    const type = String(data.type || '');
    const postId = String(data.postId || '');
    const postType = String(data.postType || '');
    const roomId = String(data.roomId || '');
    const route = String(data.route || '');

    if (route) {
      if (route === '/anonymous-chat' && roomId) {
        return `/anonymous-chat?roomId=${encodeURIComponent(roomId)}`;
      }
      return route;
    }

    if (
      type === 'anonymous_chat' ||
      type === 'anonymous_chat_ban' ||
      type === 'anonymous_chat_kick'
    ) {
      return roomId ? `/anonymous-chat?roomId=${encodeURIComponent(roomId)}` : '/anonymous-chat';
    }

    if (type === 'grade_request_pending') {
      return '/admin?tab=approvals';
    }

    if (type === 'email_registration' || type === 'email_re_registration') {
      return '/admin?tab=emails';
    }

    if (type === 'approved_song_milestone') {
      return '/hall-of-fame';
    }

    if (type === 'practice_room_stolen') {
      return '/practice-room-booking';
    }

    if (type === 'mentor_approval_pending') {
      return '/mentors';
    }

    if (type === 'grade_fx_unlock') {
      return '/settings';
    }

    if (type === 'guestbook' || type === 'guestbook_reply') {
      const uid = String(data.guestbookOwnerUid || '');
      return uid ? `/mypage/${uid}` : '/mypage';
    }

    if (type === 'partnership' || type === 'partnership_closed' || type === 'partnership_confirmed') {
      return postId ? `/boards/partner/${postId}` : '/boards/partner';
    }

    if (type === 'customer_center_inquiry' || type === 'customer_center_reply') {
      return '/customer-center';
    }

    if (postId && postType) {
      return this.getRouteByPostType(postType, postId);
    }

    if (postId) {
      return `/free/${postId}`;
    }

    return '/notifications';
  }

  /** 푸시/알림 목록에 쓰는 게시판 짧은 이름 */
  static boardLabel(postType?: string): string {
    const labels: Record<string, string> = {
      free: '자유',
      recording: '녹음',
      evaluation: '평가',
      balance: '밸런스',
      partner: '파트너',
      chorus: '이어부르기',
      newcomer: '신입',
      home: '메인'
    };
    return labels[postType || ''] || '게시판';
  }

  static clampText(text: string, maxChars: number): string {
    const t = text.replace(/\s+/g, ' ').trim();
    if (!t) return '';
    if (t.length <= maxChars) return t;
    return `${t.slice(0, Math.max(0, maxChars - 1))}…`;
  }

  /** 댓글 알림 본문 (비밀 댓글이면 내용 미포함) */
  static buildCommentMessage(
    fromNickname: string,
    postTitle: string,
    postType: string,
    opts?: { commentPreview?: string; isSecret?: boolean }
  ): string {
    const board = this.boardLabel(postType);
    const title = this.clampText(postTitle || '제목 없음', 40);
    if (opts?.isSecret) {
      return `[${board}]「${title}」에 ${fromNickname}님이 비밀 댓글을 남겼습니다.`;
    }
    if (opts?.commentPreview) {
      const prev = this.clampText(opts.commentPreview, 72);
      return `[${board}]「${title}」— ${fromNickname}님: ${prev}`;
    }
    return `[${board}]「${title}」에 ${fromNickname}님이 댓글을 남겼습니다.`;
  }

  /** 답글 알림 본문 */
  static buildReplyMessage(
    fromNickname: string,
    postTitle: string,
    postType: string,
    opts?: { replyPreview?: string; isSecret?: boolean }
  ): string {
    const board = this.boardLabel(postType);
    const title = this.clampText(postTitle || '제목 없음', 36);
    if (opts?.isSecret) {
      return `[${board}]「${title}」글의 내 댓글에 ${fromNickname}님이 비밀 답글을 남겼습니다.`;
    }
    if (opts?.replyPreview) {
      const prev = this.clampText(opts.replyPreview, 64);
      return `[${board}]「${title}」— ${fromNickname}님의 답글: ${prev}`;
    }
    return `[${board}]「${title}」글의 내 댓글에 ${fromNickname}님이 답글을 남겼습니다.`;
  }

  /** 댓글 좋아요 알림 본문 */
  static buildCommentLikeMessage(
    fromNickname: string,
    postTitle: string,
    postType: string,
    commentPreview: string
  ): string {
    const board = this.boardLabel(postType);
    const title = this.clampText(postTitle || '제목 없음', 32);
    const prev = this.clampText(commentPreview, 36);
    return `[${board}]「${title}」의 댓글「${prev}」에 ${fromNickname}님이 좋아요를 눌렀습니다.`;
  }

  /** @멘션 알림 본문 */
  static buildMentionMessage(
    fromNickname: string,
    postTitle: string,
    postType: string,
    opts?: { commentPreview?: string }
  ): string {
    const board = this.boardLabel(postType);
    const title = this.clampText(postTitle || '제목 없음', 36);
    if (opts?.commentPreview) {
      const prev = this.clampText(opts.commentPreview, 64);
      return `[${board}]「${title}」— ${fromNickname}님이 회원님을 언급했습니다: ${prev}`;
    }
    return `[${board}]「${title}」에서 ${fromNickname}님이 회원님을 언급했습니다.`;
  }

  // 게시판 타입별 라우팅
  static getRouteByPostType(postType: string, postId: string): string {
    const routes: Record<string, string> = {
      'free': `/free/${postId}`,
      'recording': `/recording/${postId}`,
      'evaluation': `/evaluation/${postId}`,
      'balance': `/balance/${postId}`,
      'partner': `/boards/partner/${postId}`,
      'chorus': `/chorus/${postId}`,
      'newcomer': `/newcomer/${postId}`,
      'home': '/'
    };
    return routes[postType] || `/free/${postId}`;
  }

  // 알림 메시지 생성
  static getNotificationMessage(type: string): string {
    const messages: Record<string, string> = {
      'comment': '내 게시글에 댓글이 달렸습니다.',
      'reply': '내 댓글에 답글이 달렸습니다.',
      'like': '내 게시글을 좋아합니다.',
      'approval': '내 게시글이 합격되었습니다.',
      'rejection': '내 게시글이 불합격되었습니다.',
      'rejudge_keep': '재심사에서 합격곡 유지로 판정되었습니다.',
      'rejudge_remove': '재심사에서 합격곡 삭제로 판정되었습니다.',
      'guestbook': '방명록에 메시지를 남겼습니다.',
      'guestbook_reply': '방명록 글에 답글이 달렸습니다.',
      'mention': '댓글에서 나를 언급했습니다.',
      'new_post': '새 게시글이 작성되었습니다.',
      'partnership': '파트너 신청이 있습니다.',
      'partnership_closed': '지원한 파트너 모집이 완료되었습니다.',
      'partnership_confirmed': '파트너로 확정되셨습니다!',
      grade_request_pending: '등급 변경 승인 요청이 있습니다.',
      grade_change_approved: '등급 변경 요청이 승인되었습니다.',
      grade_change_rejected: '등급 변경 요청이 반려되었습니다.',
      approved_song_milestone: '회원이 합격곡 마일스톤을 달성했습니다.',
      grade_fx_unlock: '등급 특수효과 스킨을 획득했습니다.',
      anonymous_chat_ban: '익명채팅방 퇴장 안내가 도착했습니다.',
      anonymous_chat_kick: '익명채팅방에서보내졌습니다.',
      customer_center_inquiry: '고객센터에 새 문의가 접수되었습니다.',
      customer_center_reply: '고객센터에서 답변이 도착했습니다.',
      email_registration: '새 회원 가입 이력이 등록되었습니다.',
      email_re_registration: '이전에 사용된 이메일로 재가입이 감지되었습니다.',
      practice_room_stolen: '연습실 대기 예약이 우선권에 의해 변경되었습니다.',
      mentor_approval_pending: '멘토·멘티 승인 대기가 있습니다.'
    };
    return messages[type] || '새 알림이 있습니다.';
  }

  // 중복 알림 체크 (같은 사용자가 같은 게시글에 연속으로 댓글 달 때 등)
  static async checkDuplicateNotification(data: NotificationData): Promise<boolean> {
    try {
      const now = new Date();
      const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000); // 5분 전

      // 단순화된 쿼리 - 인덱스 오류 방지
      const q = query(
        collection(db, 'notifications'),
        where('toUid', '==', data.toUid),
        where('fromNickname', '==', data.fromNickname),
        where('type', '==', data.type)
      );

      const snapshot = await getDocs(q);
      
      // 클라이언트 사이드에서 시간 및 postId 필터링
      const recentNotifications = snapshot.docs.filter(doc => {
        const notificationData = doc.data();
        const createdAt = notificationData.createdAt?.toDate();
        const isRecent = createdAt && createdAt > fiveMinutesAgo;
        const isSamePost = notificationData.postId === (data.postId || '');
        if (!isRecent || !isSamePost) return false;

        if (data.type === 'reply') {
          return notificationData.commentId === (data.commentId || '');
        }
        if (data.type === 'like' && data.commentId) {
          return notificationData.commentId === data.commentId;
        }
        if (data.type === 'like') {
          return !notificationData.commentId;
        }
        return true;
      });

      return recentNotifications.length > 0; // 중복이면 true
    } catch (error) {
      console.error('중복 알림 체크 실패:', error);
      return false; // 체크 실패 시 알림 생성 허용
    }
  }

  /** 스킨 획득 알림 — 동일 postId면 시간 무관 영구 중복 */
  static async hasSkinUnlockNotification(toUid: string, postId: string): Promise<boolean> {
    if (!toUid || !postId) return false;
    try {
      const q = query(
        collection(db, 'notifications'),
        where('toUid', '==', toUid),
        where('type', '==', 'grade_fx_unlock')
      );
      const snapshot = await getDocs(q);
      return snapshot.docs.some((d) => d.data().postId === postId);
    } catch (error) {
      console.error('스킨 해금 알림 중복 체크 실패:', error);
      return false;
    }
  }

  // 알림 생성
  static async createNotification(data: NotificationData): Promise<boolean> {
    try {
      console.info('[notify] createNotification:start', {
        type: data.type,
        toUid: data.toUid,
        fromUid: data.fromUid,
        postId: data.postId
      });
      // 자기 자신에게는 알림 보내지 않음
      if (data.fromUid && data.toUid === data.fromUid) {
        console.info('[notify] skipped:self-notification', { toUid: data.toUid, fromUid: data.fromUid });
        return false;
      }

      // 스킨 획득: 같은 스킨(postId)은 한 번만
      if (data.type === 'grade_fx_unlock' && data.postId) {
        const already = await this.hasSkinUnlockNotification(data.toUid, data.postId);
        if (already) {
          console.info('[notify] skipped:skin-unlock-duplicate', {
            toUid: data.toUid,
            postId: data.postId
          });
          return false;
        }
      }

      // 중복 알림 체크: 답글/좋아요만 (댓글은 같은 글에 여러 번 달 수 있어 매번 알림이 가야 함)
      if (['reply', 'like'].includes(data.type)) {
        const isDuplicate = await this.checkDuplicateNotification(data);
        if (isDuplicate) {
          console.info('[notify] skipped:duplicate', {
            type: data.type,
            toUid: data.toUid,
            postId: data.postId,
            commentId: data.commentId
          });
          return false;
        }
      }

      // 알림 데이터 생성
      const notificationDoc = {
        ...data,
        route: data.route || this.resolveNotificationRoute(data),
        message: data.message || this.getNotificationMessage(data.type),
        createdAt: serverTimestamp(),
        isRead: false
      };

      await addDoc(collection(db, 'notifications'), notificationDoc);
      console.info('[notify] createNotification:success', {
        type: data.type,
        toUid: data.toUid,
        postId: data.postId
      });
      return true;
    } catch (error) {
      console.error('알림 생성 실패:', error);
      return false;
    }
  }

  // 특정 타입의 알림 생성 헬퍼 함수들
  static async createCommentNotification(
    toUid: string,
    fromUid: string,
    fromNickname: string,
    postId: string,
    postTitle: string,
    postType: string = 'free',
    opts?: { commentPreview?: string; isSecret?: boolean }
  ) {
    const message = this.buildCommentMessage(fromNickname, postTitle, postType, opts);
    return this.createNotification({
      type: 'comment',
      toUid,
      fromUid,
      fromNickname,
      postId,
      postTitle,
      postType: postType as any,
      message
    });
  }

  static async createReplyNotification(
    toUid: string,
    fromUid: string,
    fromNickname: string,
    postId: string,
    postTitle: string,
    commentId: string,
    postType: string = 'free',
    opts?: { replyPreview?: string; isSecret?: boolean }
  ) {
    const message = this.buildReplyMessage(fromNickname, postTitle, postType, opts);
    return this.createNotification({
      type: 'reply',
      toUid,
      fromUid,
      fromNickname,
      postId,
      postTitle,
      commentId,
      postType: postType as any,
      message
    });
  }

  static async createMentionNotification(
    toUid: string,
    fromUid: string,
    fromNickname: string,
    postId: string,
    postTitle: string,
    postType: string = 'free',
    opts?: { commentId?: string; commentPreview?: string }
  ) {
    const message = this.buildMentionMessage(fromNickname, postTitle, postType, {
      commentPreview: opts?.commentPreview
    });
    return this.createNotification({
      type: 'mention',
      toUid,
      fromUid,
      fromNickname,
      postId,
      postTitle,
      commentId: opts?.commentId,
      postType: postType as any,
      message
    });
  }

  static async createLikeNotification(
    toUid: string,
    fromUid: string,
    fromNickname: string,
    postId: string,
    postTitle: string,
    postType: string = 'free',
    commentId?: string,
    commentPreview?: string
  ) {
    const message =
      commentId && commentPreview?.trim()
        ? this.buildCommentLikeMessage(fromNickname, postTitle, postType, commentPreview)
        : `[${this.boardLabel(postType)}]「${this.clampText(postTitle || '', 36)}」에 ${fromNickname}님이 좋아요를 눌렀습니다.`;
    return this.createNotification({
      type: 'like',
      toUid,
      fromUid,
      fromNickname,
      postId,
      postTitle,
      postType: postType as any,
      commentId,
      message
    });
  }

  static async createGuestbookNotification(
    toUid: string,
    fromUid: string,
    fromNickname: string,
    messagePreview?: string,
    guestbookOwnerUid?: string
  ) {
    const message = messagePreview?.trim()
      ? `${fromNickname}님의 방명록: ${this.clampText(messagePreview.trim(), 100)}`
      : `${fromNickname}님이 방명록에 메시지를 남겼습니다.`;
    return this.createNotification({
      type: 'guestbook',
      toUid,
      fromUid,
      fromNickname,
      message,
      guestbookOwnerUid: guestbookOwnerUid || toUid
    });
  }

  /** 방명록 특정 글에 대한 답장 — 원글 작성자(toUid)에게 전달 */
  static async createGuestbookReplyNotification(
    toUid: string,
    fromUid: string,
    fromNickname: string,
    messagePreview?: string,
    guestbookOwnerUid?: string
  ) {
    const message = messagePreview?.trim()
      ? `${fromNickname}님의 방명록 답글: ${this.clampText(messagePreview.trim(), 100)}`
      : `${fromNickname}님이 회원님의 방명록 글에 답글을 남겼습니다.`;
    return this.createNotification({
      type: 'guestbook_reply',
      toUid,
      fromUid,
      fromNickname,
      message,
      guestbookOwnerUid
    });
  }

  static async createApprovalNotification(toUid: string, postId: string, postTitle: string, postType: string = 'evaluation') {
    return this.createNotification({
      type: 'approval',
      toUid,
      fromNickname: '시스템',
      postId,
      postTitle,
      postType: postType as any,
      message: `"${postTitle}" 게시글이 합격되었습니다.`
    });
  }

  static async createRejectionNotification(
    toUid: string,
    postId: string,
    postTitle: string,
    postType: string = 'evaluation',
    rejectionStage?: 'first' | 'second'
  ) {
    const roundText = rejectionStage === 'first' ? '1차 ' : rejectionStage === 'second' ? '2차 ' : '';
    return this.createNotification({
      type: 'rejection',
      toUid,
      fromNickname: '시스템',
      postId,
      postTitle,
      postType: postType as any,
      message: `"${postTitle}" 게시글이 ${roundText}불합격되었습니다.`
    });
  }

  static async createRejudgeKeepNotification(toUid: string, postId: string, postTitle: string, postType: string = 'evaluation') {
    return this.createNotification({
      type: 'rejudge_keep',
      toUid,
      fromNickname: '시스템',
      postId,
      postTitle,
      postType: postType as any,
      message: `"${postTitle}" 재심사 결과 합격곡으로 유지되었습니다.`
    });
  }

  static async createRejudgeRemoveNotification(toUid: string, postId: string, postTitle: string, postType: string = 'evaluation') {
    return this.createNotification({
      type: 'rejudge_remove',
      toUid,
      fromNickname: '시스템',
      postId,
      postTitle,
      postType: postType as any,
      message: `"${postTitle}" 재심사 결과 합격곡에서 삭제되었습니다.`
    });
  }

  static async createPartnershipClosedNotification(
    toUid: string,
    postId: string,
    postTitle: string,
    fromNickname: string,
    fromUid: string
  ) {
    const t = this.clampText(postTitle, 36);
    const message = `${fromNickname}님이 파트너 모집「${t}」를 마감했습니다.`;
    return this.createNotification({
      type: 'partnership_closed',
      toUid,
      fromUid,
      fromNickname,
      postId,
      postTitle,
      postType: 'partner',
      message
    });
  }

  static async createPartnershipConfirmedNotification(
    toUid: string,
    postId: string,
    postTitle: string,
    fromNickname: string,
    fromUid: string
  ) {
    const t = this.clampText(postTitle, 36);
    const message = `「${t}」모집에서 ${fromNickname}님이 회원님을 파트너로 확정했습니다.`;
    return this.createNotification({
      type: 'partnership_confirmed',
      toUid,
      fromUid,
      fromNickname,
      postId,
      postTitle,
      postType: 'partner',
      message
    });
  }

  /** 고객센터 문의·추가 메시지 접수 시 너래에게 알림(푸시 트리거 포함) */
  static async notifyNeraeOfCustomerInquiry(params: {
    fromUid: string;
    senderLabel: string;
    categoryLabel: string;
    messagePreview: string;
    inquiryId?: string;
  }): Promise<void> {
    const { fromUid, senderLabel, categoryLabel, messagePreview, inquiryId } = params;
    try {
      const neraeSnap = await getDocs(
        query(collection(db, 'users'), where('nickname', '==', '너래'))
      );
      const preview = this.clampText(messagePreview, 72);
      const message = `[고객센터] ${categoryLabel} — ${senderLabel}: ${preview}`;

      await Promise.all(
        neraeSnap.docs.map(async (userDoc) => {
          const toUid = userDoc.id;
          if (!toUid || toUid === fromUid) return;
          await this.createNotification({
            type: 'customer_center_inquiry',
            toUid,
            fromUid,
            fromNickname: senderLabel,
            postId: inquiryId,
            postTitle: '고객센터 문의',
            message,
            route: '/customer-center'
          });
        })
      );
    } catch (error) {
      console.error('고객센터 문의 알림(너래) 전송 실패:', error);
    }
  }

  /** 고객센터 답변 시 문의 작성자에게 알림(푸시 트리거 포함) */
  static async notifyMemberOfCustomerCenterReply(params: {
    toUid: string;
    replyPreview?: string;
  }): Promise<void> {
    const { toUid, replyPreview } = params;
    const preview = replyPreview ? this.clampText(replyPreview, 72) : '';
    const message = preview
      ? `고객센터에서 답변이 도착했습니다. — ${preview}`
      : '고객센터에서 답변이 도착했습니다.';
    try {
      await this.createNotification({
        type: 'customer_center_reply',
        toUid,
        fromNickname: 'VERYUS 고객센터',
        postTitle: '고객센터',
        message,
        route: '/customer-center'
      });
    } catch (error) {
      console.error('고객센터 답변 알림 전송 실패:', error);
    }
  }

  /** 등급 변경 승인 대기가 생겼을 때 리더·운영진·너래에게 알림(푸시 트리거 포함) */
  static async notifyStaffOfPendingGradeRequest(params: {
    requesterUid: string;
    requesterNickname: string;
    requestedGrade: string;
  }): Promise<void> {
    const { requesterUid, requesterNickname, requestedGrade } = params;
    try {
      const uidSet = new Set<string>();

      const [leaderSnap, staffSnap, neraeSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), where('role', '==', '리더'))),
        getDocs(query(collection(db, 'users'), where('role', '==', '운영진'))),
        getDocs(query(collection(db, 'users'), where('nickname', '==', '너래')))
      ]);

      leaderSnap.docs.forEach((d) => uidSet.add(d.id));
      staffSnap.docs.forEach((d) => uidSet.add(d.id));
      neraeSnap.docs.forEach((d) => uidSet.add(d.id));

      const message = `${requesterNickname}님이 등급 변경을 요청했습니다. 관리자 패널의 「등급 승인」 탭에서 처리해 주세요.`;
      const postTitle = `요청 등급: ${requestedGrade}`;

      await Promise.all(
        [...uidSet].map(async (toUid) => {
          if (!toUid || toUid === requesterUid) return;
          await this.createNotification({
            type: 'grade_request_pending',
            toUid,
            fromUid: requesterUid,
            fromNickname: requesterNickname,
            postTitle,
            message
          });
        })
      );
    } catch (error) {
      console.error('등급 승인 요청 알림(운영진) 전송 실패:', error);
    }
  }

  /** 이메일 가입 이력 등록 시 리더·운영진·너래에게 알림(푸시 트리거 포함) */
  static async notifyStaffOfEmailRegistration(params: {
    email: string;
    newNickname: string;
    newUid: string;
    isReRegistration?: boolean;
    previousNicknames?: string[];
  }): Promise<void> {
    const {
      email,
      newNickname,
      newUid,
      isReRegistration = false,
      previousNicknames = [],
    } = params;
    try {
      const uidSet = new Set<string>();

      const [leaderSnap, staffSnap, neraeSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), where('role', '==', '리더'))),
        getDocs(query(collection(db, 'users'), where('role', '==', '운영진'))),
        getDocs(query(collection(db, 'users'), where('nickname', '==', '너래')))
      ]);

      leaderSnap.docs.forEach((d) => uidSet.add(d.id));
      staffSnap.docs.forEach((d) => uidSet.add(d.id));
      neraeSnap.docs.forEach((d) => uidSet.add(d.id));

      const type = isReRegistration ? 'email_re_registration' : 'email_registration';
      const postTitle = isReRegistration ? '이메일 재가입' : '신규 가입';
      const message = isReRegistration
        ? `${email} 이메일로 ${newNickname}님이 재가입했습니다. 이전 닉네임: ${
            previousNicknames.length > 0 ? previousNicknames.join(', ') : '(기록 없음)'
          }`
        : `${newNickname}님이 가입했습니다. (${email})`;

      await Promise.all(
        [...uidSet].map(async (toUid) => {
          if (!toUid || toUid === newUid) return;
          await this.createNotification({
            type,
            toUid,
            fromUid: newUid,
            fromNickname: newNickname,
            postTitle,
            message,
            route: '/admin?tab=emails'
          });
        })
      );
    } catch (error) {
      console.error('이메일 가입 이력 알림(운영진) 전송 실패:', error);
    }
  }

  /** @deprecated notifyStaffOfEmailRegistration 사용 */
  static async notifyStaffOfEmailReRegistration(params: {
    email: string;
    newNickname: string;
    newUid: string;
    previousNicknames: string[];
  }): Promise<void> {
    return this.notifyStaffOfEmailRegistration({
      ...params,
      isReRegistration: true,
    });
  }

  /** 회원에게 등급 승인·반려 결과 알림 */
  static async notifyUserGradeRequestResolved(params: {
    toUid: string;
    approved: boolean;
    gradeEmoji?: string;
    gradeName?: string;
    /** 반려 사유. 있으면 회원 알림 문장 뒤에 붙인다 */
    reason?: string;
    joinDateChange?: boolean;
    /** 활동 등급은 유지하고 딸기 자격만 승인·반려 */
    strawberryOnly?: boolean;
    /** 활동 등급 변경과 함께 딸기 자격도 처리 */
    strawberryAlso?: boolean;
  }): Promise<void> {
    const { toUid, approved, gradeEmoji, gradeName, reason, joinDateChange, strawberryOnly, strawberryAlso } = params;
    const label =
      gradeEmoji && gradeName ? `${gradeEmoji} ${gradeName}` : gradeEmoji || gradeName || '';
    const trimmedReason = reason?.trim().replace(/\s+/g, ' ');
    let message: string;
    if (approved && strawberryOnly) {
      message = '딸기 등급이 부여되었습니다. 기존 활동 등급은 유지되며, 연습실 예약이 가능합니다.';
    } else if (approved) {
      message = label
        ? `요청하신 등급으로 변경되었습니다. (${label})`
        : '요청하신 등급으로 변경되었습니다.';
      if (strawberryAlso) message += ' 딸기 등급도 함께 부여되었습니다.';
    } else if (strawberryOnly) {
      message = '딸기 등급 신청이 반려되었습니다. 기존 활동 등급은 유지됩니다.';
    } else if (label && joinDateChange) {
      message = '등급·가입일 변경 요청이 반려되었습니다. 기존 등급과 가입일이 유지됩니다.';
    } else if (joinDateChange && !label) {
      message = '가입일 변경 요청이 반려되었습니다. 기존 가입일이 유지됩니다.';
    } else {
      message = '등급 변경 요청이 반려되었습니다. 프로필에 반영된 등급이 유지됩니다.';
    }
    if (!approved && strawberryAlso && !strawberryOnly) {
      message += ' 딸기 등급 신청도 함께 반려되었습니다.';
    }
    if (!approved && trimmedReason) {
      message += ` 사유: ${trimmedReason}`;
    }
    try {
      await this.createNotification({
        type: approved ? 'grade_change_approved' : 'grade_change_rejected',
        toUid,
        fromNickname: 'VERYUS 운영',
        message
      });
    } catch (e) {
      console.error('등급 승인 결과 알림 실패:', e);
    }
  }

  /** 멘토·멘티가 서로 수락해 너래 승인 대기가 생겼을 때 알림 */
  static async notifyNeraeOfMentorApproval(params: {
    menteeNickname: string;
    mentorNickname: string;
    requestId: string;
  }): Promise<void> {
    const { menteeNickname, mentorNickname, requestId } = params;
    try {
      const neraeSnap = await getDocs(
        query(collection(db, 'users'), where('nickname', '==', '너래'))
      );
      const message = `멘티 ${menteeNickname} · 멘토 ${mentorNickname} 짝이 서로 수락했습니다. 멘토·멘티의 승인 대기에서 확인해 주세요.`;
      await Promise.all(
        neraeSnap.docs.map(async (userDoc) => {
          const toUid = userDoc.id;
          if (!toUid) return;
          await this.createNotification({
            type: 'mentor_approval_pending',
            toUid,
            fromNickname: menteeNickname,
            postId: requestId,
            postTitle: '멘토·멘티 승인',
            message,
            route: '/mentors',
          });
        })
      );
    } catch (error) {
      console.error('멘토 승인 대기 알림(너래) 전송 실패:', error);
    }
  }

  /** 연습실 대기 예약을 우선권으로 빼앗겼을 때 알림 */
  static async notifyPracticeRoomReservationStolen(params: {
    toUid: string;
    fromUid: string;
    fromNickname: string;
    date: string;
    startTime: string;
    endTime?: string;
  }): Promise<boolean> {
    const { toUid, fromUid, fromNickname, date, startTime, endTime } = params;
    const timeLabel = endTime ? `${startTime}~${endTime}` : startTime;
    return this.createNotification({
      type: 'practice_room_stolen',
      toUid,
      fromUid,
      fromNickname,
      message: `${fromNickname}님이 우선권으로 ${date} ${timeLabel} 대기 예약을 가져갔습니다. 다른 시간대로 다시 예약해 주세요.`,
      route: '/practice-room-booking',
    });
  }
} 