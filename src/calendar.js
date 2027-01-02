import {TIME, TICK} from './constants.js';
import {tickSpec} from './ticks.js';
import {appState} from './canvas.js';


export function startOfMillenium(t) { return yearFloor(t, 1000); }
export function addMillenia(t, n) { return addYears(t, n * 1000)};

export function startOfCentury(t) { return yearFloor(t, 100); }
export function addCenturies(t, n) { return addYears(t, n * 100)};

export function startOfDecade(t) { return yearFloor(t, 10); }
export function addDecades(t, n) { return addYears(t, n * 10)};

export function startOfYear(t){ const d = new Date(t); d.setUTCMonth(0,1); d.setUTCHours(0,0,0,0); return d.getTime(); }
export function addYears(t, n) {
  if (appState.relChronMode.active && appState.relChronMode.referenceDate != null) return addYearsSafe(t, n);
  const d = new Date(t); d.setUTCFullYear(d.getUTCFullYear()+n); return d.getTime();
}

export function startOfMonth(t){ const d = new Date(t); d.setUTCDate(1); d.setUTCHours(0,0,0,0); return d.getTime(); }
export function addMonths(t, n) {
  if (appState.relChronMode.active && appState.relChronMode.referenceDate != null) return addMonthsSafe(t, n);
  const d = new Date(t); d.setUTCMonth(d.getUTCMonth()+n); return d.getTime();
}

export function startOfDay(t){ const d = new Date(t); d.setUTCHours(0,0,0,0); return d.getTime(); }
export function addDays(t, n){ return t + n * TIME.MS_PER_DAY; }

export function startOfHour(t){ const d = new Date(t); d.setUTCMinutes(0,0,0); return d.getTime(); }
export function addHours(t, n){return t + n * TIME.MS_PER_HOUR; }

export function startOfMinute(t){ const d = new Date(t); d.setUTCSeconds(0,0); return d.getTime(); }
export function addMinutes(t, n){return t + n * TIME.MS_PER_MIN; }


/************************** Format tick labels **************************/

export function formatYear(t) { 
  const y = new Date(t).getUTCFullYear();
  if (y >= 0) return y > 0 && y < 1000 ? `${y.toString()} AD` : y.toString();
  else return `${(y*-1).toString()} BC`;
}

export function formatYearShort(t) { 
  const y = new Date(t).getUTCFullYear();
  return y >= 0 ? y.toString() : `${(y*-1).toString()}`;
}

export function formatYearCirca(t){ return `c ${formatYear(t)}`; }
export function formatMonthYear(t){ return `${formatMonth(t)} ${formatYear(t)}` };
export function formatMonth(t){ return new Date(t).toLocaleString(undefined,{month:'short', timeZone:'UTC'}); }

export function formatDay(t){ return new Date(t).toLocaleString(undefined,{day:'numeric', timeZone:'UTC'}); }
export function formatDayFull(t) {
  const mmmdd = new Date(t).toLocaleString(undefined,{month:'short', day:'numeric', timeZone:'UTC'});
  return `${mmmdd}, ${formatYear(t)}`;
}

export function formatWeekday(t) {
  const y = new Date(t).getUTCFullYear();
  if (y >= 1500) return new Date(t).toLocaleString('en-GB',{weekday:'short', day:'numeric', timeZone:'UTC'});
  return formatDay(t);
}

export function formatWeekdayFull(t) { 
  const y = new Date(t).getUTCFullYear();
  if (y >= 1500) return new Date(t).toLocaleString(undefined,{weekday:'short', year:'numeric', month:'short', day:'numeric', timeZone:'UTC'});
  const d = new Date(t).toLocaleString(undefined,{day:'numeric', month:'short', day:'numeric', timeZone:'UTC'});
  return `${d}, ${formatYear(t)}`;
}

export function formatHour(t){ return new Date(t).toLocaleString(undefined,{hour:'numeric', timeZone:'UTC'}); }

export function formatMinute(t){ const m = "0" + new Date(t).toLocaleString(undefined, {minute:'2-digit', timeZone:'UTC'}); return m.slice(-2); }
export function formatMinuteLong(t){ return new Date(t).toLocaleString(undefined, {hour:'numeric', minute:'2-digit', timeZone:'UTC'}); }

export function formatMinuteWeekday(t) {
  return `${formatWeekdayFull(t)}, ${formatMinuteLong(t)}`;
}

export function formatMinuteFull(t) {
  const hhmm = new Date(t).toLocaleString(undefined, {hour:'numeric', minute:'numeric', timeZone:'UTC'});
  return `${formatDayFull(t)}, ${hhmm}`;
}


/************************** Labels for relative mode **************************/

function getRelChronDate(t, prec) {
  // Return requested (per prec) date components of timestamp t relative to relChron 
  let relBaseT = appState.relChronMode.referenceDate.ts; 
  let relBaseD = new Date(relBaseT);
  const tD = new Date(t);

  const y = fullYearsBetween(relBaseD, tD);
  if (prec === "year") return { y };

  if (y != 0) relBaseT = addYearsSafe(relBaseT, y);  // move date forward y years
  const m = fullMonthsBetween(new Date(relBaseT), tD);
  if (prec === "month") return { m, y };
  if (m != 0) relBaseT = addMonthsSafe(relBaseT, m); // move date forward m months

  // from here we can use timestamp math...
  let d;
  if (t >= relBaseT) d = Math.floor((t - relBaseT) / TIME.MS_PER_DAY);
  else d = Math.ceil((t - relBaseT) / TIME.MS_PER_DAY);

  if (prec === "day") return { d, m, y };

  relBaseT += d * TIME.MS_PER_DAY;  // move date forward d days
  let h;
  if (t >= relBaseT) h = Math.floor((t - relBaseT) / TIME.MS_PER_HOUR);
  else h = Math.ceil((t - relBaseT) / TIME.MS_PER_HOUR);

  if (prec === "hour") return { h, d, m, y };

  relBaseT += h * TIME.MS_PER_HOUR;  // move date forward h hours
  const min = Math.floor((t - relBaseT) / TIME.MS_PER_MIN);
  return { min, h, d, m, y };
}

/*** year ***/

export function formatRelYearNum(t) {
  const y = getRelChronDate(t, "year").y;
  return `${y}`;
}

export function formatRelYearAbbr(t) {
  const y = getRelChronDate(t, "year").y;
  if (y === 0) return TICK.REL_DATE_MARKER;
  return `${y} yr${Math.abs(y) > 1 ? "s" : ""}`;
}

/*** month ***/

export function formatRelMonthNum(t) {
  const m = getRelChronDate(t, "month").m;
  return `${m}`; 
}

export function formatRelMonthAbbr(t) {
  const m = getRelChronDate(t, "month").m;
  if (m === 0) return TICK.REL_DATE_MARKER;
  return `${m} mo${m > 1 ? "s" : ""}`;
}

export function formatRelMonthYear(t) {
  const rd = getRelChronDate(t, "month");
  if (rd.y === 0 && rd.m === 0) return TICK.REL_DATE_MARKER;

  const mLabel = `${rd.m} mo${rd.m > 1 ? "s" : ""}`;
  if (rd.y === 0) return mLabel
  const yLabel = `${rd.y} yr${rd.y > 1 ? "s" : ""}`;
  if (rd.m === 0 || rd.m === 12) return yLabel

  return `${yLabel} ${mLabel}`;
}


/*** day ***/

export function formatRelDayNum(t) {
  const d = getRelChronDate(t, "day").d;
  return `${d}`;
}

export function formatRelDayAbbr(t) {
  const d = getRelChronDate(t, "day").d;
  if (d === 0) return TICK.REL_DATE_MARKER;
  return `${d} day${d > 1 ? "s" : ""}`;
}

export function formatRelDayMonthYear(t) {
  const ym = formatRelMonthYear(t);
  const d = formatRelDayAbbr(t);
  return `${ym === TICK.REL_DATE_MARKER ? "" : ym + " "}${d === TICK.REL_DATE_MARKER ? "" : d}`;
}

/*** hour ***/

export function formatRelHourNum(t) {
  const h = getRelChronDate(t, "hour").h;
  return `${h}`;
}

export function formatRelHourAbbr(t) {
  const h = getRelChronDate(t, "hour").h;
  if (h === 0) return TICK.REL_DATE_MARKER;
  return `${h} hr${h > 1 ? "s" : ""}`;
}

export function formatRelHourDayMonthYear(t) {
  const ymd = formatRelDayMonthYear(t);
  const h = formatRelHourAbbr(t);
  return `${ymd === TICK.REL_DATE_MARKER ? "" : ymd + " "}${h === TICK.REL_DATE_MARKER ? "" : h}`;
}

/*** minute ***/

export function formatRelMinuteNum(t) {
  const m = getRelChronDate(t, "minute").min;
  return `${m}`;
}

export function formatRelMinuteAbbr(t) {
  const m = getRelChronDate(t, "minute").min;
  return `${m} min${m > 1 ? "s" : ""}`;
}

/*** date math functions that use the perserved day-of-month ***/

export function addMonthsSafe(t, n) {
  const result = new Date(t);
  const preferredDay = appState.relChronMode.dayOfMonth;

  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + n);

  const lastDay = new Date(result);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);

  result.setUTCDate(Math.min(preferredDay, lastDay.getUTCDate()));

  return result.getTime();
}

export function addYearsSafe(t, n) {
  const d = new Date(t);
  const preferredDay = appState.relChronMode.dayOfMonth;

  d.setUTCDate(1);
  d.setUTCFullYear(d.getUTCFullYear() + n);

  const lastDay = new Date(d);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);

  d.setUTCDate(Math.min(preferredDay, lastDay.getUTCDate()));

  return d.getTime();
}

export function fullMonthsBetween(d1, d2) {
  let m = (d2.getUTCFullYear() - d1.getUTCFullYear()) * 12
        + d2.getUTCMonth() - d1.getUTCMonth();

  const d = addMonthsSafe(new Date(d1), m);

  if (d2 >= d1 && d > d2) {
    m--;
  } else if (d2 < d1 && d < d2) {
    m++;
  }

  return m;
}

export function fullYearsBetween(d1, d2) {
  let y = d2.getUTCFullYear() - d1.getUTCFullYear();

  const t = addYearsSafe(d1.getTime(), y);

  if (d2 >= d1 && t > d2.getTime()) {
    y--;
  } else if (d2 < d1 && t < d2.getTime()) {
    y++;
  }

  return y;
}


/************************** Utility functions **************************/

export function timeZoneNow(){
  const now = new Date();
  return Date.UTC(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    now.getHours(),
    now.getMinutes(),
    now.getSeconds(),
    now.getMilliseconds()
  );
}

export function yearFloor(t, n) {
  // return beginning of n-year period
  const d = new Date(t);
  const m = Math.floor(d.getUTCFullYear() / n) * n;
  d.setUTCFullYear(m, 0, 1);
  d.setUTCHours(0, 0, 0, 0);
  return d.getTime();
}

export function formatItemDate(compoundDate) {
  // compoundDate = {ts, prec}
  const d = new Date(compoundDate.ts);
  const spec = tickSpec.get(compoundDate.prec);  // tickSpec for that precision
  return spec.panelLabel(d);  // return result from the appropriate function
}

export function formatItemDates(item) {
  if (item.dateSpecification==='point') return formatItemDate(item.date);

  const fFrom = formatItemDate(item.dateFrom);
  let fTo = formatItemDate(item.dateTo);
  
  // look for opportunities to not repeat date portion
  if (['hour', 'minute'].includes(item.dateTo.prec) && 
      ['hour', 'minute'].includes(item.dateFrom.prec) && 
      formatDayFull(item.dateTo.ts)===formatDayFull(item.dateFrom.ts))
    fTo = formatMinuteLong(item.dateTo.ts);
  
  if (fTo === fFrom) return fFrom;

  return `${fFrom ?? "?"} - ${fTo ?? "?"}`;
}

export function tsToIsoString(ts) {
  return new Date(ts).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function isoStringToTs(st) {
  return new Date(st).getTime();
}


/************************** debug **************************/

function logDate(d) {
  console.log(d.toLocaleString(undefined, {year:'numeric', month:'short', day:'numeric', hour:'numeric', minute:'2-digit', timeZone:'UTC'}));
}