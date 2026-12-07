import { useEffect, useRef, useState } from "react";
import { format } from "date-fns";
import { uk } from "date-fns/locale";
import { FaChevronLeft, FaChevronRight } from "react-icons/fa";
import { calendarDate } from "../utils/calendarView.js";
import styles from "../Pages/CalendarPage.module.css";

const mobileCarousel = "(max-width: 767px)";

export default function CalendarDayRow({
  dateKey, items, today, showAll, summary, renderItem, overlay,
  edgeNavigation = false, stackOnMobile = false, datePattern = "EEEEEE, d", itemLabel = "проєкти", emptyText = "Немає проєктів за поточними фільтрами.",
}) {
  const grid = useRef(null);
  const [manuallyExpanded, setManuallyExpanded] = useState(false);
  const expanded = showAll || manuallyExpanded;
  const [position, setPosition] = useState({ first: 0, last: 0, current: 1, back: false, next: false });
  const itemIds = items.map(item => item.id).join(",");
  const gridId = "calendar-" + dateKey;
  const date = calendarDate(dateKey);

  useEffect(() => {
    const element = grid.current;
    const measure = () => {
      const mobile = window.matchMedia(mobileCarousel).matches;
      const current = mobile ? Math.round(element.scrollLeft / Math.max(1, element.clientWidth)) + 1 : 1;
      const bounds = element.getBoundingClientRect();
      const visible = [...element.children].map((child, index) => ({ bounds: child.getBoundingClientRect(), index }))
        .filter(child => child.bounds.right > bounds.left + 2 && child.bounds.left < bounds.right - 2);
      const next = {
        first: visible.length ? visible[0].index + 1 : 0,
        last: visible.length ? visible.at(-1).index + 1 : 0,
        current,
        back: element.scrollLeft > 4,
        next: element.scrollLeft + element.clientWidth < element.scrollWidth - 4,
      };
      setPosition(previous => Object.keys(next).every(key => previous[key] === next[key]) ? previous : next);
    };
    element.scrollLeft = 0;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => { observer.disconnect(); element.removeEventListener("scroll", measure); };
  }, [itemIds]);

  const scrollCards = (direction) => {
    const element = grid.current;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
    if (window.matchMedia(mobileCarousel).matches) {
      const current = Math.round(element.scrollLeft / element.clientWidth);
      const target = Math.max(0, Math.min(element.children.length - 1, current + direction));
      element.scrollTo({ left: target * element.clientWidth, behavior });
      return;
    }
    element.scrollBy({ left: direction * element.clientWidth, behavior });
  };

  const allVisible = !position.back && !position.next;
  return (
    <section className={[styles.dayRow, today && styles.today, edgeNavigation && styles.edgeNavigation, stackOnMobile && styles.mobileStack,
      edgeNavigation && [0, 6].includes(date.getDay()) && styles.weekend].filter(Boolean).join(" ")}
      aria-label={format(date, "EEEE, d MMMM yyyy", { locale: uk })}>
      <header className={styles.dayLabel}>
        <h2><time dateTime={dateKey}>{format(date, datePattern, { locale: uk })}</time></h2>
        <span>{summary}</span>
        {today && <small>Сьогодні</small>}
        {!edgeNavigation && !expanded && items.length > 0 && <div className={`${styles.scrollControls} ${allVisible ? styles.allVisible : ""}`}>
          <button type="button" aria-label={`Попередні ${itemLabel} ${dateKey}`}
            aria-controls={gridId} disabled={!position.back} onClick={() => scrollCards(-1)}><FaChevronLeft /></button>
          <span className={styles.desktopCardRange} aria-live="polite" aria-atomic="true">
            {position.first}–{position.last} / {items.length}
          </span>
          <span className={styles.mobileCardPosition} aria-live="polite" aria-atomic="true">
            {position.current} / {items.length}
          </span>
          <button type="button" aria-label={`Наступні ${itemLabel} ${dateKey}`}
            aria-controls={gridId} disabled={!position.next} onClick={() => scrollCards(1)}><FaChevronRight /></button>
        </div>}
        {!showAll && items.length > 1 && <button type="button" className={styles.expandDay} aria-expanded={expanded}
          aria-controls={gridId} onClick={() => setManuallyExpanded(value => !value)}>
          {expanded ? "Згорнути" : "Усі картки (" + items.length + ")"}
        </button>}
      </header>
      <div className={`${styles.dayBody} ${!edgeNavigation && !expanded && position.next ? styles.hasMoreCards : ""}`}>
        <div ref={grid} id={gridId} role="region" aria-label={itemLabel + " " + dateKey}
          className={`${styles.cardsGrid} ${expanded ? styles.expandedCards : ""} ${allVisible ? styles.allVisible : ""}`}
          tabIndex={items.length ? 0 : undefined} onKeyDown={event => {
            if (!expanded && !(stackOnMobile && window.matchMedia(mobileCarousel).matches) &&
                event.target === event.currentTarget && ["ArrowLeft", "ArrowRight"].includes(event.key)) {
              event.preventDefault();
              scrollCards(event.key === "ArrowLeft" ? -1 : 1);
            }
          }}>
          {items.map(renderItem)}
        </div>
        {edgeNavigation && !expanded && position.back && <button type="button" className={`${styles.edgeArrow} ${styles.edgePrevious}`}
          aria-label={`Попередні ${itemLabel} ${dateKey}`} aria-controls={gridId} onClick={() => scrollCards(-1)}><FaChevronLeft /></button>}
        {edgeNavigation && !expanded && position.next && <button type="button" className={`${styles.edgeArrow} ${styles.edgeForward}`}
          aria-label={`Наступні ${itemLabel} ${dateKey}`} aria-controls={gridId} onClick={() => scrollCards(1)}><FaChevronRight /></button>}
        {!edgeNavigation && !expanded && position.next && <button type="button" className={styles.edgeNext}
          aria-label={`Гортати далі ${dateKey}`} onClick={() => scrollCards(1)}><FaChevronRight /></button>}
        {overlay}
        {!items.length && <p className={styles.empty}>{emptyText}</p>}
      </div>
    </section>
  );
}
