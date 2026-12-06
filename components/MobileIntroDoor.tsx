'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';

interface MobileIntroDoorProps {
  onIntroActive?: (active: boolean) => void;
  onCrossfadeStart?: () => void;
  onComplete?: () => void;
}

export default function MobileIntroDoor({
  onIntroActive,
  onCrossfadeStart,
  onComplete,
}: MobileIntroDoorProps) {
  const [shouldShow, setShouldShow] = useState<boolean>(false);
  const [stage, setStage] = useState<'idle' | 'opening' | 'finished'>('idle');
  const timersRef = useRef<number[]>([]);
  const finishedRef = useRef<boolean>(false);

  const doorImgSrc = '/image/baekdohwa-hero-door-mobile.webp';
  const gardenImgSrc = '/image/baekdohwa-hero-garden-mobile.webp';

  const clearAllTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  const unlockScroll = useCallback(() => {
    document.body.style.overflow = '';
    document.documentElement.style.overflow = '';
  }, []);

  const finishIntro = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    clearAllTimers();
    unlockScroll();
    setStage('finished');
    setShouldShow(false);
    onComplete?.();
  }, [clearAllTimers, unlockScroll, onComplete]);

  useEffect(() => {
    const isMobile = window.innerWidth <= 768;
    if (!isMobile) {
      onIntroActive?.(false);
      return;
    }

    let forceIntro = false;
    try {
      const urlParams = new URLSearchParams(window.location.search);
      forceIntro = urlParams.get('intro') === '1' || urlParams.get('door') === '1';
    } catch {
      forceIntro = false;
    }

    // 모션 감소 환경에서는 인트로 오버레이를 생략해 즉시 메인 페이지에 접근 가능하도록 처리
    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced && !forceIntro) {
      onIntroActive?.(false);
      return;
    }

    let hasSeen = false;
    try {
      hasSeen = Boolean(localStorage.getItem('baekdohwa_intro_seen'));
    } catch {
      hasSeen = false;
    }

    const active = !hasSeen || forceIntro;
    if (!active) {
      onIntroActive?.(false);
      return;
    }

    finishedRef.current = false;
    setStage('idle');
    setShouldShow(true);
    onIntroActive?.(true);

    // 인트로 대기 동안 본문 스크롤 잠금
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    // 창호문이 열리기 전에 모바일 창호문과 정원 배경 이미지를 미리 로드
    const preloadDoor = new window.Image();
    preloadDoor.src = doorImgSrc;
    const preloadGarden = new window.Image();
    preloadGarden.src = gardenImgSrc;

    return () => {
      clearAllTimers();
      unlockScroll();
    };
  }, [onIntroActive, clearAllTimers, unlockScroll]);

  // '백도화 매력학당 들어가기' 버튼 클릭 시 좌우 창호문 미닫이 개방
  const handleEnter = () => {
    if (stage !== 'idle') return;

    try {
      localStorage.setItem('baekdohwa_intro_seen', 'true');
    } catch {
      // ignore storage error
    }

    setStage('opening');

    // 문이 좌우로 열리며 정원 배경이 드러나는 시점에 메인 문구와 CTA 부드럽게 등장
    const tHero = window.setTimeout(() => {
      onCrossfadeStart?.();
    }, 350);

    // 문 열림 완료 직후 오버레이 제거 및 스크롤 복구
    const tDone = window.setTimeout(() => {
      finishIntro();
    }, 1200);

    timersRef.current = [tHero, tDone];
  };

  if (!shouldShow || stage === 'finished') {
    return null;
  }

  const isOpening = stage === 'opening';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="백도화 매력학당 인트로"
      className={`fixed inset-0 md:hidden select-none overflow-hidden ${
        isOpening ? 'pointer-events-none' : 'pointer-events-auto'
      }`}
      style={{
        zIndex: 999999,
        height: '100dvh',
        width: '100vw',
      }}
    >
      {/* 창호문 50:50 좌우 미닫이 레이어 (배경은 투명 유지 -> 뒤의 실제 모바일 정원 배경이 그대로 드러남) */}
      <div className="absolute inset-0 w-full h-full overflow-hidden pointer-events-none">
        {/* 왼쪽 창호문 패널 */}
        <div
          className="absolute top-0 bottom-0 left-0 w-1/2 overflow-hidden bg-[#120816]"
          style={{
            transform: isOpening ? 'translateX(-102%)' : 'translateX(0)',
            transition: 'transform 1150ms cubic-bezier(0.65, 0, 0.2, 1)',
            boxShadow: isOpening
              ? '10px 0 28px rgba(10, 5, 20, 0.55)'
              : 'inset -4px 0 14px rgba(10, 5, 20, 0.55)',
            willChange: 'transform',
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={doorImgSrc}
            alt="백도화 창호문 왼쪽"
            onError={finishIntro}
            className="absolute top-0 left-0 h-full object-cover pointer-events-none"
            style={{
              width: '200%',
              maxWidth: 'none',
              objectPosition: 'center center',
            }}
          />
          {/* 중앙 맞물림 음영 */}
          <div
            className="absolute top-0 bottom-0 right-0 w-[3px] pointer-events-none"
            style={{
              background: 'linear-gradient(to left, rgba(15, 5, 8, 0.65), transparent)',
            }}
          />
        </div>

        {/* 오른쪽 창호문 패널 */}
        <div
          className="absolute top-0 bottom-0 right-0 w-1/2 overflow-hidden bg-[#120816]"
          style={{
            transform: isOpening ? 'translateX(102%)' : 'translateX(0)',
            transition: 'transform 1150ms cubic-bezier(0.65, 0, 0.2, 1)',
            boxShadow: isOpening
              ? '-10px 0 28px rgba(10, 5, 20, 0.55)'
              : 'inset 4px 0 14px rgba(10, 5, 20, 0.55)',
            willChange: 'transform',
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={doorImgSrc}
            alt="백도화 창호문 오른쪽"
            onError={finishIntro}
            className="absolute top-0 right-0 h-full object-cover pointer-events-none"
            style={{
              width: '200%',
              maxWidth: 'none',
              objectPosition: 'center center',
            }}
          />
          {/* 중앙 맞물림 음영 */}
          <div
            className="absolute top-0 bottom-0 left-0 w-[3px] pointer-events-none"
            style={{
              background: 'linear-gradient(to right, rgba(15, 5, 8, 0.65), transparent)',
            }}
          />
        </div>
      </div>

      {/* 상단 브랜드 서브 타이틀 */}
      <div className="absolute top-0 left-0 right-0 z-30 pt-9 px-6 text-center pointer-events-none">
        <span
          className={`inline-block text-[11px] tracking-[0.28em] font-light text-[#EBD5CD]/85 uppercase transition-all duration-300 ${
            isOpening ? 'opacity-0 -translate-y-3' : 'opacity-90 translate-y-0'
          }`}
          style={{ textShadow: '0 2px 5px rgba(0,0,0,0.85)' }}
        >
          BAEKDOHWA SECRET ARCHIVE
        </span>
      </div>

      {/* 하단 백도화 시그니처 딥 버건디 입장하기 버튼 */}
      <div className="absolute bottom-9 left-0 right-0 z-30 px-6 w-full max-w-[400px] mx-auto pointer-events-auto">
        <button
          type="button"
          onClick={handleEnter}
          disabled={isOpening}
          aria-label="백도화 매력학당 들어가기"
          className={`w-full py-4 px-6 rounded-[2px] transition-all duration-300 ease-out cursor-pointer active:scale-[0.98] ${
            isOpening
              ? 'opacity-0 translate-y-6 pointer-events-none'
              : 'opacity-100 translate-y-0'
          }`}
          style={{
            background:
              'linear-gradient(135deg, #4E1424 0%, #3B0F1B 50%, #280812 100%)',
            border: '1px solid rgba(220, 180, 170, 0.85)',
            boxShadow:
              '0 4px 20px rgba(59, 15, 27, 0.7), 0 0 16px rgba(212, 178, 167, 0.3), inset 0 0 12px rgba(212, 178, 167, 0.12)',
          }}
        >
          <div className="flex items-center justify-center space-x-2">
            <span
              className="text-[15.5px] font-medium tracking-[0.08em] text-[#F8EFEA]"
              style={{
                fontFamily: "'Noto Sans KR', sans-serif",
                textShadow: '0 1px 3px rgba(0,0,0,0.7)',
              }}
            >
              백도화 매력학당 들어가기
            </span>
            <svg
              className="w-4 h-4 text-[#D4B2A7] translate-y-[-0.5px]"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.8}
                d="M9 5l7 7-7 7"
              />
            </svg>
          </div>
        </button>
      </div>
    </div>
  );
}
