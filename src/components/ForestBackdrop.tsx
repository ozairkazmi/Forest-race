import React, { useEffect, useState } from 'react';

const FOREST_SCENES = [
  {
    src: '/assets/aistudio/1797938516445_efc2fe75.jpg',
    alt: 'Sunlit ancient forest clearing with woodland stream and mossy ferns',
  },
  {
    src: '/assets/aistudio/1797938545315_59e9fbc0.jpg',
    alt: 'Misty beechwood trail beneath tall canopy trees',
  },
  {
    src: '/assets/aistudio/1797938547128_537336ea.jpg',
    alt: 'Moss-covered fallen timber with amber woodland mushrooms and ferns',
  },
];

interface ForestBackdropProps {
  /** Extra darkness for dense modal/lobby views */
  scrim?: 'soft' | 'medium' | 'deep';
}

export const ForestBackdrop: React.FC<ForestBackdropProps> = ({ scrim = 'medium' }) => {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveIndex((idx) => (idx + 1) % FOREST_SCENES.length);
    }, 9500);
    return () => window.clearInterval(timer);
  }, []);

  const overlayClass =
    scrim === 'soft'
      ? 'bg-gradient-to-b from-[#060f0a]/55 via-[#060f0a]/45 to-[#060f0a]/88'
      : scrim === 'deep'
        ? 'bg-gradient-to-b from-[#050c08]/82 via-[#060f0a]/78 to-[#040a07]/94'
        : 'bg-gradient-to-b from-[#060f0a]/68 via-[#060f0a]/62 to-[#050b08]/92';

  return (
    <div
      className="fixed inset-0 z-0 overflow-hidden bg-[#060f0a] pointer-events-none select-none"
      aria-hidden="true"
    >
      {FOREST_SCENES.map((scene, idx) => (
        <img
          key={scene.src}
          src={scene.src}
          alt={scene.alt}
          referrerPolicy="no-referrer"
          className={`absolute inset-0 w-full h-full object-cover animate-ken-burns transition-opacity duration-[1800ms] ease-out ${
            idx === activeIndex ? 'opacity-100' : 'opacity-0'
          }`}
        />
      ))}

      {/* Subtle directional side vignette for strong text contrast on both wide and narrow screens */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_25%,rgba(4,10,7,0.72)_100%)]" />
      <div className={`absolute inset-0 ${overlayClass}`} />
    </div>
  );
};
