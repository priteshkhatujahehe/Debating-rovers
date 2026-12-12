const practiceTopics = Array.from($('topics').options, option => option.value);
practiceTopics.push(
  'Museums should return artifacts to their countries of origin',
  'Every school should have a student-run budget',
  'Athletes should be allowed to compete under a neutral flag',
  'Public transport should be free',
  'Students should help design the curriculum',
  'Video games belong in the classroom'
);

function updateMotion() {
  const motion = $('topic').value.trim();
  $('motionText').textContent = motion || 'What will you argue?';
  $('prepMotion').textContent = motion || 'Choose a motion in Setup';
  $('drillMotion').textContent = motion || 'Open practice';
  $('motionSide').textContent = $('mode').value === 'ai' ? 'Both sides' :
    ($('role').value === 'FOR' ? 'For the motion' : 'Against the motion');
}

$('topic').addEventListener('input', updateMotion);
$('role').addEventListener('change', updateMotion);
$('mode').addEventListener('change', updateMotion);
$('shuffle').onclick = () => {
  const alternatives = practiceTopics.filter(topic => topic !== $('topic').value);
  $('topic').value = alternatives[Math.floor(Math.random() * alternatives.length)];
  updateMotion();
};
updateMotion();

const presets = document.querySelectorAll('[data-preset]');
function markPreset() {
  $('previewTime').textContent = ($('seconds').value || '0') + ' sec / turn';
  $('previewRounds').textContent = $('rounds').value || '0';
  const current = [$('seconds').value, $('rounds').value].join(',');
  presets.forEach(button => button.setAttribute('aria-pressed', button.dataset.preset === current));
}
presets.forEach(button => {
  button.onclick = () => {
    const [seconds, rounds] = button.dataset.preset.split(',');
    $('seconds').value = seconds;
    $('rounds').value = rounds;
    markPreset();
  };
});
$('seconds').addEventListener('input', markPreset);
$('rounds').addEventListener('input', markPreset);
markPreset();

let remainingMs = Number($('drillDuration').value) * 1000;
let deadline = 0;
let clockInterval;
function drawClock() {
  const seconds = Math.ceil(remainingMs / 1000);
  $('drillClock').textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
function stopClock(action, status) {
  clearInterval(clockInterval);
  deadline = 0;
  $('drillDuration').disabled = false;
  $('drillRun').textContent = action;
  $('drillStatus').textContent = status;
  drawClock();
}
function tickClock() {
  if (!deadline) return;
  remainingMs = Math.max(0, deadline - Date.now());
  drawClock();
  if (remainingMs === 0) stopClock('Practice again', 'Time is up.');
}
$('drillRun').onclick = () => {
  if (deadline) {
    tickClock();
    if (remainingMs) stopClock('Resume', 'Timer paused');
    return;
  }
  if (!remainingMs) remainingMs = Number($('drillDuration').value) * 1000;
  deadline = Date.now() + remainingMs;
  $('drillRun').textContent = 'Pause';
  $('drillStatus').textContent = 'Speaking time';
  $('drillDuration').disabled = true;
  tickClock();
  clockInterval = setInterval(tickClock, 200);
};
function resetClock() {
  remainingMs = Number($('drillDuration').value) * 1000;
  stopClock('Start timer', 'Ready to practice');
}
$('drillReset').onclick = resetClock;
$('drillDuration').onchange = resetClock;
document.addEventListener('visibilitychange', tickClock);
$('drillNotes').value = store.get('dr_rehearsal_notes', '');
$('drillNotes').oninput = () => {
  try {
    store.set('dr_rehearsal_notes', $('drillNotes').value);
    $('noteStatus').textContent = 'Saved in this browser.';
  } catch {
    $('noteStatus').textContent = 'Browser storage unavailable. Copy your notes before leaving.';
  }
};

document.querySelectorAll('[data-open]').forEach(button => {
  button.onclick = () => showTab(button.dataset.open);
});
