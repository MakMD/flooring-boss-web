import { addDays, endOfWeek, format, parseISO, startOfWeek } from "date-fns";
import { calendarDate } from "./calendarView.js";

export function applyProjectDate(query, date) {
  if (date === "undated") return query.is("date", null);
  return date ? query.eq("date", date) : query;
}

export function groupProjects(addresses, today) {
  const undated = [];
  const todayList = [];
  const tomorrowList = [];
  const upcomingMap = {};
  const pastMap = {};

  const todayStr = today;
  const tomorrowStr = format(addDays(calendarDate(today), 1), "yyyy-MM-dd");

  addresses.forEach((item) => {
    if (!item.date) {
      undated.push(item);
      return;
    }

    const itemDateStr = item.date.split("T")[0];
    const dateOnly = parseISO(itemDateStr);
    const todayDate = parseISO(todayStr);

    if (itemDateStr === todayStr) {
      todayList.push(item);
    } else if (itemDateStr === tomorrowStr) {
      tomorrowList.push(item);
    } else if (dateOnly > parseISO(tomorrowStr)) {
      const startChunk = startOfWeek(dateOnly, { weekStartsOn: 1 });
      const endChunk = endOfWeek(dateOnly, { weekStartsOn: 1 });
      const key = startChunk.getTime().toString();

      if (!upcomingMap[key]) {
        upcomingMap[key] = { start: startChunk, end: endChunk, items: [] };
      }
      upcomingMap[key].items.push(item);
    } else if (dateOnly < todayDate) {
      const startChunk = startOfWeek(dateOnly, { weekStartsOn: 1 });
      const endChunk = endOfWeek(dateOnly, { weekStartsOn: 1 });
      const key = startChunk.getTime().toString();

      if (!pastMap[key]) {
        pastMap[key] = { start: startChunk, end: endChunk, items: [] };
      }
      pastMap[key].items.push(item);
    }
  });

  const formatDate = (d) => format(d, "MMM d");

  const sortAndFormat = (map, isPast) =>
    Object.values(map)
      .sort((a, b) => (isPast ? b.start - a.start : a.start - b.start))
      .map((chunk) => ({
        key: chunk.start.getTime(),
      label: `${formatDate(chunk.start)} - ${formatDate(chunk.end)}`,
        items: chunk.items.sort((i1, i2) => {
          const d1 = parseISO(i1.date.split("T")[0]);
          const d2 = parseISO(i2.date.split("T")[0]);
          return isPast ? d2 - d1 : d1 - d2;
        }),
      }));

  return {
    undated,
    today: todayList,
    tomorrow: tomorrowList,
    upcoming: sortAndFormat(upcomingMap, false),
    past: sortAndFormat(pastMap, true),
  };
}
