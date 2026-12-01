'use client';

import Image from 'next/image';
import { useEffect, useRef } from 'react';
import { mountAwakening } from './awakeningLighting';
import styles from './AwakeningBanner.module.css';

export default function AwakeningBanner() {
  const stage = useRef<HTMLDivElement>(null);
  const photo = useRef<HTMLImageElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const playback = useRef<ReturnType<typeof mountAwakening> | null>(null);

  useEffect(() => {
    const container = stage.current;
    const image = photo.current;
    const light = canvas.current;
    if (!container || !image || !light) return;

    let disposed = false;
    let pending = true;

    const fallback = () => {
      if (disposed) return;
      pending = false;
      container.dataset.phase = 'static';
    };

    const timer = window.setTimeout(fallback, 6500);
    const ready = typeof image.decode === 'function' ? image.decode() : Promise.resolve();

    void ready
      .then(() => {
        if (!pending || disposed) return;
        pending = false;
        window.clearTimeout(timer);
        playback.current = mountAwakening(container, light, () => {});
      })
      .catch(() => {
        window.clearTimeout(timer);
        fallback();
      });

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      playback.current?.dispose();
      playback.current = null;
    };
  }, []);

  return (
    <figure className={styles.banner} aria-label="빛으로 깨어나는 백도화 인터랙티브 배너">
      <div className={styles.stage} data-awakening="" data-phase="initial" ref={stage}>
        <Image
          className={styles.photo}
          ref={photo}
          src="/image/about-awakening/peach-blossom-original.png"
          alt="따뜻한 한옥 창가의 흰 복숭아꽃과 나뭇가지, 오른쪽 백도화 낙관"
          width={1920}
          height={640}
          priority
          unoptimized
        />
        <div className={styles.openingPoster} aria-hidden="true" />
        <canvas className={styles.openingLight} ref={canvas} aria-hidden="true" />
        <div className={styles.ambientLight} aria-hidden="true" />
      </div>
    </figure>
  );
}
