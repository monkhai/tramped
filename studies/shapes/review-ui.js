const icon = path => '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + path + '"/></svg>'
const left = icon('m15 5-7 7 7 7')
const right = icon('m9 5 7 7-7 7')
const flag = icon('M5 21V4q4-3 8-1t7 0v11q-3 2-7 0t-8 1')
const folder = icon('M3 18V6q0-2 2-2h5l3 3h6q2 0 2 2v1M2 19l3-8h17l-3 8z')
const film = icon('M3 5h18v14H3zM7 5v14M17 5v14M3 10h4m-4 4h4m10-4h4m-4 4h4')
const download = '<svg aria-hidden="true"><use href="#download-icon"/></svg>'

// Only the unranked contact preview includes these controls.
export function mountReview($) {
  $('play').insertAdjacentHTML('afterbegin', `
    <div class="review-entry">
      <button id="reviewRun">${film}<span>Review run</span><kbd>V</kbd></button>
      <button id="reviewOpen">${folder}Open JSONL</button>
      <button id="reviewReturn" hidden></button>
    </div>
    <p id="reviewError" role="alert" hidden></p>
    <input type="file" id="reviewFile" accept=".jsonl,.ndjson,.json,application/x-ndjson,application/json,text/plain" hidden>`)
  $('retry').insertAdjacentHTML('afterend', '<button id="reviewMiss" hidden>' + film + 'Review</button>')
  $('camera').insertAdjacentHTML('beforebegin', `
    <button id="reviewFocus" class="review-only" aria-pressed="true" title="Toggle the close view of the bed (B)">
      ${icon('M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5M9 12h6m-3-3v6')}Close-up
    </button>`)
  $('stage').insertAdjacentHTML('beforeend', `
    <svg id="reviewTrail" class="review-only" aria-hidden="true" width="100%" height="100%" hidden>
      <polyline fill="none" stroke="#10283d" stroke-width="5" stroke-linejoin="round"/>
      <polyline fill="none" stroke="white" stroke-width="2" stroke-dasharray="5 4"/>
      <circle id="reviewSolver" r="10" fill="#10283d" stroke="white" stroke-width="2"/>
      <circle id="reviewCenter" r="6" fill="#66ffdc" stroke="#0a2634" stroke-width="2"/>
    </svg>
    <div class="review-only review-readout">
      <div><strong id="reviewPhase"></strong><span id="reviewOffset"></span></div>
      <div id="reviewKeys"></div>
    </div>
    <div class="review-only review-counter">
      <strong id="reviewNumber"></strong><span id="reviewTime"></span>
      <button id="reviewMass" aria-pressed="false" aria-controls="reviewTrail"
        title="Show the body center and the last 200 ms of the simulated path (C)">
        ${icon('M3 12h5m8 0h5M12 3v5m0 8v5M12 6a6 6 0 1 0 0 12 6 6 0 1 0 0-12')}Center of mass
      </button>
      <div id="reviewMeasure" hidden>
        <div><span>● Body</span> <span>┄ Physics</span></div>
        <output id="reviewDelta" aria-live="off" title="Body center relative to the simulated position"></output>
      </div>
    </div>
    <div id="reviewPoint" aria-hidden="true" hidden></div>
    <aside id="reviewList" aria-label="Marked frames" hidden>
      <div><b>Marked frames</b><button id="reviewDismiss" aria-label="Close marked frames">${icon('m6 6 12 12M18 6 6 18')}</button></div>
      <ol id="reviewItems"></ol>
      <button id="reviewCopy">Copy notes</button>
    </aside>
    <div id="reviewMessage" role="status" hidden></div>`)
  $('contactMode').insertAdjacentHTML('beforebegin', `
    <div class="review-only review-title">
      <button id="reviewBack" title="Back to pause (Esc)" aria-label="Back to pause">${left}<span>Back</span></button>
      <strong>Run review</strong>
      <div role="group" aria-label="Frame source" class="review-modes">
        <button id="reviewScreen" title="Poses drawn on this run, including changes between game ticks">As played</button>
        <button id="reviewTick" title="Replay the inputs one simulation tick at a time">5 ms steps</button>
      </div>
    </div>`)
  document.querySelector('header').insertAdjacentHTML('beforeend', `
    <div class="review-only review-files">
      <button id="reviewImport" title="Open a saved run or review" aria-label="Open JSONL file">${folder}</button>
      <button id="reviewSave" title="Download the run, frames and notes in one JSONL file">${download}Save review</button>
    </div>`)
  document.querySelector('.deck').insertAdjacentHTML('beforeend', `
    <section class="review-only" id="reviewDeck" aria-label="Run review">
      <div class="review-bar">
        <div class="review-bed">
          <button id="reviewPrevBed" aria-label="Previous contact" title="Previous contact ([)">${left}</button>
          <select id="reviewRange" aria-label="Review interval"></select>
          <button id="reviewNextBed" aria-label="Next contact" title="Next contact (])">${right}</button>
        </div>
        <div class="review-transport">
          <button id="reviewPrev" aria-label="Previous frame" title="Previous frame (←)">${icon('M5 5v14M19 5 9 12l10 7z')}</button>
          <button id="reviewPlay" aria-label="Play review" title="Play / pause (Space)"><svg aria-hidden="true"><use href="#play-icon"/></svg></button>
          <button id="reviewNext" aria-label="Next frame" title="Next frame (→)">${icon('M19 5v14M5 5l10 7-10 7z')}</button>
          <select id="reviewSpeed" aria-label="Playback speed">
            <option value=".1">0.1×</option><option value=".25" selected>0.25×</option>
            <option value=".5">0.5×</option><option value="1">1×</option>
          </select>
          <button id="reviewLoop" aria-pressed="true" title="Loop interval (L)" aria-label="Loop interval">${icon('m15 3 4 4-4 4M19 7H8a5 5 0 0 0-5 5m6 9-4-4 4-4m-4 4h11a5 5 0 0 0 5-5')}</button>
        </div>
        <div class="review-mark">
          <button id="reviewFlag" title="Mark this frame (M)" aria-pressed="false">${flag}<span>Mark frame</span></button>
          <button id="reviewMarks" aria-expanded="false" aria-controls="reviewList">Marks <b>0</b></button>
        </div>
      </div>
      <div id="reviewRail">
        <div id="reviewBeds"></div>
        <input id="reviewScrub" type="range" aria-label="Scrub frames" min="0" max="0" step="1" value="0">
        <div id="reviewPins"></div>
      </div>
      <div class="review-bottom">
        <div id="reviewHint"><span>← → Step &nbsp; · &nbsp; Space Play &nbsp; · &nbsp; M Mark &nbsp; · &nbsp; </span>Tap the picture to flag a spot</div>
        <div id="reviewEdit" hidden>
          <label for="reviewNote"></label>
          <input id="reviewNote" type="text" aria-label="Frame note" placeholder="What moved unexpectedly?" maxlength="500" autocomplete="off">
          <button id="reviewRemove" aria-label="Remove mark" title="Remove mark">${icon('M3 6h18M9 6V3h6v3m4 0-1 15H6L5 6m5 4v7m4-7v7')}</button>
        </div>
        <div id="reviewLocation"></div>
      </div>
    </section>`)
}
