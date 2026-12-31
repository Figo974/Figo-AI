import { useEffect, useState } from "react";
import {
  NEW_YEAR_2027_DISMISSAL_KEY,
  dismissNewYear2027,
  isNewYear2027CelebrationDate,
  millisecondsUntilNextLocalMidnight,
  wasNewYear2027Dismissed,
} from "./newYear2027.js";
import "./NewYearCelebration.css";

const CONFETTI_COLORS = ["#ffcf5c", "#ff648d", "#8be9fd", "#b794ff", "#7af0b2", "#ff9f5a"];
const confetti = Array.from({ length: 42 }, (_, index) => ({
  id: index,
  left: `${(index * 37) % 100}%`,
  delay: `${-((index * 7) % 13)}s`,
  duration: `${9 + ((index * 5) % 8)}s`,
  color: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
  rotation: `${(index * 47) % 360}deg`,
  width: `${5 + (index % 4)}px`,
  height: `${9 + (index % 6)}px`,
}));

const floatingEmojis = [
  { emoji: "🎉", left: "8%", delay: "-2s", duration: "8s" },
  { emoji: "✨", left: "23%", delay: "-5s", duration: "9s" },
  { emoji: "🥳", left: "77%", delay: "-1s", duration: "8.5s" },
  { emoji: "🎊", left: "91%", delay: "-6s", duration: "10s" },
];

export default function NewYearCelebration() {
  const [now, setNow] = useState(() => new Date());
  const [dismissed, setDismissed] = useState(wasNewYear2027Dismissed);

  useEffect(() => {
    let midnightTimer;
    const refreshLocalDate = () => {
      setNow(new Date());
      window.clearTimeout(midnightTimer);
      midnightTimer = window.setTimeout(refreshLocalDate, millisecondsUntilNextLocalMidnight() + 50);
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") refreshLocalDate();
    };
    const syncDismissal = (event) => {
      if (event.key === NEW_YEAR_2027_DISMISSAL_KEY) setDismissed(event.newValue === "yes");
    };

    refreshLocalDate();
    const timezoneCheck = window.setInterval(refreshLocalDate, 60_000);
    window.addEventListener("focus", refreshLocalDate);
    window.addEventListener("storage", syncDismissal);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearTimeout(midnightTimer);
      window.clearInterval(timezoneCheck);
      window.removeEventListener("focus", refreshLocalDate);
      window.removeEventListener("storage", syncDismissal);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, []);

  if (!isNewYear2027CelebrationDate(now) || dismissed) return null;

  const closeCelebration = () => {
    dismissNewYear2027();
    setDismissed(true);
  };

  return (
    <div className="new-year-overlay" role="presentation">
      <div className="new-year-sky" aria-hidden="true">
        <span className="new-year-firework new-year-firework--one" />
        <span className="new-year-firework new-year-firework--two" />
        <span className="new-year-firework new-year-firework--three" />
        {confetti.map((piece) => <span key={piece.id} className="new-year-confetti" style={{
          left: piece.left,
          animationDelay: piece.delay,
          animationDuration: piece.duration,
          backgroundColor: piece.color,
          width: piece.width,
          height: piece.height,
          transform: `rotate(${piece.rotation})`,
        }} />)}
        {floatingEmojis.map((item) => <span key={item.emoji} className="new-year-floating-emoji" style={{
          left: item.left,
          animationDelay: item.delay,
          animationDuration: item.duration,
        }}>{item.emoji}</span>)}
      </div>
      <section className="new-year-card" role="dialog" aria-modal="true" aria-labelledby="new-year-title" aria-describedby="new-year-subtitle">
        <button className="new-year-close" type="button" onClick={closeCelebration} aria-label="Close New Year celebration">×</button>
        <div className="new-year-card__sparkle" aria-hidden="true">✨</div>
        <p className="new-year-card__eyebrow">A fresh chapter starts today</p>
        <h1 id="new-year-title">🎉 HAPPY NEW YEAR 2027! 🎉</h1>
        <p id="new-year-subtitle">✨ Welcome to a New Beginning! ✨</p>
        <div className="new-year-card__rule" aria-hidden="true"><span>✦</span><span>✦</span><span>✦</span></div>
        <p className="new-year-card__message">Wishing you bright ideas, bold dreams, and wonderful moments ahead.</p>
        <button className="new-year-continue" type="button" onClick={closeCelebration}>Let’s celebrate</button>
      </section>
    </div>
  );
}
