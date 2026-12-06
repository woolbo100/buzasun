"use client";

import { useEffect, useRef } from "react";

type Petal = {
  x: number;
  y: number;
  r: number;
  rot: number;
  rotSpd: number;
  spd: number;
  drift: number;
  wobble: number;
  wobbleSpd: number;
  verticalWobble: number;
  verticalWobbleSpd: number;
  alpha: number;
};

export default function PetalsCanvas({
  color = "#EDE6DA",
  density = 28,
}: {
  color?: string;
  density?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const petalsRef = useRef<Petal[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const resize = () => {
      const parent = canvas.parentElement;
      const w = parent?.clientWidth ?? window.innerWidth;
      const h = parent?.clientHeight ?? 520;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const rand = (min: number, max: number) => min + Math.random() * (max - min);

    const seed = () => {
      const parent = canvas.parentElement;
      const w = parent?.clientWidth ?? window.innerWidth;
      const h = parent?.clientHeight ?? 520;

      petalsRef.current = Array.from({ length: density }, () => ({
        x: rand(0, w),
        y: rand(-h, h),
        r: rand(4, 10), // 작고 섬세한 사이즈
        rot: rand(0, Math.PI * 2),
        rotSpd: rand(-0.008, 0.008), // 기존 대비 느리고 부드러운 회전
        spd: rand(0.15, 0.36), // 기존 대비 한층 여유롭고 서정적인 낙하 속도
        drift: rand(-0.08, 0.12),
        wobble: rand(0, Math.PI * 2),
        wobbleSpd: rand(0.0045, 0.012),
        verticalWobble: rand(0, Math.PI * 2),
        verticalWobbleSpd: rand(0.0022, 0.0065),
        alpha: rand(0.3, 0.6), // 은은한 투명도
      }));
    };

    // 꽃잎 스프라이트 캐시 (사전 렌더링: 매 프레임 무거운 shadowBlur/그라데이션 연산을 없애 속도 10배 향상)
    const baseR = 16;
    const spriteSize = 80;
    const spriteCenterX = 40;
    const spriteCenterY = 35;
    const spriteCanvas = document.createElement("canvas");
    spriteCanvas.width = spriteSize;
    spriteCanvas.height = spriteSize;
    const sCtx = spriteCanvas.getContext("2d");

    if (sCtx) {
      sCtx.save();
      sCtx.translate(spriteCenterX, spriteCenterY);

      // 훨씬 부드러운 외곽선 효과
      sCtx.shadowBlur = 10;
      sCtx.shadowColor = 'rgba(255, 230, 230, 0.35)';
      
      // 꽃잎 그라데이션 (백도화 느낌의 은은한 핑크-화이트)
      const gradient = sCtx.createRadialGradient(0, 0, 0, 0, 0, baseR);
      gradient.addColorStop(0, `rgba(255, 255, 255, 0.95)`); // 중심부 화이트
      gradient.addColorStop(0.5, `rgba(255, 240, 245, 0.75)`); // 연한 핑크
      gradient.addColorStop(1, `rgba(255, 220, 230, 0)`); // 끝부분 소멸

      sCtx.fillStyle = gradient;

      // 하트 모양에 가까운 자연스러운 꽃잎 형태 렌더링
      sCtx.beginPath();
      sCtx.moveTo(0, 0);
      sCtx.bezierCurveTo(-baseR * 1.5, -baseR * 1.5, -baseR * 2, baseR * 0.5, 0, baseR * 1.5);
      sCtx.bezierCurveTo(baseR * 2, baseR * 0.5, baseR * 1.5, -baseR * 1.5, 0, 0);
      sCtx.closePath();
      sCtx.fill();

      // 꽃잎의 얇은 질감을 위한 하이라이트 추가
      sCtx.globalCompositeOperation = 'overlay';
      sCtx.fillStyle = 'rgba(255, 255, 255, 0.25)';
      sCtx.beginPath();
      sCtx.ellipse(-baseR * 0.3, 0, baseR * 0.2, baseR * 0.8, 0.2, 0, Math.PI * 2);
      sCtx.fill();

      sCtx.restore();
    }

    const drawPetal = (p: Petal) => {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = p.alpha;

      const scale = p.r / baseR;
      const drawW = spriteSize * scale;
      const drawH = spriteSize * scale;

      // 사전 렌더링된 고화질 스프라이트를 GPU 고속 복사(drawImage)하여 60fps 유지
      ctx.drawImage(
        spriteCanvas,
        -spriteCenterX * scale,
        -spriteCenterY * scale,
        drawW,
        drawH
      );

      ctx.restore();
    };

    let lastTime = performance.now();

    const tick = (now: number) => {
      // 60Hz(16.67ms) 기준으로 프레임 간 경과 시간을 보정해 120Hz 모바일에서도 PC와 같은 실제 속도를 유지
      const elapsed = now - lastTime;
      lastTime = now;
      const dtScale = Math.min(Math.max(elapsed / (1000 / 60), 0.1), 3);

      const parent = canvas.parentElement;
      const w = parent?.clientWidth ?? window.innerWidth;
      const h = parent?.clientHeight ?? 520;
      const mobileFactor = w < 768 ? 0.78 : 1;
      const step = dtScale * mobileFactor;

      ctx.clearRect(0, 0, w, h);

      for (const p of petalsRef.current) {
        p.wobble += p.wobbleSpd * step;
        p.verticalWobble += p.verticalWobbleSpd * step;
        p.rot += p.rotSpd * step;
        
        // 바람에 살랑거리며 우아하게 흩날리는 이동
        p.x += (p.drift + Math.sin(p.wobble) * 0.52) * step;
        p.y += (p.spd + Math.cos(p.verticalWobble) * 0.19) * step;

        drawPetal(p);

        if (p.y > h + 30) {
          p.y = -30;
          p.x = rand(0, w);
        }
        if (p.x < -30) p.x = w + 30;
        if (p.x > w + 30) p.x = -30;
      }

      rafRef.current = window.requestAnimationFrame(tick);
    };

    const onResize = () => {
      resize();
      seed();
    };

    resize();
    seed();

    if (!prefersReduced) {
      lastTime = performance.now();
      rafRef.current = window.requestAnimationFrame(tick);
    }

    window.addEventListener("resize", onResize);

    return () => {
      window.removeEventListener("resize", onResize);
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    };
  }, [color, density]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
