import * as Util from './util.js';
import * as Calendar from './calendar.js';
import {DRAW, TICK, TIME} from './constants.js';
import {appState, ctx, screenElements} from './canvas.js';
import {isMouseOver} from './render.js';


/* ------------------- Time hierarchy logic -------------------- */

export const tickSpec = new Map([
  ['minute', { 
      mode: 'minute', 
      zoomOut: 'hour', 
      zoomIn: null, 
      start: Calendar.startOfMinute, 
      step: Calendar.addMinutes, 
      majorLabel: Calendar.formatMinuteLong, 
      cornerLabel: Calendar.formatMinuteWeekday, 
      majorEvery: 60, 
      msPerTick: 1000*60, 
      label: [{minWidth:20, text:Calendar.formatMinute}],
      panelLabel: Calendar.formatMinuteFull,
      inclusive: false
      }],
  ['hour', { 
      mode: 'hour', 
      zoomOut: 'day', 
      zoomIn: 'minute', 
      start: Calendar.startOfHour, 
      step: Calendar.addHours, 
      majorLabel: Calendar.formatWeekday, 
      cornerLabel: Calendar.formatWeekdayFull, 
      majorEvery: 24, 
      msPerTick: 1000*60*60, 
      label: [{minWidth:30, text:Calendar.formatHour}],
      panelLabel: Calendar.formatMinuteFull,
      inclusive: false
      }],
  ['day', {
      mode: 'day',
      zoomOut: 'month',
      zoomIn: 'day', 
      start: Calendar.startOfDay,
      step: Calendar.addDays,
      majorLabel: Calendar.formatMonth,
      cornerLabel: Calendar.formatMonthYear,
      majorEvery: 30,
      msPerTick: 86400000,
      label: [{minWidth:60, text:Calendar.formatWeekday}, {minWidth:20, text:Calendar.formatDay}],
      panelLabel: Calendar.formatDayFull,
      inclusive: true
      }],
  ['month', {
      mode: 'month',
      zoomOut: 'year',
      zoomIn: 'day',
      start: Calendar.startOfMonth,
      step: Calendar.addMonths,
      majorLabel: Calendar.formatYear,
      cornerLabel: Calendar.formatYear,
      majorEvery: 12,
      msPerTick: 86400000*30,
      label: [{minWidth:30, text:Calendar.formatMonth}],
      panelLabel: Calendar.formatMonthYear,
      inclusive: true
    }],
  ['year', { 
      mode: 'year',
      zoomOut: 'decade',
      zoomIn: 'month',
      start: Calendar.startOfYear, 
      step: Calendar.addYears, 
      majorLabel: Calendar.formatYear, 
      cornerLabel: null, 
      majorEvery: 10, 
      msPerTick: 86400000*365, 
      label: [{minWidth:60, text:Calendar.formatYear}, {minWidth:30, text:Calendar.formatYearShort}],
      panelLabel: Calendar.formatYear,
      inclusive: true
    }],
  ['decade', {
      mode: 'decade',
      zoomOut: 'century',
      zoomIn: 'year',
      start: Calendar.startOfDecade,
      step: Calendar.addDecades,
      majorLabel: Calendar.formatYear,
      cornerLabel: null,
      majorEvery: 100,
      msPerTick: 86400000*365*10,
      label: [{minWidth:60, text:Calendar.formatYear}, {minWidth:30, text:Calendar.formatYearShort}],
      panelLabel: Calendar.formatYearCirca,
      inclusive: true
    }],
  ['century', {
      mode: 'century',
      zoomOut: 'millenium',
      zoomIn: 'decade',
      start: Calendar.startOfCentury,
      step: Calendar.addCenturies,
      majorLabel: Calendar.formatYear,
      cornerLabel: null,
      majorEvery: 1000,
      msPerTick: 86400000*365*100,
      label: [{minWidth:60, text:Calendar.formatYear}, {minWidth:30, text:Calendar.formatYearShort}],
      panelLabel: Calendar.formatYearCirca,
      inclusive: true
    }],
  ['millenium', {
      mode: 'millenium',
      zoomOut: 'millenium',
      zoomIn: 'century',
      start: Calendar.startOfMillenium,
      step: Calendar.addMillenia,
      majorLabel: Calendar.formatYear,
      cornerLabel: null,
      majorEvery: 10000,
      msPerTick: 86400000*365*1000,
      label: [{minWidth:30, text:Calendar.formatYear}],
      panelLabel: Calendar.formatYearCirca,
      inclusive: true
    }]
]);

export const tickSpecRelative = new Map([
  ['minute', { 
      label: [{minWidth:60, text:Calendar.formatRelMinuteAbbr}, {minWidth:20, text:Calendar.formatRelMinuteNum}],
      majorLabel: Calendar.formatRelHourAbbr, 
      cornerLabel: Calendar.formatRelHourDayMonthYear
      }],
  ['hour', {
      label: [{minWidth:60, text:Calendar.formatRelHourAbbr}, {minWidth:20, text:Calendar.formatRelHourNum}],
      majorLabel: Calendar.formatRelDayAbbr, 
      cornerLabel: Calendar.formatRelDayMonthYear
      }],
  ['day', {
      label: [{minWidth:60, text:Calendar.formatRelDayAbbr}, {minWidth:20, text:Calendar.formatRelDayNum}],
      majorLabel: Calendar.formatRelMonthAbbr,
      cornerLabel: Calendar.formatRelMonthYear
      }],
  ['month', {
      label: [{minWidth:60, text:Calendar.formatRelMonthAbbr}, {minWidth:20, text:Calendar.formatRelMonthNum}],
      majorLabel: Calendar.formatRelYearAbbr,
      cornerLabel: Calendar.formatRelYearAbbr
    }],
  ['year', {
      label: [{minWidth:60, text:Calendar.formatRelYearAbbr}, {minWidth:25, text:Calendar.formatRelYearNum}],
      majorLabel: Calendar.formatRelYearAbbr, 
      cornerLabel: null
    }],
  ['decade', {
      label: [{minWidth:65, text:Calendar.formatRelYearAbbr}, {minWidth:30, text:Calendar.formatRelYearNum}],
      majorLabel: Calendar.formatRelYearAbbr,
      cornerLabel: null
    }],
  ['century', {
      label: [{minWidth:65, text:Calendar.formatRelYearAbbr}, {minWidth:40, text:Calendar.formatRelYearNum}],
      majorLabel: Calendar.formatRelYearAbbr,
      cornerLabel: null
    }],
  ['millenium', {
      //label: [{minWidth:30, text:Calendar.formatRelYearNum}],
      majorLabel: Calendar.formatRelYearAbbr,
      cornerLabel: null
    }]
]);

export function getTickSpec() {
  // iterate tickSpec until current zoom level (msPerPx) would produce ticks at minimum MIN_WIDTH pixels
  let target = Math.max(appState.msPerPx * TICK.MIN_WIDTH);

  // in "relative date mode", set a floor on the target msPerPx to prevent zooming in too far
  const rc = appState.relChronMode;
  if (rc.active && rc.referenceDate != null) target = Math.max(target, tickSpec.get(rc.referenceDate.prec).msPerTick);

  let spec = null;
  for (const ts of tickSpec.values()) {

    /*console.log({msPerPx:Math.round(appState.msPerPx / 10000, 0),
      relMsPerTick:Math.round(tickSpec.get(rd.prec)?.msPerTick / 10000, 0),
      target:Math.round(target / 10000, 0),
      specMode:ts.mode, specMsPerTick:Math.round(ts.msPerTick / 10000)});*/

    if (ts.msPerTick >= target) {
      spec = ts;
      break;
    }
  }
  return spec;
}

export function startOfTick(t) {
  const spec = getTickSpec();
  return spec.start(t);
}

export function nextTick(t) {
  const spec = getTickSpec();
  return spec.step(t, 1);
}

/* ------------------- Draw elements -------------------- */

function drawTickLabel(text, left, width, fade, t, mode) {
  const right = left + width;
  const bottom = TICK.TICK_TOP + TICK.TICK_LABEL_HEIGHT;
  let highlight = false;

  // register the tick label for mouse hit detection
  // t,mode direct the click to zoom/pan to 'mode' (year/month/etc.) at location t
  screenElements.push({left:left, right:right, top:TICK.TICK_TOP, bottom:bottom, type:'tick', t:t, mode:mode });

  // check here if mouse is over this tick label; it may have moved under the mouse
  if (isMouseOver(left, right, TICK.TICK_TOP, bottom)) {
    appState.highlighted.idx = screenElements.length - 1;
    highlight = true;
  }

  ctx.save();
  if (highlight) {
    ctx.shadowColor = DRAW.HIGHLIGHT_SHADOW;  ctx.shadowBlur = DRAW.HIGHLIGHT_GLOW;
    ctx.fillStyle = "black";
    ctx.beginPath();
    ctx.roundRect(left - DRAW.EDGE_GAP, TICK.TICK_TOP - DRAW.EDGE_GAP, width + DRAW.EDGE_GAP*2, TICK.TICK_LABEL_HEIGHT + DRAW.EDGE_GAP, 8);
    ctx.fill();
    fade = DRAW.LABEL_BRIGHTNESS; // label text always bright when highlighted
  }

  //ctx.font = TICK.TICK_FONT;
  ctx.fillStyle = `rgba(255, 255, 255, ${fade})`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(text, left, TICK.TICK_TOP);
  ctx.restore();
}

function drawTickLine(x, width, style) {
  const h = appState.canvasViewport.height;
  const adjX = Math.round(x) + 0.5;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(adjX, 0);
  ctx.lineTo(adjX, h);
  ctx.lineWidth = width;
  ctx.strokeStyle = style; // major ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.10)';
  ctx.stroke();
  ctx.restore();
}


/* ------------------- Master functions -------------------- */

export function drawTicks() {
  ctx.font = TICK.TICK_FONT;  // need it here for calculating width
  const vpLeft = appState.canvasViewport.left;
  const vpRight = appState.canvasViewport.right;

  // establish "relative date" and "no label" flags
  const rc = appState.relChronMode;
  const relMode = (rc.active && rc.referenceDate != null);
  const noLabelMode = (rc.active && !rc.referenceDate);

  const spec = getTickSpec();
  const labelSpec = relMode ? tickSpecRelative.get(spec.mode) : spec;

  const majorSpec = tickSpec.get(spec.zoomOut);
  let t0 = Util.pxToTime(vpLeft);
  let t1 = Util.pxToTime(vpRight);

  const tickWidth = spec.msPerTick / appState.msPerPx;

  let t = spec.start(t0);
  let majorT = majorSpec.start(t0);

  if (relMode) {  // situate base ticks according to the relative date
    t = locateBaseRelTimestamp(appState.relChronMode.referenceDate.ts, t0, spec);
    majorT = locateBaseRelTimestamp(appState.relChronMode.referenceDate.ts, t0, majorSpec);
  }

  let cornerLabel = {};  // the static "major" tick label in the upper-left corner
  let pushLabel = {};  // the "major" tick label pushing the previous one off the canvas
  let uberLabel = {};  // the next "major" tick label which is also major to its own spec
  let pushing = false;
  
  // determine whether to present a "corner label"
  let corner = (labelSpec.cornerLabel != null && !noLabelMode);  // if the spec provides a "cornerLabel" function
  if (corner && relMode) {
    if (majorT < appState.relChronMode.referenceDate.ts) corner = false;  // if "relative mode" and left of relBase then No
  }

  if (corner) {
    cornerLabel.x = vpLeft + DRAW.EDGE_GAP;
    cornerLabel.text = labelSpec.cornerLabel(majorT);
    if (cornerLabel.text === TICK.REL_DATE_MARKER) cornerLabel.text = "";  // a hack to prevent the relative mode icon
    cornerLabel.width = ctx.measureText(cornerLabel.text).width;

    let majorLabel = {}; // the next "major" tick label
    majorLabel.t = majorSpec.step(majorT, 1);
    majorLabel.x = Util.timeToPx(majorLabel.t);

    // Determine whether a major tick is close to the corner label
    const push_threshold = (cornerLabel.width * 2) + TICK.PADDING;

    if (majorLabel.x < vpLeft + push_threshold) { 
      cornerLabel.x -= (vpLeft + push_threshold - majorLabel.x); // push left if major tick is close
      pushing = true;

      pushLabel.t = majorLabel.t;
      pushLabel.text = labelSpec.cornerLabel(pushLabel.t);
      pushLabel.width = ctx.measureText(pushLabel.text).width;
      pushLabel.x = Math.max(majorLabel.x, vpLeft + DRAW.EDGE_GAP + (pushLabel.width / 2));
    }
    cornerLabel.t = majorT;

    // Draw corner label
    drawTickLabel(cornerLabel.text, cornerLabel.x, cornerLabel.width, TICK.MAX_TICK_LABEL_BRIGHT, cornerLabel.t, spec.zoomOut);

    // identify the next major tick's parent tick
    const uberSpec = tickSpec.get(majorSpec.zoomOut);
    uberLabel.t = uberSpec.start(t0);
    if (relMode) uberLabel.t = locateBaseRelTimestamp(appState.relChronMode.referenceDate.ts, t0, uberSpec);
    uberLabel.t = uberSpec.step(uberLabel.t, 1);
    uberLabel.text = labelSpec.cornerLabel(uberLabel.t);
    uberLabel.width = ctx.measureText(uberLabel.text).width;
    uberLabel.x = Util.timeToPx(uberLabel.t);
  }

  // Tick lines and labels across the top
  while (t < t1 + 2 * tickWidth) {
    const x = Util.timeToPx(t); // Math.round + 0.5
    
    // major = whether this is a "major" tick (1st of month, Jan 1, decade start, etc)
    const major = (t === majorT);
    const tag = (major) ? spec.zoomOut : spec.mode;  // drives what happens when label is clicked

    // draw the tick line
    drawTickLine(x, 1, major ? TICK.MAJOR_LINE_COLOR : TICK.MINOR_LINE_COLOR);
    
    // determine format of tick label
    let label = null;
    let minWidth = labelSpec.label[labelSpec.label.length - 1].minWidth;  // smallest minWidth for the spec
    if (!noLabelMode) {
      if (pushing && t === pushLabel.t) {
        label = pushLabel.text;
      } else if (t === uberLabel.t) {
        label = uberLabel.text;
      } else if (major) {
        label = labelSpec.majorLabel(t);
      } else {
        // iterate spec.label array
        for (let i=0; i<labelSpec.label.length; i++) {
          if (tickWidth >= labelSpec.label[i].minWidth) {
            label = labelSpec.label[i].text(t);
            break;
          }
        }
      }
    }

    if (label) {
      const labelWidth = ctx.measureText(label).width;
        
      // position label on the line, but if it's pushing the corner label, move it right
      const labelX = (pushing && t === pushLabel.t) ? pushLabel.x : x;
      const left = labelX - (labelWidth / 2);

      // fade out label based on available space (tickWidth)
      let fadeFactor = major ? 0.85 : Math.min((tickWidth - minWidth) / minWidth, 0.85);
      
      if (cornerLabel.width > 0) {
        // fade out labels that overlap the corner label
        if (left < cornerLabel.x + cornerLabel.width + TICK.PADDING)
          fadeFactor = Math.min(fadeFactor, Math.max(0, ((left - (cornerLabel.x + cornerLabel.width)) / TICK.PADDING)));

        // fade out labels that overlap the "push" tick
        if (!(t === pushLabel.t) && (Math.abs(labelX - pushLabel.x) - (labelWidth / 2) - (pushLabel.width / 2) < TICK.PADDING))
          fadeFactor = Math.min(fadeFactor, Math.max(0, (Math.abs(labelX - pushLabel.x) - (labelWidth / 2) - (pushLabel.width/2)) / TICK.PADDING));

        // fade out labels that overlap the "uber" label
        if (!(t === uberLabel.t) && (Math.abs(labelX - uberLabel.x) - (labelWidth / 2) - (uberLabel.width / 2) < TICK.PADDING))
          fadeFactor = Math.min(fadeFactor, Math.max(0, (Math.abs(labelX - uberLabel.x) - (labelWidth / 2) - (uberLabel.width/2)) / TICK.PADDING));
      }
      // draw the label
      if (fadeFactor > 0) drawTickLabel(label, left, labelWidth, fadeFactor, t, tag);
    }
    t = spec.step(t, 1);
    const nextMajorT = majorSpec.step(majorT, 1);
    if (nextMajorT <= t) majorT = nextMajorT;
  }

  //debugVars();

  // Current date/time blue line
  const now = Calendar.timeZoneNow();
  const xNow = Util.timeToPx(now);
  if (xNow >= 0 && xNow <= vpRight) {
    drawTickLine(xNow, 2, TICK.NOW_LINE_COLOR);
  }
  
  // Determine when the passage of time next requires a redraw
  if (xNow < vpLeft) {
    // Current time has not yet entered the visible canvas
    appState.nextNowRedraw = Math.ceil(Util.pxToTime(vpLeft));

  } else if (xNow <= vpRight) {
    // Current time is visible; redraw after one pixel of movement
    appState.nextNowRedraw = now + appState.msPerPx;

  } else {
    // Current time is beyond the right edge of the canvas
    appState.nextNowRedraw = Infinity;
  }
}

function locateBaseRelTimestamp(relBaseT, leftT, spec) {
  // In relative date mode, identify the timestamp to the left of the visible area
  // from which to begin drawing ticks; it must be calculated relative to the "base" timestamp.

  if (spec.mode === "day") {
    return relBaseT - Math.ceil((relBaseT - leftT) / TIME.MS_PER_DAY) * TIME.MS_PER_DAY;
  }

  if (spec.mode === "hour") {
    return relBaseT - Math.ceil((relBaseT - leftT) / TIME.MS_PER_HOUR) * TIME.MS_PER_HOUR;
  }

  if (spec.mode === "minute") {
    return relBaseT - Math.ceil((relBaseT - leftT) / TIME.MS_PER_MIN) * TIME.MS_PER_MIN;
  }

  // Months and years require more effort because they're not uniform in size
  const relBaseD = new Date(relBaseT);
  const leftD = new Date(leftT);
  let diff;

  if (spec.mode === "month") {
    diff = Calendar.fullMonthsBetween(leftD, relBaseD);

  } else {
    const diffForYears = (multiple) => {
      const y = Calendar.fullYearsBetween(leftD, relBaseD);
      return Math.floor(y / multiple);
    }

    if (spec.mode === "year") diff = diffForYears(1);
    if (spec.mode === "decade") diff = diffForYears(10);
    if (spec.mode === "century") diff = diffForYears(100);
    if (spec.mode === "millenium") diff = diffForYears(1000);
  }

  let t = spec.step(relBaseT, diff * -1);
  if (t > leftT) t = spec.step(t, -1);  // result should never be on the canvas

  /*
  //validate...
  const x = Util.timeToPx(t);
  if (x > appState.canvasViewport.left) {
    console.log("Error: " + x);
  }

  const t2 = spec.step(t, 1);
  const x2 = Util.timeToPx(t2);
  if (x2 <= appState.canvasViewport.left) {
    console.log("Error: " + x2);
  }
  */
  return t;
}


// *********************************************************************************
export function debugVars() {
  const ctx = canvas.getContext('2d');
  const leftLabel = window.innerWidth - 300;
  const leftValue = window.innerWidth - 200;
  let top = window.innerHeight - 200;

  ctx.save();
  ctx.font = DRAW.LABEL_FONT;
  ctx.fillStyle = 'rgba(9, 247, 49, 0.5)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  const round = (value) => {
    return Math.round(value*1000)/1000;    // need to test
  };

  const display = (label, value) => {
    ctx.fillText(label, leftLabel, top);
    ctx.fillText(value, leftValue, top);
    top += 20;
  };
  
  const spec = getTickSpec();
  const relMode = (appState.selected.item != null);
  const labelSpec = relMode ? tickSpecRelative.get(spec.mode) : spec;
  const tickWidth = spec.msPerTick / appState.msPerPx;
  const t = appState.offsetMs + TIME.EPOCH;

  display("tickSpeck:", spec.mode);
  display("log10(msPerPx):", Math.round(Math.log10(appState.msPerPx)*1000)/1000);
  //display("tickWidth:", round(tickWidth, 3));
  //display("label:", labelSpec.label[0].text(t));
  //display("majorLabel:", labelSpec.majorLabel(t));
  //display("cornerLabel:", (labelSpec.cornerLabel) ? labelSpec.cornerLabel(t) : "");

  ctx.restore();
};
